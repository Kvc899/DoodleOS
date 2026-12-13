"""Focus modes: Work, Gaming and your own. While one is on, notifications wait (except from the apps you let through) and
the apps you chose stay out of the Dock, Launchpad and search. Nothing is lost: what waited shows up when it ends.

mako (the notification program) does the waiting. It reads ~/.config/doodle/mako.conf, which includes DoodleOS's own
settings and adds a section for the mode that's on."""
import re
import subprocess
import threading
import time

import apps
import store

MAKO_BASE = "/usr/share/doodle/mako.conf"
ID_RE = re.compile(r"[a-z0-9-]{1,32}")
DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
ICONS = ("file", "game", "moon", "user", "globe", "sparkle", "clock", "play")
_lock = threading.RLock()
on_change = []                     # others that want to know: energy, gaming, family

def mode(mid=None):
    f = store.get("focus")
    mid = mid or f["active"]
    return next((m for m in f["modes"] if m["id"] == mid), None)

def active():
    return mode() if store.get("focus")["active"] else None

def hidden_apps():
    m = active()
    return set(m.get("hide") or []) if m else set()

def visible(app_list):
    hide = hidden_apps()
    return [a for a in app_list if a["id"] not in hide] if hide else app_list

def mako_text(m):
    """The extra sections for a mode. Names are quoted the way mako wants, and odd characters are left out."""
    out = [f"include={MAKO_BASE}", f"progress-color=over {store.get('look')['accent']}", "", "[mode=focus]", "invisible=1", "", "[app-name=doodle-osd mode=focus]", "invisible=0"]
    if m:
        for a in m.get("allow") or []:
            app = apps.get(a)
            names = {a.removesuffix(".desktop"), (app or {}).get("name", "")}
            for key, v in [("desktop-entry", a.removesuffix(".desktop"))] + [("app-name", n) for n in sorted(names) if n]:
                v = re.sub(r'[^\w .()+&-]', "", v)
                if v:
                    out += ["", f'[{key}="{v}" mode=focus]', "invisible=0"]
        if "doodle-family" not in (m.get("allow") or []):      # a kid's time limit always shows
            out += ["", '[app-name="Family" mode=focus]', "invisible=0"]
    return "\n".join(out) + "\n"

def _apply(m):
    if store.DEV:
        return
    path = store.CONF / "mako.conf"
    path.parent.mkdir(parents=True, exist_ok=True)
    text = mako_text(m)
    try:
        same = path.read_text() == text
    except OSError:
        same = False
    if not same:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(text)
        tmp.replace(path)
    modes = ["makoctl", "mode", "-a" if m and m.get("quiet", True) else "-r", "focus"]
    for args in ([] if same else [["makoctl", "reload"]]) + [modes]:
        try:
            subprocess.run(args, capture_output=True, timeout=5)
        except (OSError, subprocess.TimeoutExpired):
            pass

def switch(mid, minutes=0, auto=None):
    """Turns a mode on (for some minutes, or until it's turned off) or all of them off (None)."""
    with _lock:
        m = mode(mid) if mid else None
        if mid and not m:
            raise ValueError("That focus mode is gone.")
        minutes = max(0, min(int(minutes or 0), 24 * 60))
        store.update("focus", {"active": mid, "until": time.time() + minutes * 60 if mid and minutes else 0, "auto": auto if mid else None})
        _apply(m)
    for fn in on_change:
        try:
            fn(m)
        except Exception as e:
            print(f"focus: {type(e).__name__}: {e}", flush=True)
    store.broadcast({"type": "status"})
    store.broadcast({"type": "focus", "focus": state()})
    store.broadcast({"type": "apps"})
    store.broadcast({"type": "dock"})
    return state()

def state():
    f = store.get("focus")
    m = active()
    return {"active": f["active"], "name": m["name"] if m else None, "icon": m["icon"] if m else None, "until": f["until"], "modes": f["modes"]}

def _clean(m, old=None):
    ids = lambda v: [str(x)[:200] for x in v if re.fullmatch(r"[\w.+-]+\.desktop", str(x))][:200] if isinstance(v, list) else []
    old = old or {}
    s = m.get("schedule", old.get("schedule"))
    if s:
        hm = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
        if not isinstance(s, dict) or not hm.fullmatch(str(s.get("from"))) or not hm.fullmatch(str(s.get("to"))):
            raise ValueError("Pick a start and an end time.")
        s = {"on": bool(s.get("on", True)), "from": s["from"], "to": s["to"], "days": [d for d in DAYS if d in (s.get("days") or DAYS)] or list(DAYS)}
    return {"name": str(m.get("name", old.get("name", "Focus"))).strip()[:24] or "Focus", "icon": m.get("icon", old.get("icon")) if m.get("icon", old.get("icon")) in ICONS else "moon",
            "quiet": bool(m.get("quiet", old.get("quiet", True))), "allow": ids(m.get("allow", old.get("allow", []))), "hide": ids(m.get("hide", old.get("hide", []))), "schedule": s or None}

def act(a, b):
    with _lock:
        f = store.get("focus")
        modes = f["modes"]
        if a in ("on", "off"):
            return switch(b.get("id") if a == "on" else None, b.get("minutes", 0))
        if a == "add":
            if len(modes) >= 12:
                raise ValueError("There's room for 12 focus modes.")
            base = re.sub(r"[^a-z0-9]+", "-", str(b.get("name", "")).lower()).strip("-")[:24] or "focus"
            mid, n = base, 2
            while any(m["id"] == mid for m in modes):
                mid, n = f"{base}-{n}", n + 1
            modes.append({"id": mid, **_clean(b)})
        elif a == "save":
            i = next((i for i, m in enumerate(modes) if m["id"] == b.get("id")), None)
            if i is None:
                raise ValueError("That focus mode is gone.")
            modes[i] = {"id": modes[i]["id"], **_clean(b, modes[i])}
        elif a == "remove":
            if f["active"] == b.get("id"):
                switch(None)
            modes = [m for m in modes if m["id"] != b.get("id")]
        else:
            raise ValueError("unknown action")
        store.update("focus", {"modes": modes})
        if a == "save" and f["active"] == b.get("id"):
            _apply(active())
        store.broadcast({"type": "focus", "focus": state()})
        store.broadcast({"type": "apps"})
        return state()

def scheduled(modes, when):
    """The mode whose hours it is now, if any. Hours may run past midnight; the day is the one they started on."""
    now_min = when.tm_hour * 60 + when.tm_min
    for m in modes:
        s = m.get("schedule")
        if not s or not s.get("on"):
            continue
        lo, hi = (int(x[:2]) * 60 + int(x[3:]) for x in (s["from"], s["to"]))
        today, yesterday = DAYS[when.tm_wday], DAYS[(when.tm_wday - 1) % 7]
        if (lo <= now_min < hi and today in s["days"]) if lo < hi else \
                (now_min >= lo and today in s["days"]) or (now_min < hi and yesterday in s["days"]):
            return m["id"]
    return None

def watcher():
    """Schedules, and modes that end by themselves. A schedule turns its mode on once, so turning it off sticks."""
    time.sleep(3)
    f = store.get("focus")
    _apply(active())
    was = f["active"] if f["auto"] == "schedule" else None
    while True:
        try:
            f = store.get("focus")
            if f["active"] and f["until"] and time.time() >= f["until"]:
                switch(None)
            want = scheduled(f["modes"], time.localtime())
            if want != was:
                if want and not f["active"]:
                    switch(want, auto="schedule")
                elif not want and f["active"] == was and f["auto"] == "schedule":
                    switch(None)
                was = want
        except Exception as e:
            print(f"focus: {type(e).__name__}: {e}", flush=True)
        time.sleep(10)

SECTION = {"focus": (state, act)}
