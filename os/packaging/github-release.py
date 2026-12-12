#!/usr/bin/env python3
"""Talks to GitHub for publish-github.sh. The token comes from a file and is never printed or put on a command line.

  github-release.py check REPO                             the repository is there, public, and the token may write to it
  github-release.py release REPO TAG TITLE NOTES FILE…     a release with these files. Files already there aren't sent again;
                                                           people only see the release once every file has arrived whole."""
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = os.environ.get("GITHUB_API", "https://api.github.com").rstrip("/")
TOKEN_FILE = Path(os.environ.get("DOODLE_GITHUB_TOKEN_FILE", Path.home() / ".config/doodleos-github/token"))
MAX = 2 << 30                                # GitHub: every file in a release must be under 2 GiB


def die(msg):
    sys.exit(f"github: {msg}")


def token():
    try:
        t = TOKEN_FILE.read_text().strip()
    except OSError:
        die(f"there's no token in {TOKEN_FILE}")
    if not re.fullmatch(r"(github_pat_|ghp_)[A-Za-z0-9_]{20,}", t):
        die(f"{TOKEN_FILE} doesn't hold a GitHub token (it starts with github_pat_). Copy the token again, then save it again.")
    TOKEN_FILE.chmod(0o600)
    return t


def safe(url):
    u = urllib.parse.urlsplit(url)           # the token only ever goes to GitHub (or to a test on this computer)
    if not (u.scheme == "https" and u.hostname in ("api.github.com", "uploads.github.com")) and u.hostname != "127.0.0.1":
        die(f"refusing to send the token to {u.hostname}")
    return url


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_a):
        return None


def call(method, url, body=None, headers=None, ok404=False, timeout=60):
    if isinstance(body, dict):
        body = json.dumps(body).encode()
    req = urllib.request.Request(safe(url), data=body, method=method, headers={
        "Authorization": "Bearer " + token(), "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "doodleos-publish", **(headers or {})})
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=timeout) as r:
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        if e.code == 404 and ok404:
            return None
        try:
            why = json.loads(e.read()).get("message", "")
        except ValueError:
            why = ""
        hint = {401: " The token is wrong or has expired.", 403: " Does the token have Contents: Read and write?",
                404: " Does the repository exist, and was it picked when the token was made?"}.get(e.code, "")
        die(f"GitHub answered {e.code} {why}.{hint}")
    except OSError as e:
        die(f"couldn't reach GitHub: {e}")


def check(repo):
    r = call("GET", f"{API}/repos/{repo}")
    if r.get("private"):
        die(f"{repo} is private, so nobody could download from it. Make it public: Settings > General > Danger Zone.")
    if not (r.get("permissions") or {}).get("push"):
        die(f"the token can't write to {repo}. It needs Contents: Read and write.")
    return r


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return "sha256:" + h.hexdigest()


def release(repo, tag, title, notes, files):
    files = [Path(f) for f in files]
    for f in files:
        if not 0 < f.stat().st_size < MAX:
            die(f"{f.name} is empty, or not under GitHub's 2 GiB")
    check(repo)
    body = {"tag_name": tag, "name": title, "body": Path(notes).read_text(encoding="utf-8")}
    rel = next((r for r in call("GET", f"{API}/repos/{repo}/releases?per_page=100") if r["tag_name"] == tag), None)
    rel = rel or call("POST", f"{API}/repos/{repo}/releases", {**body, "draft": True, "target_commitish": "main"})
    here = {a["name"]: a for a in call("GET", f"{API}/repos/{repo}/releases/{rel['id']}/assets?per_page=100")}
    for f in files:
        want, size, a = sha256(f), f.stat().st_size, here.get(f.name)
        if a and a.get("state") == "uploaded" and a.get("size") == size and a.get("digest") == want:
            print(f"  {f.name}: already there", flush=True)
            continue
        if a:
            call("DELETE", f"{API}/repos/{repo}/releases/assets/{a['id']}")
        print(f"  {f.name}: sending {size / 1e9:.2f} GB…" if size > 1e8 else f"  {f.name}: sending…", flush=True)
        with open(f, "rb") as data:
            a = call("POST", rel["upload_url"].split("{")[0] + "?name=" + urllib.parse.quote(f.name), data,
                     {"Content-Type": "application/octet-stream", "Content-Length": str(size)}, timeout=3600)
        if a.get("size") != size or a.get("digest") not in (None, want):
            die(f"{f.name} didn't arrive whole. Run this again.")
    rel = call("PATCH", f"{API}/repos/{repo}/releases/{rel['id']}", {**body, "draft": False, "make_latest": "true"})
    print(f"Published: {rel['html_url']}")


if __name__ == "__main__":
    a = sys.argv[1:]
    if len(a) >= 2 and not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9._-]+", a[1]):
        die("the repository should look like ada/DoodleOS")
    if a[:1] == ["check"] and len(a) == 2:
        check(a[1])
    elif a[:1] == ["release"] and len(a) >= 6:
        release(*a[1:5], a[5:])
    else:
        sys.exit(__doc__)
