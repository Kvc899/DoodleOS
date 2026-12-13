"""Settings › Accessibility: the screen reader (Orca, with its own voice that needs no internet), zoom, contrast, bigger text
and bigger mouse pointers. Super + Alt + S turns the screen reader on and off from anywhere."""
import shutil

import session
import store

SIZES = (24, 32, 48, 64, 96)

def state(_q=None):
    return {**store.get("look"), **store.get("access"), "reader_there": store.DEV or bool(shutil.which("orca"))}

def _voice():
    """The speech service talks to PipeWire itself. Through the PulseAudio door it stops after the first words and takes the
    screen reader with it. Somebody's own settings file is left alone."""
    f, base = store.HOME / ".config/speech-dispatcher/speechd.conf", "/etc/speech-dispatcher/speechd.conf"
    try:
        if not f.exists():
            t = open(base, encoding="utf-8").read()
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(t + '\n# Set by DoodleOS\nAudioOutputMethod "pipewire"\n')
            session._q("pkill", "-x", "speech-dispatch")
    except OSError:
        pass

def apply():
    """At login and after a change."""
    if store.DEV:
        return
    a = store.get("access")
    if a["reader"]:
        _voice()
    session._q("gsettings", "set", "org.gnome.desktop.interface", "cursor-size", str(a["cursor"]))
    session._q("gsettings", "set", "org.gnome.desktop.interface", "toolkit-accessibility", "true" if a["reader"] else "false")
    session._q("gsettings", "set", "org.gnome.desktop.a11y.applications", "screen-reader-enabled", "true" if a["reader"] else "false")
    session._q("systemctl", "--user", "start" if a["reader"] else "stop", "doodle-reader.service")

def act(b):
    v = {}
    if "cursor" in b:
        if int(b["cursor"]) not in SIZES:
            raise ValueError("No such size.")
        v["cursor"] = int(b["cursor"])
    if "reader" in b:
        if b["reader"] and not state()["reader_there"]:
            raise ValueError("The screen reader isn't installed. Get “Orca” with: sudo apt install orca")
        v["reader"] = bool(b["reader"])
    store.update("access", v)
    if "cursor" in v:
        session.labwc()
    apply()
    store.broadcast({"type": "access"})
    return state()

def toggle(_b=None):
    on = not store.get("access")["reader"]
    act({"reader": on})
    if hooks.get("notify"):
        hooks["notify"]("Screen reader", "On. Super + Alt + S turns it off." if on else "Off")
    return {"on": on}

hooks = {}
SECTION = {"access": (state, lambda _a, b: act(b))}
POST = {"access/reader": toggle}
