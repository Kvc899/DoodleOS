"""Settings store and live-event hub shared by all doodled modules."""
import copy
import json
import os
import queue
import threading
from pathlib import Path

HOME = Path(os.environ.get("DOODLE_HOME") or Path.home())
CONF = HOME / ".config" / "doodle"
DATA = HOME / ".local" / "share" / "doodle"
DEV = os.environ.get("DOODLE_DEV") == "1"   # development on a non-DoodleOS machine: no system commands

DEFAULTS = {
    "look": {"theme": "auto", "text_size": "normal", "high_contrast": False, "reduce_motion": False,
             "wallpaper": "glow", "accent": "#F5E636", "clock_24h": False, "show_seconds": False},
    "dock": {"pinned": ["org.gnome.Nautilus.desktop", "chromium.desktop", "org.gnome.TextEditor.desktop",
                        "doodle-store.desktop", "foot.desktop", "doodle-settings.desktop"],
             "size": 52, "autohide": False, "position": "bottom"},
    "ai": {"enabled": True, "model": None, "vision": True, "idle_unload": 120, "history": True,
           "apps_may_use_ai": True},
    "clipboard": {"enabled": True, "keep": 200, "forget_after_hours": 0, "ignore_secrets": True},
    "power": {"lock_after_min": 5, "screen_off_min": 10, "sleep_after_min": 30, "lock_on_sleep": True},
    "input": {"natural_scroll": True, "tap_to_click": True, "pointer_speed": 0.0, "repeat_rate": 30,
              "repeat_delay": 400, "layout": "us", "variant": ""},
    "display": {"night_light": False, "night_temp": 4000, "night_when": "fixed", "night_from": "19:00", "night_to": "07:00", "tone": 6500, "outputs": {}},
    "notifications": {"dnd": False},
    "compat": {"ask_every_time": False},
    "antivirus": {"realtime": True},
    "tiling": {"workspaces": 4, "names": [], "gap": 0, "edges": True},
    "capture": {"mode": "area", "sound": "none", "delay": 0, "pointer": False},
    "focus": {"active": None, "until": 0, "auto": None, "modes": [
        {"id": "work", "name": "Work", "icon": "file", "quiet": True, "allow": [], "hide": [], "schedule": None},
        {"id": "gaming", "name": "Gaming", "icon": "game", "quiet": True, "allow": [], "hide": [], "schedule": None}]},
    "low_power": {"on": False, "auto": True, "at": 20},
    "widgets": {"on": True, "items": []},
    "weather": {"place": None, "unit": "c"},
    "actions": {"enabled": True, "small_free": False},
    "files_ai": {"enabled": False, "contents": True, "skip": []},
    "writer": {"language": "English", "apps": {}},
    "voice": {"enabled": True, "language": "auto", "model": None},
    "backup": {"drive": None, "every": "day", "folders": ["Documents", "Pictures", "Music", "Videos", "Desktop", "Downloads"], "last": 0, "keep": 12},
    "gaming": {"overlay": False, "auto_focus": True, "performance": True},
    "phone": {"enabled": False, "notifications": True, "clipboard": True, "files": True},
    "theme": {"icons": "", "current": None, "before": None},
    "access": {"cursor": 24, "reader": False, "zoom": 2.0},
    "developer": {"on": False},
    "crash": {"always": False},
    "setup_done": False,
}

_lock = threading.Lock()
_settings = None

def _merge(d, base):
    out = copy.deepcopy(base)
    for k, v in (d or {}).items():
        out[k] = _merge(v, out[k]) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out

def settings():
    global _settings
    with _lock:
        if _settings is None:
            try:
                _settings = _merge(json.loads((CONF / "settings.json").read_text()), DEFAULTS)
            except (OSError, ValueError):
                _settings = copy.deepcopy(DEFAULTS)
        return copy.deepcopy(_settings)

def reload():
    """Forget the cached settings so the next read comes from disk (used by other processes, e.g. DoodleRunner)."""
    global _settings
    with _lock:
        _settings = None

def get(section):
    return settings().get(section)

def replace(section, values):
    """Like update, but what isn't in values goes back to the default instead of staying."""
    global _settings
    settings()
    with _lock:
        _settings[section] = copy.deepcopy(DEFAULTS.get(section, {}))
    return update(section, values)

def update(section, values):
    """Merge values into a settings section, save atomically, and tell every surface."""
    global _settings
    settings()
    with _lock:
        cur = _settings.get(section)
        _settings[section] = _merge(values, cur) if isinstance(cur, dict) else values
        CONF.mkdir(parents=True, exist_ok=True)
        tmp = CONF / "settings.json.tmp"
        tmp.write_text(json.dumps(_settings, indent=1))
        os.replace(tmp, CONF / "settings.json")
        new = copy.deepcopy(_settings[section])
    broadcast({"type": "settings", "section": section, "value": new})
    if section == "look":
        broadcast({"type": "look", "look": new})
    return new

# ---------- events (Server-Sent Events to every open surface) ----------
_subs = set()
_sub_lock = threading.Lock()

def subscribe():
    q = queue.Queue(maxsize=500)
    with _sub_lock:
        _subs.add(q)
    return q

def unsubscribe(q):
    with _sub_lock:
        _subs.discard(q)

status_soon = None      # doodled sets it: look at the system's status now instead of in a few seconds

def broadcast(event):
    if event == {"type": "status"} and status_soon:
        status_soon()
    data = json.dumps(event)
    with _sub_lock:
        for q in list(_subs):
            try:
                q.put_nowait(data)
            except queue.Full:
                _subs.discard(q)   # a stuck client; it will reconnect
