"""Installed apps (.desktop files), their icons, launching, and open windows."""
import configparser
import json
import locale
import os
import shlex
import shutil
import subprocess
import threading
import time
from pathlib import Path

import store

XDG_DIRS = [Path(p) / "applications" for p in
            [str(store.HOME / ".local/share"), "/var/lib/flatpak/exports/share",
             str(store.HOME / ".local/share/flatpak/exports/share"), "/usr/local/share", "/usr/share"]]
ICON_DIRS = [store.HOME / ".local/share/icons", store.HOME / ".icons", Path("/var/lib/flatpak/exports/share/icons"),
             store.HOME / ".local/share/flatpak/exports/share/icons", Path("/usr/share/icons")]
ICON_THEMES = ["Adwaita", "hicolor"]
SIZES = ["scalable", "512x512", "256x256", "192x192", "128x128", "96x96", "64x64", "48x48", "32x32"]
DEV_FIXTURE = Path(__file__).parent / "dev" / "apps.json"

_apps = {}
_lock = threading.Lock()
_icons = {}
_windows = []
_win_proc = None
_cmd_lock = threading.Lock()

def _lang():
    try:
        loc = locale.getlocale()[0] or os.environ.get("LANG", "")
    except ValueError:
        loc = ""
    loc = loc.split(".")[0]
    return [loc, loc.split("_")[0]] if loc else []

HIDE = {"footclient.desktop", "foot-server.desktop", "debian-xterm.desktop", "debian-uxterm.desktop", "display-im6.q16.desktop",
        "org.gnome.Epiphany.WebApp.desktop", "yelp.desktop", "mate-polkit.desktop", "xdg-desktop-portal-gtk.desktop"}
RENAME = {"foot.desktop": "Terminal", "chromium.desktop": "Chromium", "org.gnome.Epiphany.desktop": "Browser"}

def _bin(exec_line):
    """The program a .desktop Exec= line starts, as a real path (to recognise a running app by its program)."""
    try:
        prog = shlex.split(exec_line)[0] if exec_line else ""
        if prog == "env":
            prog = next((a for a in shlex.split(exec_line)[1:] if "=" not in a), "")
        found = shutil.which(prog) if prog else None
        return os.path.realpath(found) if found else ""
    except ValueError:
        return ""

def _parse(path):
    cp = configparser.RawConfigParser(interpolation=None, strict=False, delimiters=("=",))
    cp.optionxform = str
    try:
        cp.read(path, encoding="utf-8")
        e = cp["Desktop Entry"]
    except Exception:
        return None
    if e.get("Type") != "Application" or e.get("NoDisplay") == "true" or e.get("Hidden") == "true":
        return None
    show_in = e.get("OnlyShowIn")
    if show_in and not any(d in show_in.split(";") for d in ("DoodleOS", "labwc", "wlroots")):
        return None
    if any(d in (e.get("NotShowIn") or "").split(";") for d in ("DoodleOS", "labwc", "wlroots")):
        return None
    if e.get("TryExec") and not shutil.which(e.get("TryExec")):
        return None
    # Terminal-only tools (vim, htop…) and helper entries don't belong in Launchpad; they still run from a terminal.
    if path.name in HIDE or e.get("Terminal") == "true":
        return None
    name = RENAME.get(path.name) or next((e.get(f"Name[{l}]") for l in _lang() if e.get(f"Name[{l}]")), None) or e.get("Name", path.stem)
    return {"id": path.name, "name": name, "icon": e.get("Icon", ""), "generic": e.get("GenericName", ""),
            "comment": e.get("Comment", ""), "keywords": e.get("Keywords", ""),
            "categories": [c for c in e.get("Categories", "").split(";") if c],
            "wmclass": e.get("StartupWMClass", ""), "path": str(path), "terminal": e.get("Terminal") == "true",
            "mime": [m for m in e.get("MimeType", "").split(";") if m], "bin": _bin(e.get("Exec", ""))}

def scan():
    if store.DEV:
        apps = json.loads(DEV_FIXTURE.read_text())
        found = {a["id"]: a for a in apps}
    else:
        found = {}
        for d in XDG_DIRS:                 # earlier dirs win (user overrides system)
            if not d.is_dir():
                continue
            for p in d.rglob("*.desktop"):
                if p.name in found:
                    continue
                a = _parse(p)
                if a:
                    found[p.name] = a
    with _lock:
        _apps.clear()
        _apps.update(found)
    store.broadcast({"type": "apps"})
    return found

def all_apps():
    with _lock:
        return sorted(_apps.values(), key=lambda a: a["name"].lower())

def get(app_id):
    with _lock:
        return _apps.get(app_id)

def watcher():
    """Rescan when an app is installed or removed (cheap mtime check)."""
    last = None
    while True:
        try:
            sig = tuple(int(d.stat().st_mtime) for d in XDG_DIRS if d.is_dir())
        except OSError:
            sig = None
        if sig != last:
            last = sig
            scan()
        time.sleep(4)

def launch(app_id, files=()):
    a = get(app_id)
    if not a:
        raise KeyError(app_id)
    if store.DEV:
        store.broadcast({"type": "toast", "text": f"Opening {a['name']}"})
        return a
    subprocess.Popen(["gio", "launch", a["path"], *files], start_new_session=True,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return a

# ---------- icons ----------
def forget_icons():
    """The theme changed: look for every icon again."""
    _icons.clear()

def icon_path(name, size=96):
    if not name:
        return None
    if name.startswith("/"):
        return name if os.path.isfile(name) else None
    key = (name, size)
    if key in _icons:
        return _icons[key]
    import themes
    found = themes.icon(name)
    if found:
        _icons[key] = found
        return found
    for base in ICON_DIRS:
        for theme in ICON_THEMES:
            for s in SIZES:
                for sub in ("apps", "devices", "places", "mimetypes", "categories", "status", "legacy"):
                    for ext in (".svg", ".png"):
                        p = base / theme / s / sub / (name + ext)
                        if p.is_file():
                            found = str(p)
                            break
                    if found: break
                if found: break
            if found: break
        if found: break
    if not found:
        for ext in (".svg", ".png", ".xpm"):
            p = Path("/usr/share/pixmaps") / (name + ext)
            if p.is_file():
                found = str(p)
                break
    _icons[key] = found
    return found

# ---------- windows (dock running dots, switching) ----------
# Windows that belong to the system rather than to an app: kept out of the Dock, named plainly in the bar.
SYSTEM_WINDOWS = {"org.doodleos.Preview": "Quick Look", "polkit-mate-authentication-agent-1": "Password", "polkit-gnome-authentication-agent-1": "Password",
                  "lxqt-policykit-agent": "Password", "gcr-prompter": "Password", "pinentry-gnome3": "Password",
                  "org.doodleos.Setup": "Welcome", "doodle-setup": "Welcome",
                  "org.doodleos.AppCheck": "App Check", "org.doodleos.AppInstaller": "Install App"}
PORTAL = "xdg-desktop-portal-gtk"      # shows the print, open and save windows of other apps: they go by their own title

def _match(win):
    """Find the .desktop entry for a window's app_id."""
    aid = (win.get("app_id") or "").lower()
    with _lock:
        for a in _apps.values():
            stem = a["id"][:-8].lower()
            if aid and (aid == stem or aid == a["wmclass"].lower() or stem.endswith("." + aid)):
                return a["id"]
    return None

def windows():
    return _windows

_spaces, _waiting = [], {}

def workspaces():
    return _spaces

def _helper_said(d):
    """doodle-windows says something other than the window list: workspaces, or the answer to "geometry"."""
    global _spaces
    if "workspaces" in d:
        if d["workspaces"] != _spaces:
            _spaces = d["workspaces"]
            store.broadcast({"type": "workspaces", "workspaces": _spaces})
    elif "geometry" in d:
        w = _waiting.pop(str(d.get("tag")), None)
        if w:
            w[1] = d
            w[0].set()

def hidden(cmd):
    """Does something only the window manager can (session.HIDDEN_KEYS): "snap:left", "send:3"."""
    import session
    key = session.HIDDEN_KEYS.get(cmd)
    if not key:
        raise ValueError("unknown window command")
    window_cmd("combo", f"WCA {key[-1]}")

def front_geometry():
    """{"geometry": [x, y, w, h], "screen": [w, h]} of the window in front, or None."""
    import session
    tag, w = str(time.monotonic_ns()), [threading.Event(), None]
    _waiting[tag] = w
    k = session.HIDDEN_KEYS
    window_cmd("geometry", f"{tag} {k['corner:start'][-1]} {k['corner:end'][-1]}")
    w[0].wait(3)
    _waiting.pop(tag, None)
    return w[1] if w[1] and w[1].get("geometry") else None

def front():
    """The window in front, or None."""
    return next((w for w in _windows if w.get("activated") and not w.get("minimized")), None)

def window_cmd(cmd, wid=None):
    if store.DEV:
        return
    if _win_proc and _win_proc.poll() is None:
        with _cmd_lock:                                     # several threads ask for things
            _win_proc.stdin.write(f"{cmd} {wid if wid is not None else ''}\n".encode())
            _win_proc.stdin.flush()

def window_watcher():
    global _win_proc, _windows, _spaces
    if store.DEV:
        _spaces = [{"n": n, "name": f"Workspace {n}", "active": n == 1} for n in range(1, 5)]
        _windows = [{"id": 1, "app_id": "org.gnome.Nautilus", "title": "Home", "activated": True, "minimized": False,
                     "app": "org.gnome.Nautilus.desktop"}]
        return
    while True:
        if not os.environ.get("WAYLAND_DISPLAY"):
            time.sleep(5)
            continue
        try:
            _win_proc = subprocess.Popen(["doodle-windows"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         stderr=subprocess.DEVNULL)
            for line in _win_proc.stdout:
                try:
                    ws = json.loads(line)
                except ValueError:
                    continue
                if isinstance(ws, dict):
                    _helper_said(ws)
                    continue
                for w in ws:
                    aid = w.get("app_id") or ""
                    label = (w.get("title") or "Open") if aid == PORTAL else SYSTEM_WINDOWS.get(aid)
                    if label:
                        w.update(app=None, system=True, label=label)
                    else:
                        w["app"] = _match(w)
                _windows = ws
                store.broadcast({"type": "windows", "windows": ws})
        except OSError:
            pass
        time.sleep(2)   # helper exited (compositor restart?): try again
