"""docs/CODING.md: the app that beginners copy out of it passes the SDK's own checks, at every step."""
import html
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GUIDE = (ROOT / "docs" / "CODING.md").read_text(encoding="utf-8")


def block(lang, start):
    """The first code block in that language which starts with `start`, without the indent it has inside a list."""
    for indent, body in re.findall(r"^( *)```" + lang + r"\n(.*?)^ *```$", GUIDE, re.S | re.M):
        body = "\n".join(line.removeprefix(indent) for line in body.split("\n"))
        if body.startswith(start):
            return body
    raise AssertionError(f"docs/CODING.md has no {lang} block that starts with {start!r}")


def make(folder, upto=5):
    """The app as somebody has it after that chapter of the guide."""
    sdk = [sys.executable, str(ROOT / "sdk" / "bin" / "doodle-sdk")]
    subprocess.run([*sdk, "new", "todo"], cwd=folder, check=True, capture_output=True)
    app = Path(folder) / "todo"
    html, css, js = block("html", "<!doctype"), block("css", "main"), block("js", "import")
    if upto >= 4:
        css += block("css", "h1")
        assert js.count("todos.push(") == 1 and js.count("  }));\n}") == 1
        js = js.replace("todos.push(", "todos.unshift(").replace("  }));\n}", "  }));\n  " + block("js", "doodle.window").strip() + "\n}")
    if upto >= 5:
        man = (app / "doodle.json").read_text()
        assert man.count('"permissions": {},') == 1
        (app / "doodle.json").write_text(man.replace('"permissions": {},', block("json", '"permissions"').strip()))
        html = html.replace("</form>\n", "</form>\n" + block("html", '<button class="btn" id="steps"'))
        js += "\n" + block("js", "$('#steps')")
    for name, text in (("index.html", html), ("style.css", css), ("app.js", js)):
        (app / name).write_text(text, encoding="utf-8")
    return app


class CodingGuide(unittest.TestCase):
    def test_the_app_passes_the_checks_at_every_step(self):
        for step in (2, 4, 5):
            with self.subTest(step=step), tempfile.TemporaryDirectory() as t:
                app = make(t, step)
                json.loads((app / "doodle.json").read_text())
                r = subprocess.run([sys.executable, str(ROOT / "sdk" / "bin" / "doodle-sdk"), "check", str(app)], capture_output=True, text=True,
                                   env={**os.environ, "DOODLE_HOME": t})
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_the_desktop_preview_opens_at_the_address_it_gives(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        self.assertIn("DOODLE_PORT=8642 python3 os/services/doodled/doodled.py", GUIDE)
        self.assertIn("http://127.0.0.1:8642/dev.html", GUIDE)
        with tempfile.TemporaryDirectory() as t:
            env = {k: v for k, v in os.environ.items() if k not in ("DOODLE_SHELL", "XDG_RUNTIME_DIR")}
            p = subprocess.Popen([sys.executable, str(ROOT / "services" / "doodled" / "doodled.py")], stdout=subprocess.PIPE, text=True,
                                 env={**env, "DOODLE_DEV": "1", "DOODLE_HOME": t + "/try", "DOODLE_PORT": str(port)})
            try:
                self.assertIn(f"http://127.0.0.1:{port}/dev.html", p.stdout.readline())
                for page in ("dev.html", "surfaces/bar.html", "ui/kit.css"):
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/{page}", timeout=10) as r:
                        self.assertEqual(r.status, 200)
            finally:
                p.terminate()
                p.wait(10)
                p.stdout.close()

    def test_the_front_page_shows_the_same_code(self):
        page = (ROOT / "docs" / "front" / "page.md").read_text(encoding="utf-8")
        for b in (block("html", "<!doctype"), block("css", "main"), block("js", "import")):
            self.assertIn(b.rstrip(), page)

    def test_no_heading_is_a_dropdown(self):
        """GitHub lays an invisible link to the heading over the arrow, so clicking the arrow opens nothing."""
        for f in (*(ROOT / "docs").glob("*.md"), ROOT / "docs" / "front" / "page.md", ROOT / "README.md"):
            self.assertNotRegex(f.read_text(encoding="utf-8"), r"<summary>\s*(<h\d|#)", f.name)

    def test_the_website_shows_the_whole_guide(self):
        with tempfile.TemporaryDirectory() as t:
            out = Path(t) / "learn.html"
            out.write_text((ROOT / "website" / "dev" / "learn.html").read_text(encoding="utf-8"), encoding="utf-8")
            subprocess.run([sys.executable, str(ROOT / "website" / "make-guide.py"), "learn", str(out), "https://example.com/src"], check=True)
            page = out.read_text(encoding="utf-8")
        shown = [html.unescape(c) for c in re.findall(r"<pre>(.*?)</pre>", page, re.S)]
        wanted = [re.sub(f"^{indent}", "", body, flags=re.M).rstrip("\n") for indent, body in re.findall(r"^( *)```\w+\n(.*?)^ *```$", GUIDE, re.S | re.M)]
        self.assertEqual(shown, wanted)
        ids = re.findall(r'<section id="([^"]+)"', page)
        self.assertEqual(ids, re.findall(r"^\* \[.*\]\(#(.*)\)$", GUIDE, re.M))
        self.assertLessEqual(set(re.findall(r'href="#([^"]+)"', page)), {*ids, "main"})
        self.assertNotRegex(re.sub(r"<pre>.*?</pre>|<code>.*?</code>", "", page, flags=re.S), r"\*\*|\]\(|```|<!--|\0")

    def test_nothing_after_a_command(self):
        """A Mac's terminal (zsh) passes a pasted "# words" on to the program, which then stops."""
        for body in re.findall(r"^ *```(?:sh|powershell)\n(.*?)^ *```$", GUIDE, re.S | re.M):
            self.assertNotIn("#", body)

    def test_the_files_it_names_are_there(self):
        for path in re.findall(r"`(os/[\w./-]+)`", GUIDE):
            self.assertTrue((ROOT.parent / path).exists() or (ROOT / path.removeprefix("os/")).exists(), path)
        for link in re.findall(r"\]\((?!http|#)([^)#]+)", GUIDE):
            self.assertTrue((ROOT / "docs" / link).exists(), link)


if __name__ == "__main__":
    unittest.main()
