"""The SDK for Mac, Windows and other Linux systems: the wheel, the browser preview and the installers.
Needs python3-cryptography. Run: python3 -m unittest discover -s os/tests"""
import http.client
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
try:
    import cryptography  # noqa: F401
    CRYPTO = True
except ImportError:
    CRYPTO = False
ON_DOODLEOS = bool(shutil.which("doodle-run"))


def build(out):
    r = subprocess.run([sys.executable, str(ROOT / "sdk" / "build-wheel.py"), str(out)], check=True, capture_output=True, text=True)
    return Path(r.stdout.strip())


class PortableTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.t = Path(cls.tmp.name)
        cls.wheel = build(cls.t / "w")
        with zipfile.ZipFile(cls.wheel) as z:
            z.extractall(cls.t / "site")
        cls.env = dict(os.environ, PYTHONPATH=str(cls.t / "site"), HOME=str(cls.t / "home"), DOODLE_HOME=str(cls.t / "home"), PYTHONDONTWRITEBYTECODE="1")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def sdk(self, *args, ok=True):
        r = subprocess.run([sys.executable, "-m", "doodle_sdk", *map(str, args)], env=self.env, cwd=self.t, capture_output=True, text=True, encoding="utf-8")
        if ok:
            self.assertEqual(r.returncode, 0, r.stderr)
        return r

    def test_the_preview_and_doodleos_answer_the_same_calls(self):
        """Every call in the app API has an answer in DoodleOS's window and in the browser preview."""
        import re
        sdk = ROOT / "sdk"
        calls = set(re.findall(r"call\('([a-z.]+)'", (sdk / "runtime" / "bridge.js").read_text(encoding="utf-8")))
        self.assertIn("print", calls)
        host = set(re.findall(r"def m_(\w+)\(", (sdk / "bin" / "doodle-run").read_text(encoding="utf-8")))
        self.assertEqual({c for c in calls if c.replace(".", "_") not in host}, set())
        preview = (sdk / "preview" / "host.js").read_text(encoding="utf-8")
        self.assertEqual({c for c in calls if f"'{c}'" not in preview and not re.search(rf"^  (async )?{re.escape(c)}[:(]", preview, re.M)}, set())

    def test_the_license_comes_along(self):
        with zipfile.ZipFile(self.wheel) as z:
            name = next(n for n in z.namelist() if n.endswith("/licenses/LICENSE"))
            self.assertEqual(z.read(name), (ROOT / "LICENSE").read_bytes())

    def test_same_sources_same_wheel(self):
        self.assertEqual(self.wheel.read_bytes(), build(self.t / "w2").read_bytes())

    def test_the_record_lists_every_file(self):
        with zipfile.ZipFile(self.wheel) as z:
            record = next(n for n in z.namelist() if n.endswith("/RECORD"))
            listed = {line.split(",")[0] for line in z.read(record).decode().splitlines()}
            self.assertEqual(listed, set(z.namelist()))
            self.assertFalse([n for n in z.namelist() if "__pycache__" in n or n.endswith(".pem")])

    @unittest.skipUnless(CRYPTO, "needs python3-cryptography")
    def test_new_to_signed(self):
        self.assertRegex(self.sdk("--version").stdout, r"^doodle-sdk \d+\.\d+\.\d+$")
        self.sdk("new", "trip", "--template", "ai", "--developer", "Ada Lovelace")
        self.assertIn("looks good", self.sdk("check", "trip").stdout)
        self.sdk("keygen")
        self.sdk("pack", "trip", "-o", self.t / "trip.doodle")
        info = self.sdk("info", self.t / "trip.doodle").stdout
        self.assertIn("Ada Lovelace", info)
        self.assertIn("signature OK", info)

    @unittest.skipIf(ON_DOODLEOS, "this is DoodleOS")
    def test_installing_points_to_doodleos(self):
        r = self.sdk("install", "x.doodle", ok=False)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("DoodleOS computer", r.stderr)

    def test_preview(self):
        self.sdk("new", "show")
        p = subprocess.Popen([sys.executable, "-u", "-m", "doodle_sdk", "run", "show", "--browser", "--no-open"], env=self.env, cwd=self.t,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.addCleanup(lambda: (p.kill(), p.wait(), p.stdout.close()))
        port = int(re.search(r"127\.0\.0\.1:(\d+)", p.stdout.readline()).group(1))

        def ask(path, method="GET", body=None, **headers):
            for _ in range(50):
                try:
                    c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
                    c.request(method, path, body, {k.replace("_", "-"): v for k, v in headers.items()})
                    r = c.getresponse()
                    return r.status, dict(r.getheaders()), r.read().decode("utf-8", "replace")
                except ConnectionRefusedError:
                    time.sleep(0.1)
            self.fail("the preview didn't start")

        status, _h, page = ask("/_doodle/preview/")
        self.assertEqual(status, 200)
        state = json.loads(ask("/_doodle/preview/state")[2])
        status, headers, page = ask("/")                                   # the app's page: its own code rules, plus the API
        if status in (302, 303, 307):
            status, headers, page = ask("/index.html")
        csp = next((v for k, v in headers.items() if k.lower() == "content-security-policy"), "")
        self.assertIn("frame-ancestors 'self'", csp)
        self.assertNotIn("'unsafe-eval'", csp)   # 'wasm-unsafe-eval' is fine: only WebAssembly
        call = json.dumps({"method": "storage.set", "params": {"key": "a", "value": 1}})
        self.assertEqual(ask("/_doodle/call", "POST", call)[0], 403)       # no token
        self.assertNotEqual(ask("/_doodle/call", "POST", call, X_Doodle_Preview=state["token"])[0], 403)
        self.assertEqual(ask("/", Host="evil.example")[0], 403)            # another name for this computer (DNS rebinding)
        self.assertEqual(ask("/", Origin="https://evil.example")[0], 403)  # another web page
        for path in ("/../trip/app.js", "/%2e%2e/trip/app.js", "/..%5ctrip%5capp.js", "/_doodle/preview/server.py"):
            self.assertEqual(ask(path)[0], 404, path)


class InstallerTests(unittest.TestCase):
    def test_install_sh_parses(self):
        for sh in filter(shutil.which, ("sh", "dash", "bash")):
            subprocess.run([sh, "-n", str(ROOT / "sdk" / "install" / "install.sh")], check=True)

    def test_install_ps1_is_plain_ascii(self):
        # Windows PowerShell 5.1 reads a file without a BOM in the PC's own character set
        (ROOT / "sdk" / "install" / "install.ps1").read_bytes().decode("ascii")

    def test_publish_fills_in_every_placeholder(self):
        site = (ROOT / "website" / "publish-site.sh").read_text()
        for name in ("install.sh", "install.ps1"):
            for ph in set(re.findall(r"%%[A-Z0-9_]+%%", (ROOT / "sdk" / "install" / name).read_text())):
                self.assertIn(ph, site)


if __name__ == "__main__":
    unittest.main()
