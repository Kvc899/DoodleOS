"""Bridge between the Installer app and the root helper /usr/lib/doodle/doodle-install.
The live user may run that one helper through sudo without a password (see /etc/sudoers.d/doodle-live)."""
import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import store

HELPER = os.environ.get("DOODLE_INSTALL_BIN", "/usr/lib/doodle/doodle-install")
_state = {"state": "idle"}
_lock = threading.Lock()

def _helper(*args, inp=None):
    r = subprocess.run(["sudo", "-n", HELPER, *args], input=inp, capture_output=True, text=True, timeout=60)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip()[-300:] or "installer helper failed")
    return json.loads(r.stdout)

def _timezones():
    try:
        out = subprocess.run(["timedatectl", "list-timezones"], capture_output=True, text=True, timeout=10).stdout.split()
    except (OSError, subprocess.TimeoutExpired):
        out = []
    return out or ["UTC"]

def _languages():
    langs = set()
    for f in ("/usr/share/i18n/SUPPORTED",):
        if os.path.exists(f):
            for line in Path(f).read_text().splitlines():
                m = re.match(r"([a-z]{2,3}_[A-Z]{2})\.UTF-8 UTF-8", line)
                if m:
                    langs.add(m.group(1) + ".UTF-8")
    return sorted(langs) or ["en_US.UTF-8"]

def _guess_tz():
    """Best guess without asking the internet: what the live system thinks, unless that's just UTC."""
    try:
        tz = os.path.realpath("/etc/localtime").split("zoneinfo/")[1]
        return tz if tz not in ("UTC", "Etc/UTC") else ""
    except (OSError, IndexError):
        return ""

def info():
    if store.DEV:
        return {"uefi": True, "secure_boot": True, "arch": "x86_64", "memory": 16e9, "live": True, "min_bytes": 24 * 1024**3,
                "timezones": ["America/New_York", "America/Chicago", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Europe/Istanbul", "Asia/Tokyo", "Australia/Sydney", "UTC"],
                "languages": ["de_DE.UTF-8", "en_GB.UTF-8", "en_US.UTF-8", "es_ES.UTF-8", "fr_FR.UTF-8", "ja_JP.UTF-8", "tr_TR.UTF-8"],
                "layouts": [{"id": "us", "name": "English (US)"}, {"id": "gb", "name": "English (UK)"}, {"id": "de", "name": "German"}, {"id": "fr", "name": "French"}, {"id": "tr", "name": "Turkish"}],
                "guess_tz": "Europe/London", "state": _state}
    import system
    base = _helper("info")
    return {**base, "timezones": _timezones(), "languages": _languages(), "layouts": system._layouts(), "guess_tz": _guess_tz(), "state": _state}

def disks():
    if store.DEV:
        return [{"path": "/dev/nvme0n1", "name": "Samsung SSD 980", "size": 512110190592, "kind": "NVMe SSD", "removable": False, "table": "gpt",
                 "systems": ["Windows"], "free": 96 * 1024**3, "busy": False,
                 "parts": [{"path": "/dev/nvme0n1p1", "size": 104857600, "fs": "vfat", "label": "", "type": "C12A7328-F81F-11D2-BA4B-00A0C93EC93B", "mounted": False},
                           {"path": "/dev/nvme0n1p3", "size": 400e9, "fs": "ntfs", "label": "Windows", "type": "EBD0A0A2-B9E5-4433-87C0-68B6B72699C7", "mounted": False}]},
                {"path": "/dev/sda", "name": "WD Blue", "size": 1000204886016, "kind": "SATA drive", "removable": False, "table": "gpt",
                 "systems": [], "free": 0, "busy": False, "parts": [{"path": "/dev/sda1", "size": 1000e9, "fs": "ext4", "label": "Backup", "type": "", "mounted": False}]}]
    return _helper("disks")

def state():
    return dict(_state)

def start(plan):
    with _lock:
        if _state.get("state") == "running":
            return state()
        _state.clear(); _state.update(state="running", step="disk", pct=0, msg="Starting")
    threading.Thread(target=_fake if store.DEV else _run, args=(plan,), daemon=True).start()
    return state()

def _update(**kw):
    _state.update(kw)
    store.broadcast({"type": "install", **_state})

def _hold_sleep():
    """No sleep while it installs, if possible not even when a laptop's lid is closed: a half-written disk doesn't
    start. Holding off the lid needs an active login session, so each hold is tried first; without one, the install
    runs anyway (systemd-inhibit would otherwise refuse to start it at all)."""
    if not shutil.which("systemd-inhibit"):
        return []
    for what in ("sleep:idle:handle-lid-switch", "sleep:idle"):
        cmd = ["systemd-inhibit", f"--what={what}", "--who=DoodleOS installer", "--why=Installing DoodleOS", "--mode=block"]
        try:
            if subprocess.run([*cmd, "true"], capture_output=True, timeout=10).returncode == 0:
                return cmd
        except (OSError, subprocess.SubprocessError):
            pass
    return []

def _run(plan):
    try:
        p = subprocess.Popen([*_hold_sleep(), "sudo", "-n", HELPER, "run"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        p.stdin.write(json.dumps(plan)); p.stdin.close()
        for line in p.stdout:
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            if "error" in ev:
                _update(state="error", error=ev["error"])
            elif ev.get("done"):
                _update(state="done", pct=100, msg="Done")
            elif "step" in ev:
                _update(step=ev["step"], pct=ev.get("pct", _state.get("pct", 0)), msg=ev.get("msg", ""))
        rc = p.wait()
        if rc and _state.get("state") == "running":
            _update(state="error", error=(p.stderr.read() or "The installer stopped unexpectedly.").strip()[-300:])
    except Exception as e:     # never leave the UI spinning
        _update(state="error", error=str(e))

def _fake(plan):
    for step, pct, msg in [("disk", 2, "Preparing the disk"), ("format", 6, "Formatting")] + [("copy", p, "Copying files") for p in range(10, 81, 5)] + \
                          [("configure", 82, "Setting up your account"), ("boot", 90, "Making it start up"), ("finish", 98, "Finishing")]:
        _update(step=step, pct=pct, msg=msg)
        time.sleep(0.35)
    _update(state="done", pct=100, msg="Done")
