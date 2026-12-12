"""The browser preview: what `doodle-sdk run` opens on Mac, Windows and other Linux systems.

It shows the app in a window like DoodleOS's, with the same UI kit, the same Content-Security-Policy, the same
window.doodle API (runtime/bridge.js, unchanged) and the same permission questions. What it can't give is the real
sandbox: that's DoodleOS's. It serves only this computer (127.0.0.1), only to its own pages, only the app's folder.
Standard library only."""
import http.client
import html
import json
import mimetypes
import os
import re
import secrets
import sys
import threading
import time
import unicodedata
import urllib.parse
import webbrowser
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import doodlepkg as pkg

HERE = Path(__file__).resolve().parent
MAX_STORAGE = 25 << 20
MIME = {".html": "text/html", ".htm": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
        ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".png": "image/png",
        ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon",
        ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
        ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".wav": "audio/wav",
        ".flac": "audio/flac", ".mp4": "video/mp4", ".webm": "video/webm", ".txt": "text/plain", ".md": "text/markdown",
        ".xml": "application/xml", ".map": "application/json", ".csv": "text/csv"}
SHELL_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; " \
            "frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"


def first(*paths):
    return next((p for p in paths if p.exists()), paths[0])


# beside the preview in the package for other systems; in the source tree; on DoodleOS
RUNTIME = first(HERE.parent / "data" / "runtime", HERE.parent / "runtime", Path("/usr/share/doodle/sdk/runtime"))
UI = first(HERE.parent / "data" / "ui", HERE.parents[1] / "shell" / "ui", Path("/usr/share/doodle/shell/ui"))
SYSTEM_FILES = {"ui.css": UI / "kit.css", "kit.js": UI / "kit.js", "ui.js": RUNTIME / "ui.js"}
SHELL_FILES = {"host.js", "host.css", "frame.js"}


def say(*a):
    print(*a, file=sys.stderr, flush=True)


class Refused(Exception):
    """The app asked for something DoodleOS wouldn't do. The text is what the app gets."""


class App:
    """The folder being worked on: its files, its saved data, and whether it's fit to run."""

    def __init__(self, root, ai=None, ai_model=None):
        self.root = Path(root).resolve()
        self.ai, self.ai_model = ai.rstrip("/") if ai else None, ai_model
        self.token = secrets.token_urlsafe(24)
        self.lock = threading.Lock()
        self.opened = []
        self.stamp = self.said = None
        self.m, self.errors = {}, []
        self.refresh()

    def refresh(self):
        """Looks at the folder again. Returns a stamp that changes whenever the app does."""
        with self.lock:
            try:
                stamp = [(r, p.stat().st_mtime_ns, p.stat().st_size) for r, p in pkg.app_files(self.root)]
            except (OSError, pkg.PackageError) as e:
                stamp = str(e)
            stamp = format(zlib.crc32(repr(stamp).encode()), "x")
            if stamp != self.stamp:
                try:
                    m, errors, warnings = pkg.check_app(self.root)
                except (OSError, pkg.PackageError) as e:
                    m, errors, warnings = self.m, [str(e)], []
                self.m, self.errors, self.stamp = m, errors, stamp
                for w in (["error: " + e for e in errors] + ["warning: " + w for w in warnings]):
                    if self.said is None or w not in self.said:
                        say(w)
                self.said = errors and ["error: " + e for e in errors] or []
                self.said += ["warning: " + w for w in warnings]
            return self.stamp

    @property
    def id(self):
        i = self.m.get("id")
        return i if isinstance(i, str) and pkg.ID_RE.fullmatch(i) else "com.example.Broken"

    def csp(self):
        return pkg.csp(self.m, self.id).replace(f" doodle-app://{self.id}", "").replace("frame-ancestors 'none'", "frame-ancestors 'self'")

    def config(self):
        perms = {p["name"]: {"text": p["text"], "purpose": p["purpose"], "asked": p["asked"]}
                 for p in pkg.describe_permissions(self.m) if p["name"] != "offline"}
        w = self.m.get("window")
        return {"id": self.id, "name": str(self.m.get("name") or self.root.name), "version": str(self.m.get("version") or ""),
                "entry": self.m.get("entry", "index.html"), "window": w if isinstance(w, dict) else {}, "permissions": perms,
                "fileTypes": self.m.get("file_types", []), "shortcuts": pkg.describe_shortcuts(self.m), "ai": bool(self.ai), "token": self.token,
                "errors": self.errors, "stamp": self.stamp, "folder": str(self.root)}

    # ---- storage: the same file doodle-run uses for an app in development
    def store(self, change=None):
        with self.lock:
            f = pkg.data_dir(self.id, dev=True) / "storage.json"
            d = pkg._read_json(f)
            if change:
                change(d)
                b = json.dumps(d).encode()
                if len(b) > MAX_STORAGE:
                    raise Refused(f"The app's storage is full ({MAX_STORAGE >> 20} MB). Remove something first, or save big things as files.")
                tmp = f.with_suffix(".tmp")
                tmp.write_bytes(b)
                os.replace(tmp, f)
            return d

    def call(self, method, a):
        key = str(a.get("key"))
        if method == "storage.get":
            return self.store().get(key)
        if method == "storage.set":
            self.store(lambda d: d.__setitem__(key, a.get("value")))
        elif method == "storage.remove":
            self.store(lambda d: d.pop(key, None))
        elif method == "storage.keys":
            return sorted(self.store())
        elif method == "storage.clear":
            self.store(lambda d: d.clear())
        elif method == "open.url":
            self.open_url(str(a.get("url", "")))
        elif method == "ai.embed":
            with self.ask_ai("/embeddings", {"input": a.get("input")}) as r:
                return [d["embedding"] for d in json.loads(r.read())["data"]]
        else:
            raise Refused(f"doodle has no {method}().")

    def open_url(self, url):
        if not re.fullmatch(r"(https?://\S+|mailto:\S+)", url) or len(url) > 4000:
            raise Refused("openURL takes https://, http:// or mailto: addresses.")
        now = time.time()
        with self.lock:
            self.opened = [t for t in self.opened if now - t < 10]
            if len(self.opened) >= 3:
                raise Refused("The app is opening too many web pages at once.")
            self.opened.append(now)
        webbrowser.open(url)

    # ---- an AI on this computer, if the developer pointed us at one
    def ask_ai(self, path, body):
        u = urllib.parse.urlsplit(self.ai)
        if self.ai_model:
            body["model"] = self.ai_model
        c = (http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection)(u.netloc, timeout=600)
        try:
            c.request("POST", u.path + path, json.dumps(body), {"Content-Type": "application/json"})
            r = c.getresponse()
        except OSError:
            raise Refused(f"Nothing answers at {self.ai}. Is your local AI running?")
        if r.status != 200:
            raise Refused(f"{self.ai} answered {r.status}: {r.read(400).decode('utf-8', 'replace')}")
        return r

    def chat(self, a):
        """The AI's answer, piece by piece."""
        body = {"messages": a.get("messages"), "stream": True}
        for k in ("temperature", "max_tokens"):
            if isinstance(a.get(k), (int, float)):
                body[k] = a[k]
        if a.get("json"):
            body["response_format"] = {"type": "json_object"}
        with self.ask_ai("/chat/completions", body) as r:
            for line in iter(r.readline, b""):
                if not line.startswith(b"data:") or line[5:].strip() == b"[DONE]":
                    continue
                try:
                    t = json.loads(line[5:])["choices"][0].get("delta", {}).get("content")
                except (ValueError, KeyError, IndexError, TypeError):
                    continue
                if t:
                    yield t


class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = "doodle-preview", ""

    def log_message(self, *a):
        pass

    @property
    def app(self):
        return self.server.app

    def respond(self, status, body=b"", mime="text/plain; charset=utf-8", csp=None, extra=()):
        if isinstance(body, str):
            body = body.encode()
        self.send_response(status)
        for k, v in (("Content-Type", mime), ("Content-Length", str(len(body))), ("Cache-Control", "no-store"),
                     ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"), *extra):
            self.send_header(k, v)
        if csp:
            self.send_header("Content-Security-Policy", csp)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def ours(self):
        """Only this computer's browser, on this address: another website can't reach in under its own name."""
        return self.headers.get("Host") in self.server.hosts and self.headers.get("Origin") in (None, *(f"http://{h}" for h in self.server.hosts))

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.ours():
            return self.respond(403, "This preview only answers its own page.")
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        if path == "/_doodle/preview/":
            self.app.refresh()
            page = (HERE / "index.html").read_text(encoding="utf-8")
            conf = json.dumps(self.app.config()).replace("<", "\\u003c")
            return self.respond(200, page.replace("__TITLE__", html.escape(self.app.config()["name"])).replace("__CONFIG__", conf),
                                "text/html; charset=utf-8", SHELL_CSP)
        if path == "/_doodle/preview/state":
            self.app.refresh()
            return self.respond(200, json.dumps(self.app.config()), "application/json")
        if path == "/_doodle/preview/icon":
            path = "/" + str(self.app.m.get("icon", ""))
        if path == "/_doodle/bridge.js":
            c = self.app.config()
            info = json.dumps({"id": c["id"], "name": c["name"], "version": c["version"], "dev": True})
            return self.respond(200, (RUNTIME / "bridge.js").read_text(encoding="utf-8").replace("__APP__", info), "text/javascript; charset=utf-8")
        if path.startswith("/_doodle/"):
            rel = path[len("/_doodle/"):]
            if rel in SYSTEM_FILES:
                return self.send_file(SYSTEM_FILES[rel])
            if rel.startswith("preview/") and rel[8:] in SHELL_FILES:
                return self.send_file(HERE / rel[8:])
            if rel.startswith("fonts/") and pkg.safe_relpath(rel) and (UI / rel).is_file():
                return self.send_file(UI / rel)
            return self.respond(404, "Not found")
        rel = path.lstrip("/") or str(self.app.m.get("entry", "index.html"))
        if rel.endswith("/"):
            rel += "index.html"
        if not pkg.safe_relpath(rel):
            return self.respond(404, "Not found")
        # Only files that would be in the package, by their exact names: DoodleOS tells App.js from app.js, though a Mac
        # or Windows doesn't, and Windows sees devices in names like CON.
        try:
            real = dict(pkg.app_files(self.app.root)).get(unicodedata.normalize("NFC", rel))
        except (OSError, pkg.PackageError):
            real = None
        if real is None:
            return self.respond(404, "Not found")
        self.send_file(real, app=True)

    def send_file(self, p, app=False):
        mime = MIME.get(p.suffix.lower()) or mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        body, status, extra = p.read_bytes(), 200, []
        csp = self.app.csp() if app else None
        if app and mime == "text/html":
            add = b'<script src="/_doodle/preview/frame.js"></script><script src="/_doodle/bridge.js"></script>'
            m = re.search(rb"<head[^>]*>", body, re.I) or re.search(rb"<!doctype[^>]*>", body, re.I)
            at = m.end() if m else 0
            body = body[:at] + add + body[at:]
        elif app:   # players ask for parts of sound and video files
            extra.append(("Accept-Ranges", "bytes"))
            m = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            if m and int(m.group(1)) < len(body):
                a, b = int(m.group(1)), min(int(m.group(2) or len(body) - 1), len(body) - 1)
                extra.append(("Content-Range", f"bytes {a}-{b}/{len(body)}"))
                body, status = body[a:b + 1], 206
        if mime.startswith("text/") or mime == "application/json":
            mime += "; charset=utf-8"
        self.respond(status, body, mime, csp, extra)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not self.ours() or not secrets.compare_digest(self.headers.get("X-Doodle-Preview", ""), self.app.token) or not 0 < n <= 64 << 20:
            return self.respond(403, "This preview only answers its own page.")
        try:
            msg = json.loads(self.rfile.read(n))
            method, args = str(msg["method"]), msg.get("args") or {}
            if method == "ai.chat":
                return self.stream(self.app.chat(args))
            out = {"ok": self.app.call(method, args)}
        except Refused as e:
            out = {"error": str(e)}
        except (ValueError, KeyError, TypeError, AttributeError):
            out = {"error": "Bad call."}
        except OSError as e:
            out = {"error": f"Something went wrong in the preview: {e}"}
        self.respond(200, json.dumps(out), "application/json")

    def stream(self, pieces):
        """One JSON object a line: {"t": text} as it comes, then {"ok": everything} or {"error": why}."""
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        whole = []
        try:
            for t in pieces:
                whole.append(t)
                self.wfile.write(json.dumps({"t": t}).encode() + b"\n")
                self.wfile.flush()
            last = {"ok": "".join(whole)}
        except Refused as e:
            last = {"error": str(e)}
        except OSError as e:
            last = {"error": f"The AI stopped answering ({e})."}
        try:
            self.wfile.write(json.dumps(last).encode() + b"\n")
        except OSError:
            pass


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"   # on Windows that would let two previews share a port

    def handle_error(self, request, client_address):
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):   # the browser just moved on
            super().handle_error(request, client_address)


def serve(app, port=0):
    """A server for the app. Its port comes from the app's id, so what the app keeps in localStorage survives a restart."""
    tries = [port] if port else [20000 + zlib.crc32(app.id.encode()) % 20000 + i for i in range(5)] + [0]
    for p in tries:
        try:
            srv = Server(("127.0.0.1", p), Handler)
            break
        except OSError as e:
            if p == tries[-1]:
                raise Refused(f"Can't use port {p}: {e.strerror or e}")
    n = srv.server_address[1]
    srv.app, srv.hosts = app, (f"127.0.0.1:{n}", f"localhost:{n}")
    return srv, f"http://127.0.0.1:{n}/_doodle/preview/"


def run(folder, port=0, ai=None, ai_model=None, open_browser=True):
    if not (Path(folder) / "doodle.json").is_file():
        say(f"doodle-sdk: There's no doodle.json in {folder}.")
        return 1
    if ai and not re.match(r"https?://[^/]+", ai):
        say("doodle-sdk: --ai takes an address, like http://localhost:11434/v1")
        return 1
    try:
        srv, url = serve(App(folder, ai, ai_model), port)
    except Refused as e:
        say(f"doodle-sdk: {e}")
        return 1
    print(f"Previewing {srv.app.config()['name']} at {url}\nIt reloads when you save a file. Press Ctrl+C to stop.", flush=True)
    if open_browser:
        threading.Thread(target=webbrowser.open, args=(url,), daemon=True).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        srv.server_close()
    return 0
