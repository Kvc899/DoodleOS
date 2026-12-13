"""Voice control: press Super + Shift + Space and say it. Everything happens on this computer: whisper.cpp turns the
recording into words, then the same actions as Spotlight and the AI are used (with the same confirm cards).

The microphone is on only from the shortcut until you stop talking. The recording is deleted as soon as it's turned into
words. The speech model (60 MB, about a hundred languages) downloads the first time."""
import array
import math
import os
import re
import signal
import subprocess
import threading
import time
from pathlib import Path

import models
import store

ENGINE = "/usr/lib/doodle/whisper/whisper-cli"
RATE = 16000
_lock = threading.Lock()
_now = {"proc": None, "n": 0, "cancel": False}

def _file():
    return Path(os.environ.get("XDG_RUNTIME_DIR", "/tmp")) / "doodle" / "voice.raw"

def model():
    """The model that's used: the one chosen in Settings, or the one that's there."""
    want = store.get("voice").get("model") or "voice"
    for mid in (want, "voice", "voice-better"):
        m = models.extra(mid)
        if m["installed"]:
            return m
    return None

def state(_q=None):
    v = store.get("voice")
    return {**v, "engine": store.DEV or os.path.exists(ENGINE), "ready": store.DEV or bool(model() and os.path.exists(ENGINE)),
            "models": [{**models.extra(i), "name": n, "text": t} for i, n, t in (("voice", "Standard", "Quick and good"), ("voice-better", "More exact", "Better with accents and names, slower"))]}

def _level(raw):
    a = array.array("h", raw[:len(raw) // 2 * 2])
    return math.sqrt(sum(x * x for x in a) / len(a)) if a else 0.0

def hear(raw, rate=RATE, quiet_end=1.3):
    """Follows the loudness: (has somebody spoken, have they stopped). The room's own noise is the yardstick."""
    step = rate // 10 * 2
    lv = [_level(raw[i:i + step]) for i in range(0, len(raw) - step + 1, step)]
    if len(lv) < 5:
        return False, False
    floor = sorted(lv)[len(lv) // 8]
    limit = max(floor * 2.6, 260)
    loud = [i for i, x in enumerate(lv) if x > limit]
    spoke = len(loud) >= 3
    return spoke, spoke and len(lv) - 1 - loud[-1] >= quiet_end * 10

def _say(**k):
    store.broadcast({"type": "voice", **k})

def listen(b=None):
    """Records until the person stops talking. Answers {text}; the loudness goes out as events for the moving circle."""
    b = b or {}
    cfg = store.get("voice")
    if not cfg["enabled"]:
        raise ValueError("Voice control is off. Turn it on in Settings › AI.")
    if store.DEV:
        for i in range(14):
            _say(state="listening", level=abs(math.sin(i / 2)))
            time.sleep(0.1)
        return {"text": str(b.get("pretend") or "turn on dark mode")}
    m = model()
    if not os.path.exists(ENGINE):
        raise ValueError("Voice control isn't ready yet. It comes in a later version of DoodleOS.")
    if not m:
        return {"need_model": True, "size": models.extra("voice")["size"]}
    with _lock:
        if _now["proc"]:
            raise ValueError("Already listening.")
        f = _file()
        f.unlink(missing_ok=True)
        out = os.open(f, os.O_CREAT | os.O_WRONLY, 0o600)     # both programs write plain sound to their output, not to a named file
        p = _now["proc"] = subprocess.Popen(["pw-record", "--rate", str(RATE), "--channels", "1", "--format", "s16", "--raw", "-"] if _raw_ok() else
                                            ["parec", "--rate", str(RATE), "--channels", "1", "--format", "s16le", "--raw"],
                                            stdout=out, stderr=subprocess.DEVNULL)
        os.close(out)
        _now["cancel"] = False
    short, start, spoke = bool(b.get("short")), time.time(), False
    try:
        while time.time() - start < (6 if short else 25):
            time.sleep(0.1)
            if _now["cancel"] or p.poll() is not None:
                break
            raw = f.read_bytes()
            _say(state="listening", level=round(min(1, _level(raw[-RATE // 5 * 2:]) / 5000), 2))
            spoke, done = hear(raw, quiet_end=0.8 if short else 1.3)
            if done or (not spoke and time.time() - start > (6 if short else 8)):
                break
    finally:
        if p.poll() is None:
            p.send_signal(signal.SIGINT)
            try:
                p.wait(2)
            except subprocess.TimeoutExpired:
                p.kill()
        with _lock:
            _now["proc"] = None
    try:
        raw = f.read_bytes()
    except OSError:
        raw = b""
    f.unlink(missing_ok=True)
    if _now["cancel"] and not b.get("keep"):
        return {"text": "", "cancelled": True}
    if not raw:
        raise ValueError("No microphone was found. Check Settings › Sound.")
    if not hear(raw)[0]:
        return {"text": "", "silent": True}
    _say(state="thinking", level=0)
    return {"text": words(raw, m["path"], cfg.get("language") or "auto")}

_raw = None
def _raw_ok():
    """pw-record writes plain sound without a header from PipeWire 1.2 on; parec always could."""
    global _raw
    if _raw is None:
        try:
            _raw = "--raw" in subprocess.run(["pw-record", "--help"], capture_output=True, text=True, timeout=5, check=False).stdout
        except (OSError, subprocess.TimeoutExpired):
            _raw = False
    return _raw

def words(raw, model_path, lang="auto"):
    import wave
    w = _file().with_suffix(".wav")
    with wave.open(str(w), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(raw + b"\0" * RATE)        # half a second of silence at the end helps the last word
    try:
        r = subprocess.run([ENGINE, "-m", model_path, "-f", str(w), "-l", lang if re.fullmatch(r"[a-z]{2,3}|auto", lang) else "auto", "-nt", "-np", "-nf", "-t", str(max(2, min(8, (os.cpu_count() or 4) * 3 // 4)))],
                           capture_output=True, text=True, timeout=90, check=False)
    except subprocess.TimeoutExpired:
        raise ValueError("Understanding that took too long on this computer.")
    finally:
        w.unlink(missing_ok=True)
    t = " ".join(re.sub(r"\[[^\]]*\]|\([^)]*\)|♪", " ", r.stdout).split())
    return t.strip()

def stop(b=None):
    """The stop button: uses what was said so far. Escape (cancel) throws it away."""
    _now["cancel"] = bool((b or {}).get("cancel"))
    p = _now["proc"]
    if p and p.poll() is None:
        p.send_signal(signal.SIGINT)
    return {"ok": True}

YES = re.compile(r"\b(yes|yeah|yep|yup|ok|okay|sure|do it|go ahead|please|confirm|ja|jo|oui|s[ií]|sim|da|tak|hai|evet|ano)\b", re.I)
NO = re.compile(r"\b(no|nope|cancel|stop|don'?t|nein|nej|nei|non|nie|hay[ıi]r|não)\b", re.I)

def meant(text):
    """Said at a confirm card: True, False, or None when it was neither (then nothing happens)."""
    return False if NO.search(text) else True if YES.search(text) else None

def yes_no(_b=None):
    r = listen({"short": True})
    return {**r, "ok": meant(r.get("text", ""))}

def settings(b):
    v = {k: b[k] for k in ("language", "model") if isinstance(b.get(k), str) and len(b[k]) < 40}
    if "enabled" in b:
        v["enabled"] = bool(b["enabled"])
    store.update("voice", v)
    if v.get("model") and not models.extra(v["model"])["installed"]:
        models.download(v["model"])
    return state()

GET = {"voice": state}
POST = {"voice/listen": listen, "voice/stop": stop, "voice/yes-no": yes_no, "voice/settings": settings, "voice/get": lambda b: models.download("voice") or {"ok": True}}
