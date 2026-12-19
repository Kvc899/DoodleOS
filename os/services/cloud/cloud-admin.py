#!/usr/bin/env python3
"""The owner's side of the DoodleOS cloud: look at apps and themes before anybody else can see them, reports and crashes.

  cloud-admin.py queue                       what's waiting
  cloud-admin.py look APP VERSION            download an app, check its signature, show what it is
  cloud-admin.py yes APP VERSION | no APP VERSION "why"
  cloud-admin.py theme ID yes|no
  cloud-admin.py hide|show app|review|user|theme ID      (a review's ID is APP/USER)
  cloud-admin.py crashes                     crash reports, the newest first

Which server: CLOUD=https://…  (normally http://127.0.0.1:8790). The key: the file CLOUD_KEY names, or .dev.vars here."""
import base64
import hashlib
import json
import os
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / "sdk/lib"))
BASE = os.environ.get("CLOUD", "http://127.0.0.1:8790").rstrip("/")

def key():
    t = Path(os.environ.get("CLOUD_KEY") or HERE / ".dev.vars").read_text()
    m = re.search(r"ADMIN_KEY=(\S+)", t)
    return m.group(1) if m else t.strip()

def call(method, path, body=None, raw=False):
    r = urllib.request.Request(f"{BASE}/v1/admin{path}", None if body is None else json.dumps(body).encode(), {"Authorization": "Bearer " + key(), "Content-Type": "application/json", "User-Agent": "DoodleOS"}, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as f:
            b = f.read()
            return b if raw else json.loads(b)
    except urllib.error.HTTPError as e:
        sys.exit("The server said: " + json.loads(e.read() or b"{}").get("error", str(e)))
    except OSError as e:
        sys.exit(f"{BASE} can't be reached: {e}")

def famous(app, name):
    """Apps on Flathub with the same id or name. In the App Store they're side by side, so a copycat would fool people."""
    try:
        r = urllib.request.Request("https://flathub.org/api/v2/search", json.dumps({"query": name, "filters": []}).encode(), {"Content-Type": "application/json", "User-Agent": "DoodleOS"})
        with urllib.request.urlopen(r, timeout=15) as f:
            hits = json.load(f).get("hits", [])
    except (OSError, ValueError):
        return None
    plain = lambda t: re.sub(r"[^a-z0-9]", "", str(t).lower())
    return [f"{h.get('name')} ({h.get('app_id')})" for h in hits if h.get("app_id") == app or plain(h.get("name")) == plain(name)]

def categories(m):
    """The manifest's categories (the app menu's words) as the App Store's, so the app is under Games, Productivity and so on."""
    have = [str(c).lower() for c in m.get("categories") or ["Utility"]]
    return sorted({"audiovideo" if c in ("audio", "video") else c for c in have})

day = lambda t: time.strftime("%d %b %H:%M", time.localtime(t))

def fetch(app, version):
    """The waiting file, checked the way every computer will check it."""
    import doodlepkg
    b = call("GET", f"/app/{app}/{version}", raw=True)
    f = Path(tempfile.mkdtemp(prefix="cloud-admin-")) / f"{app}-{version}.doodle"
    f.write_bytes(b)
    p = doodlepkg.Package(f)
    if p.id != app or str(p.manifest["version"]) != version:
        sys.exit(f"Careful: the file says it's {p.id} {p.manifest['version']}.")
    return f, p, hashlib.sha256(b).hexdigest()

def main(a):
    if not a:
        sys.exit(__doc__)
    c = a[0]
    if c == "queue":
        q = call("GET", "/queue")
        for x in q["apps"]:
            print(f"app    {x['app']} {x['version']}  by {x['user']}  {x['size'] // 1000} KB  {day(x['at'])}")
        for x in q["themes"]:
            print(f"theme  {x['id']}  “{x['name']}” by {x['user']}  {x['accent']}  {'picture ' if x['wallpaper'] else ''}{'icons' if x['icons'] else ''}  {day(x['at'])}")
        for x in q["reports"]:
            print(f"report {x['what']} {x['id']}  {x['n']}×  {x['why'] or ''}")
        if not any(q.values()):
            print("Nothing is waiting.")
    elif c == "look" and len(a) == 3:
        f, p, _ = fetch(a[1], a[2])
        s = p.summary()
        print(f"{s['name']} {s['version']} by {s['developer']}\n{s['description']}\nDoodle Signature: {'yes, ' + str(p.notary.get('issued')) if p.notary else 'NO'}\nRevoked: {p.revoked or 'no'}\nCan use:")
        for x in s["permissions"]:
            print(f"  - {x['text']}: {x['purpose']}")
        same = famous(p.id, s["name"])
        print("Couldn't ask Flathub if a known app has this name. Look yourself." if same is None else f"CAREFUL: a known app has this name or id: {', '.join(same)}. Is it really the same developer?" if same else "No app on Flathub has this name.")
        print(f"The file: {f}\nTry it on DoodleOS before you say yes.")
    elif c == "yes" and len(a) == 3:
        _f, p, sha = fetch(a[1], a[2])
        if not p.notary:
            sys.exit("It has no Doodle Signature: computers would refuse it.")
        m, s = p.manifest, p.summary()
        listing = {"name": m["name"], "summary": m.get("description", "")[:300], "about": m.get("about", "")[:4000], "developer": m["developer"], "website": m.get("website", "") if str(m.get("website", "")).startswith("https://") else "",
                   "permissions": [x["text"] for x in s["permissions"]], "privacy": s["privacy"]["text"], "categories": categories(m)}
        call("POST", f"/app/{a[1]}/{a[2]}", {"ok": True, "sha256": sha, "listing": listing, "icon": base64.b64encode(p.icon_bytes()).decode()})
        print("It's in the store.")
    elif c == "no" and len(a) == 4:
        call("POST", f"/app/{a[1]}/{a[2]}", {"ok": False, "note": a[3]})
        print("Turned down. The developer sees why.")
    elif c == "theme" and len(a) == 3:
        call("POST", "/do", {"what": "theme", "id": a[1], "to": "ok" if a[2] == "yes" else "no"})
        print("Done.")
    elif c in ("hide", "show") and len(a) == 3:
        call("POST", "/do", {"what": a[1], "id": a[2], "to": "ok" if c == "show" else "no"})
        print("Done.")
    elif c == "crashes":
        for x in call("GET", "/crashes")["crashes"]:
            print(f"{x['times']:4}×  {day(x['last'])}  {x['version']}  {x['title']}\n" + "\n".join("        " + l for l in x["body"].splitlines()[:40]))
    else:
        sys.exit(__doc__)

if __name__ == "__main__":
    main(sys.argv[1:])
