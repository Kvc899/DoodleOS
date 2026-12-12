"""Screenshots and screen recordings (Super + Shift + S). The shell draws the toolbar and the area; this takes the picture.

Pictures go to Pictures/Screenshots and the clipboard, recordings to Videos/Screen Recordings. Everything stays on this
computer. While something records, the top bar shows it, whoever started it."""
import json
import os
import re
import shutil
import signal
import subprocess
import threading
import time

import apps
import store

TITLE_BAR = 28                     # DoodleOS's own title bars (themes/DoodleOS-*/labwc/themerc); above it, 1 px of border
_rec = {}                          # {"proc", "path", "since", "sound", "mods"} while recording
_lock = threading.Lock()
notify = None                      # doodled.notify, set at start

def _folder(*parts):
    p = store.HOME.joinpath(*parts)
    p.mkdir(parents=True, exist_ok=True)
    return p

def _free(path):
    """Never over an older file: two pictures in one second get a number."""
    n, p = 2, path
    while p.exists():
        p = path.with_name(f"{path.stem} ({n}){path.suffix}")
        n += 1
    return p

def outputs():
    try:
        return [o for o in json.loads(subprocess.run(["wlr-randr", "--json"], capture_output=True, text=True, timeout=5).stdout) if o.get("enabled", True)]
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return []

def _title_bar_above(x, y, w):
    """Does DoodleOS draw a title bar on top of this window? Its colour right above the window says so."""
    r = subprocess.run(["grim", "-t", "ppm", "-g", f"{x + w // 4},{y - TITLE_BAR // 2} 1x1", "-"], capture_output=True, timeout=10)
    px = r.stdout[-3:]
    if len(px) != 3:
        return False
    theme = "DoodleOS-Dark" if __import__("session").dark_now() else "DoodleOS-Light"
    try:
        text = open(f"/usr/share/themes/{theme}/labwc/themerc", encoding="utf-8").read()
    except OSError:
        return False
    for m in re.finditer(r"^window\.(?:in)?active\.title\.bg\.color\s*:\s*#([0-9a-fA-F]{6})", text, re.M):
        want = bytes.fromhex(m.group(1))
        if all(abs(a - b) <= 4 for a, b in zip(px, want)):
            return True
    return False

def window_rect(wid=None):
    """The window in front (or the one asked for), with its title bar, as "x,y WxH"."""
    if wid is not None:
        apps.window_cmd("activate", int(wid))
        time.sleep(0.35)
    g = apps.front_geometry()
    if not g:
        raise ValueError("There's no window in front to take a picture of.")
    x, y, w, h = g["geometry"]
    sw, sh = g["screen"]
    if y > TITLE_BAR and _title_bar_above(x, y, w):
        y, h = y - TITLE_BAR, h + TITLE_BAR
    x2, y2 = min(x + w, sw), min(y + h, sh)
    x, y = max(x, 0), max(y, 0)
    if x2 - x < 2 or y2 - y < 2:
        raise ValueError("That window isn't on the screen.")
    return f"{x},{y} {x2 - x}x{y2 - y}"

def _rect(b):
    """What to capture: None is everything. The shell sends whole numbers in screen coordinates."""
    mode = b.get("mode", "area")
    if mode == "window":
        return window_rect(b.get("window"))
    if mode == "area" and b.get("rect"):
        x, y, w, h = (int(v) for v in b["rect"])
        if w < 2 or h < 2:
            raise ValueError("That area is too small.")
        return f"{x},{y} {w}x{h}"
    if mode == "area":                       # from a terminal, without the toolbar
        geo = subprocess.run(["slurp", "-d"], capture_output=True, text=True).stdout.strip()
        if not geo:
            raise InterruptedError
        return geo
    return None

def _wait(b):
    time.sleep(0.25)                         # the toolbar goes away first
    for _ in range(max(0, min(int(b.get("delay") or 0), 30))):
        time.sleep(1)

def screenshot(b):
    """Returns the path, or None when cancelled."""
    path = _free(_folder("Pictures", "Screenshots") / time.strftime("Screenshot %Y-%m-%d at %H.%M.%S.png"))
    if store.DEV:
        return str(path)
    _wait(b)
    try:
        geo = _rect(b)
    except InterruptedError:
        return None
    args = ["grim", *(["-c"] if b.get("pointer") else []), *(["-g", geo] if geo else [])]
    if not geo and b.get("output") and re.fullmatch(r"[\w.-]+", str(b["output"])):
        args += ["-o", b["output"]]
    subprocess.run(args + [str(path)], timeout=20, check=True)
    with open(path, "rb") as f:
        subprocess.run(["wl-copy", "--type", "image/png"], stdin=f, timeout=5)
    if not b.get("ask"):
        _tell("Screenshot saved", "Copied too. Click to open it.", path)
    return str(path)

def _tell(title, body, path):
    """A notification that opens the file when it's clicked."""
    def run():
        r = subprocess.run(["notify-send", "-a", "DoodleOS", "-i", str(path) if path.suffix == ".png" else "video-x-generic", "-A", "default=Open",
                            title, body], capture_output=True, text=True)
        if r.stdout.strip() == "default":
            subprocess.Popen(["gio", "open", str(path)], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    threading.Thread(target=run, daemon=True).start()

# ---------------------------------------------------------------- recording
def state():
    with _lock:
        return {"recording": bool(_rec), "since": _rec.get("since"), "sound": _rec.get("sound"), "available": store.DEV or bool(shutil.which("wf-recorder"))}

def _pactl(*a):
    try:
        return subprocess.run(["pactl", *a], capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return ""

def _sound(kind):
    """(what wf-recorder listens to, PipeWire modules to take away again afterwards)."""
    sink, mic = _pactl("get-default-sink"), _pactl("get-default-source")
    if kind == "computer" and sink:
        return sink + ".monitor", []
    if kind == "microphone" and mic:
        return mic, []
    if kind == "both" and sink and mic:      # mixed in a speaker that nobody hears
        mods = [_pactl("load-module", "module-null-sink", "sink_name=doodle_recording", "sink_properties=device.description=Recording"),
                _pactl("load-module", "module-loopback", f"source={sink}.monitor", "sink=doodle_recording", "latency_msec=40"),
                _pactl("load-module", "module-loopback", f"source={mic}", "sink=doodle_recording", "latency_msec=40")]
        return "doodle_recording.monitor", [m for m in mods if m.isdigit()]
    return None, []

def start(b):
    if store.DEV:
        with _lock:
            _rec.update(since=time.time(), sound="none", path="/dev/null")
        store.broadcast({"type": "capture", **state()})
        return state()
    if not shutil.which("wf-recorder"):
        raise ValueError("Screen recording isn't installed. Get the newest update in Settings › Software Update.")
    with _lock:
        if _rec:
            raise ValueError("A recording is already running.")
        _rec["since"] = None                 # holds the place while the toolbar goes away
    try:
        _wait(b)
        geo = _rect(b)
        path = _free(_folder("Videos", "Screen Recordings") / time.strftime("Recording %Y-%m-%d at %H.%M.%S.mp4"))
        sound = b.get("sound") if b.get("sound") in ("computer", "microphone", "both") else "none"
        source, mods = _sound(sound)
        args = ["wf-recorder", "-y", "-f", str(path), "-c", "libx264", "-p", "preset=veryfast", "-p", "crf=23", "-x", "yuv420p"]
        if geo:
            x, y, w, h = map(int, re.split(r"[,x ]", geo))
            args += ["-g", f"{x},{y} {w // 2 * 2}x{h // 2 * 2}"]      # H.264 wants even sizes
        else:
            outs = [o["name"] for o in outputs()]
            name = b.get("output") if b.get("output") in outs else (outs[0] if outs else None)
            if name and len(outs) > 1:
                args += ["-o", name]
        if source:
            args += [f"--audio={source}"]
        log = open(store.DATA / "recording.log", "wb")
        proc = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        log.close()
        with _lock:
            _rec.update(proc=proc, path=path, since=time.time(), sound=sound, mods=mods)
        threading.Thread(target=_watch, args=(proc,), daemon=True).start()
    except InterruptedError:
        with _lock:
            _rec.clear()
    except Exception:
        with _lock:
            _rec.clear()
        raise
    finally:
        store.broadcast({"type": "capture", **state()})
    return state()

def _watch(proc):
    """Runs until the recorder stops, for whatever reason, and says where the file is."""
    proc.wait()
    with _lock:
        r = dict(_rec)
        _rec.clear()
    for m in reversed(r.get("mods") or []):
        _pactl("unload-module", m)
    store.broadcast({"type": "capture", **state()})
    p = r.get("path")
    if p and p.exists() and p.stat().st_size > 1000:
        _tell("Recording saved", f"{p.name}. Click to watch it.", p)
    else:
        try:
            why = (store.DATA / "recording.log").read_text(errors="replace").strip().splitlines()[-1][:160]
        except (OSError, IndexError):
            why = ""
        if notify:
            notify("The recording didn’t work", why or "The recorder stopped right away.")

def stop(_b=None):
    with _lock:
        proc = _rec.get("proc")
        if store.DEV:
            _rec.clear()
    if proc and proc.poll() is None:
        os.kill(proc.pid, signal.SIGINT)     # finishes the file properly
        try:
            proc.wait(15)
        except subprocess.TimeoutExpired:
            proc.kill()
    if store.DEV:
        store.broadcast({"type": "capture", **state()})
    return state()

def remember(b):
    keep = {"mode": ("area", "window", "screen"), "sound": ("none", "computer", "microphone", "both")}
    v = {k: b[k] for k, ok in keep.items() if b.get(k) in ok}
    if b.get("delay") in (0, 3, 10):
        v["delay"] = b["delay"]
    if isinstance(b.get("pointer"), bool):
        v["pointer"] = b["pointer"]
    return store.update("capture", v)

def post_start(b):
    """The toolbar's button: a picture or a recording. Recording starts in the background so the toolbar can close."""
    remember(b)
    if b.get("record"):
        def run():
            try:
                start(b)
            except (ValueError, OSError, subprocess.SubprocessError) as e:
                if notify:
                    notify("The recording didn’t start", str(e))
        threading.Thread(target=run, daemon=True).start()
        return {"ok": True}
    return {"path": screenshot(b)}

GET = {"capture": lambda q: {**state(), **store.get("capture"), "windows": [
    {"id": w["id"], "title": w.get("title") or w.get("app_id"), "app": w.get("app")} for w in apps.windows() if not w.get("minimized")]}}
POST = {"capture": post_start, "capture/stop": stop, "capture/toggle": lambda b: stop() if state()["recording"] else store.broadcast(
    {"type": "shell", "cmd": "capture", "arg": {"record": True}}) or {"ok": True}}
