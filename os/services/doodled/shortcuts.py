"""Keyboard shortcuts of apps made for DoodleOS ("shortcuts" in doodle.json). They work while the app is closed: labwc
runs `doodlectl app-shortcut`, and doodled starts the app (or brings it forward) and tells it which one was pressed.

Who gets a shortcut:
  * DoodleOS's own are never given away (doodlepkg.RESERVED_SHORTCUTS; the SDK, the notary and the installer refuse them too)
  * one that nobody has goes to the app that wants it
  * one that another app has stays there until the person says otherwise; DoodleOS asks once
Only apps that may open (App Check) get any. Settings › Keyboard lists them all, each with a switch."""
import re
import subprocess
import threading
import time

import apps
import sdk
import session
import store

pkg = sdk.pkg
SID_RE = re.compile(r"[a-z][a-z0-9-]{0,31}")
_lock = threading.RLock()
_bound = {}            # keys → (app id, shortcut id)
_asked = set()         # asked since login, so a closed prompt doesn't come straight back

def _file():
    return store.CONF / "app-shortcuts.json"

def _load():
    d = pkg._read_json(_file())
    return {"holders": dict(d.get("holders") or {}), "off": list(d.get("off") or []), "kept": list(d.get("kept") or [])}

def claims(installed):
    """Every shortcut the installed apps want: [{app, name, id, title, keys}]. Anything the rules refuse is left out."""
    out = []
    for a in installed:
        m = a["manifest"]
        if "shortcuts" not in m or pkg.check_shortcuts(m):
            continue
        out += [{"app": a["id"], "name": str(a["name"])[:40], "id": s["id"], "title": s["title"], "keys": pkg.parse_shortcut(s["keys"])}
                for s in m["shortcuts"]]
    return out

def decide(wanted, saved):
    """(bound, conflicts, holders). bound: keys → claim. conflicts: claims waiting for the person's answer."""
    bound, conflicts = {}, []
    ref = lambda c: f"{c['app']}/{c['id']}"
    for c in wanted:
        if ref(c) in saved["off"] or c["keys"] in pkg.RESERVED_SHORTCUTS:
            continue
        have = bound.get(c["keys"])
        if have is None:
            bound[c["keys"]] = c
        elif saved["holders"].get(c["keys"]) == ref(c):
            bound[c["keys"]] = c                                  # it already had it
            conflicts.append(have)
        else:
            conflicts.append(c)
    conflicts = [c for c in conflicts if f"{c['keys']} {ref(c)}" not in saved["kept"]]
    return bound, conflicts, {k: ref(c) for k, c in bound.items()}

def sync(ask=True):
    """Looks at the installed apps again, gives out the shortcuts and tells the compositor."""
    global _bound
    with _lock:
        saved = _load()
        wanted = [c for c in claims(pkg.installed()) if pkg.may_open(c["app"])[0]]
        bound, conflicts, holders = decide(wanted, saved)
        if holders != saved["holders"]:
            # a "keep it" answer is about two apps: forget it once the other one is gone
            saved["kept"] = [k for k in saved["kept"] if k.split(" ")[0] in holders]
            saved["holders"] = holders
            pkg._write_json(_file(), saved)
        new = {k: (c["app"], c["id"]) for k, c in bound.items()}
        if new != _bound:
            _bound = new
            session.APP_SHORTCUTS = [(k, f"doodlectl app-shortcut {app} {sid}") for k, (app, sid) in sorted(new.items())]
            session.labwc()
        if ask:
            for c in conflicts:
                key = (c["keys"], c["app"], c["id"])
                if key not in _asked:
                    _asked.add(key)
                    store.broadcast({"type": "shell", "cmd": "app-shortcut",
                                     "arg": {"app": c["app"], "id": c["id"], "name": c["name"], "title": c["title"],
                                             "keys": pkg.pretty_shortcut(c["keys"]), "has": bound[c["keys"]]["name"]}})
                    break                                         # one question at a time

def answer(app, sid, allow):
    """From the prompt: give the shortcut to this app, or leave it where it is."""
    _change(app, sid, bool(allow), keep=not allow)

def switch(app, sid, on):
    """From Settings: turn one shortcut on (taking it over if another app has it) or off."""
    _change(app, sid, bool(on))

def _change(app, sid, on, keep=False):
    if not pkg.ID_RE.fullmatch(str(app or "")) or not SID_RE.fullmatch(str(sid or "")):
        raise ValueError("bad app or shortcut")
    with _lock:
        c = next((c for c in claims(pkg.installed()) if c["app"] == app and c["id"] == sid), None)
        if not c:
            raise ValueError("That app no longer has this shortcut.")
        saved, ref = _load(), f"{app}/{sid}"
        mark = f"{c['keys']} {ref}"
        if keep:
            saved["kept"] = sorted({*saved["kept"], mark})
        elif on:
            saved["off"] = [x for x in saved["off"] if x != ref]
            saved["kept"] = [x for x in saved["kept"] if x != mark]
            old = saved["holders"].get(c["keys"])
            if old and old != ref:
                saved["kept"] = sorted({*saved["kept"], f"{c['keys']} {old}"})      # don't ask to give it back
            saved["holders"][c["keys"]] = ref
        else:
            saved["off"] = sorted({*saved["off"], ref})
        pkg._write_json(_file(), saved)
        sync()

def listing():
    """Settings › Keyboard."""
    with _lock:
        out, saved = [], _load()
        wanted = claims(pkg.installed())
        names = {c["app"]: c["name"] for c in wanted}
        for c in wanted:
            has = _bound.get(c["keys"])
            mine = has == (c["app"], c["id"])
            why = "" if mine or f"{c['app']}/{c['id']}" in saved["off"] else \
                f"{names.get(has[0], 'Another app')} uses it" if has else "Allow the app in Privacy & Security first"
            out.append({"app": c["app"], "id": c["id"], "name": c["name"], "title": c["title"], "keys": pkg.pretty_shortcut(c["keys"]),
                        "on": mine, "why": why})
        return out

def pressed(app, sid):
    """A shortcut was pressed. Only what's bound runs, whoever calls."""
    with _lock:
        if (app, sid) not in _bound.values():
            raise ValueError("not an app's shortcut")
    win = next((w for w in apps.windows() if w.get("app_id") == app), None)
    subprocess.Popen(["doodle-run", app, "--shortcut", sid], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if win:
        apps.window_cmd("activate", win["id"])

def watcher():
    """Installing, updating, removing or allowing an app changes one of these files."""
    last = None
    while True:
        now = []
        for p in (pkg.USER_APPS, pkg.SYSTEM_APPS, pkg.REGISTRY, pkg.APP_CHECK):
            try:
                now.append(p.stat().st_mtime_ns)
            except OSError:
                now.append(0)
        if now != last:
            last = now
            try:
                sync()
            except Exception as e:                                # a broken app mustn't stop the others
                print(f"shortcuts: {type(e).__name__}: {e}", flush=True)
        time.sleep(3)
