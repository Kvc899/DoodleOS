"""Backup to a USB drive: every hour, day or week by itself while the drive is plugged in, with a picker to get files back.

The work is done by restic: it keeps every version, saves each piece of data only once, locks everything with the person's
backup password and can check itself. The drive also opens on a fresh DoodleOS: plug it in, type the password, pick what
comes back. Files from /home/ada land in whatever the new home folder is called."""
import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

import store

DIR = "DoodleOS Backup"
PASS = store.CONF / "backup-password"
EVERY = {"hour": 3600, "day": 86400, "week": 7 * 86400}
KEEP = ["--keep-hourly", "24", "--keep-daily", "7", "--keep-weekly", "8", "--keep-monthly", "12"]
SKIP = ["*.part", "*.crdownload", "**/node_modules", "**/.cache", "**/__pycache__", "**/.venv", "**/.Trash-*"]
EXTRA = [".config/doodle/settings.json", ".local/share/doodle/widget-notes.json", ".local/share/doodle/backup-apps.json"]
_lock, _wake = threading.Lock(), threading.Event()
_job = {"state": "idle"}
_proc = {"p": None, "stop": False}
hooks = {"notify": lambda *a: None, "apps": lambda: [], "busy": lambda: False, "apply": lambda: None}

# ---------------------------------------------------------------- drives
def _lsblk():
    try:
        r = subprocess.run(["lsblk", "-J", "-b", "-o", "NAME,LABEL,UUID,FSTYPE,SIZE,FSAVAIL,MOUNTPOINT,RM,HOTPLUG,TRAN,RO,TYPE,MODEL"], capture_output=True, text=True, timeout=10, check=False)
        return json.loads(r.stdout)["blockdevices"]
    except (OSError, ValueError, KeyError, subprocess.TimeoutExpired):
        return []

def drives(tree=None):
    """Drives that can be taken away: USB sticks and disks, memory cards. Never the disk DoodleOS runs from."""
    if store.DEV and tree is None:
        p = store.DATA / "fake-drive"
        p.mkdir(parents=True, exist_ok=True)
        return [{"id": "FAKE-1234", "name": "Blue stick", "size": 64 * 10**9, "free": 48 * 10**9, "path": str(p), "fs": "exfat"}]
    out = []
    def walk(n, usb, model):
        usb = usb or n.get("tran") == "usb" or bool(n.get("rm")) or bool(n.get("hotplug"))
        model = n.get("model") or model
        for c in n.get("children") or []:
            walk(c, usb, model)
        if usb and n.get("uuid") and n.get("fstype") and not n.get("ro") and n.get("mountpoint") not in ("/", "/boot", "/boot/efi", "/home") and not str(n.get("mountpoint") or "").startswith(("/run/live", "/usr/lib/live", "[SWAP]")) \
           and n["fstype"] in ("vfat", "exfat", "ntfs", "ntfs3", "ext4", "ext3", "ext2", "btrfs", "xfs", "f2fs"):
            out.append({"id": n["uuid"], "name": n.get("label") or (model or "USB drive").strip(), "size": int(n.get("size") or 0), "free": int(n["fsavail"]) if n.get("fsavail") else None,
                        "path": n.get("mountpoint"), "dev": "/dev/" + n["name"], "fs": n["fstype"]})
    for d in tree if tree is not None else _lsblk():
        walk(d, False, "")
    return out

def _drive(i, mount=True):
    d = next((d for d in drives() if d["id"] == i), None)
    if d and not d["path"] and mount and not store.DEV:
        subprocess.run(["udisksctl", "mount", "-b", d["dev"], "--no-user-interaction"], capture_output=True, timeout=30, check=False)
        d = next((d for d in drives() if d["id"] == i), None)
    return d if d and d["path"] else None

def _repo(d):
    return Path(d["path"]) / DIR

def repos():
    """Drives with a backup on them, also one that another computer made."""
    out = []
    for d in drives():
        d = d if d["path"] else _drive(d["id"]) or d
        if d["path"] and (_repo(d) / "config").exists():
            out.append(d)
    return out

# ---------------------------------------------------------------- restic
def _restic(d, *args, password=None, stream=None, timeout=None):
    """Runs restic on the drive's backup. stream(dict) gets its progress. Wrong password and full drive in plain words."""
    pw = password if password is not None else (PASS.read_text() if PASS.exists() else "")
    env = {**os.environ, "RESTIC_REPOSITORY": str(_repo(d)), "RESTIC_PROGRESS_FPS": "2", "LC_ALL": "C.UTF-8"}
    cmd = ["nice", "-n", "15", "restic", "--json", "--cache-dir", str(store.HOME / ".cache/doodle-restic"), *args]
    if pw:
        env["RESTIC_PASSWORD"] = pw                      # not on the command line, where other programs could read it
    else:
        cmd.insert(4, "--insecure-no-password")
    p = subprocess.Popen(cmd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, cwd=str(store.HOME))
    if stream:
        _proc["p"] = p
    err = []
    t = threading.Thread(target=lambda: err.extend(p.stderr.readlines()), daemon=True)
    t.start()
    out, killer = [], threading.Timer(timeout, p.kill) if timeout else None
    if killer:
        killer.start()
    for line in p.stdout:
        if stream:
            try:
                stream(json.loads(line))
                continue
            except ValueError:
                pass
        out.append(line)
    p.wait()
    t.join(2)
    if killer:
        killer.cancel()
    if stream:
        _proc["p"] = None
    e = "".join(err)
    if p.returncode not in (0, 3):                       # 3: some files couldn't be read; the rest is saved
        if _proc["stop"]:
            raise ValueError("Stopped. What was already copied is kept, so the next backup is quicker.")
        if "wrong password" in e or "no key found" in e or p.returncode == 12 or "empty password" in e.lower():
            raise ValueError("That isn't the password of this backup.")
        if "no space left" in e.lower():
            raise ValueError("The drive is full. Free some space on it, or use a bigger one.")
        if not Path(d["path"]).exists() or "input/output error" in e.lower() or "transport endpoint" in e.lower():
            raise ValueError("The drive was unplugged.")
        if "already locked" in e:
            raise ValueError("Another computer is using this backup right now.")
        last = next((l for l in reversed(e.splitlines()) if l.strip()), "")
        try:
            last = json.loads(last).get("message") or last
        except (ValueError, AttributeError):
            pass
        raise ValueError("The backup didn't work: " + re.sub(r"^(Fatal|error): ", "", last)[:200])
    return "".join(out), p.returncode

def _set(**k):
    global _job
    _job = k
    store.broadcast({"type": "backup", "job": k})

def setup(b):
    """Uses a drive for backups. Makes the backup on it, or goes on with the one that's there."""
    d = _drive(str(b.get("drive", "")))
    if not d:
        raise ValueError("Plug the drive in first.")
    pw = str(b.get("password") or "")
    if pw and len(pw) < 8:
        raise ValueError("Use at least 8 characters, or leave it empty for a backup without a password.")
    if (_repo(d) / "config").exists():
        _restic(d, "cat", "config", password=pw, timeout=120)          # says so when the password is wrong
    else:
        _repo(d).mkdir(parents=True, exist_ok=True)
        try:
            _restic(d, "init", password=pw, timeout=180)
        except ValueError:
            shutil.rmtree(_repo(d), ignore_errors=True)
            raise
        (Path(d["path"]) / "How to open this backup.txt").write_text(
            "This drive has a DoodleOS backup in the folder “DoodleOS Backup”. Please don't change anything in it.\n\nTo get files back: plug the drive into a computer with DoodleOS and open Settings > Backup.\n"
            "On any other system: install restic (https://restic.net), then run:\n  restic -r \"DoodleOS Backup\" restore latest --target restored\n")
    PASS.parent.mkdir(parents=True, exist_ok=True)
    tmp = PASS.with_suffix(".tmp")
    with os.fdopen(os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), "w") as f:
        f.write(pw)
    os.replace(tmp, PASS)
    store.update("backup", {"drive": d["id"], "name": d["name"], "last": 0})
    _wake.set()
    return state()

def _folders():
    out = []
    for f in store.get("backup")["folders"]:
        p = (store.HOME / f).resolve()
        if p.exists() and p.is_relative_to(store.HOME.resolve()):
            out.append(str(p.relative_to(store.HOME.resolve())))
    return out

def run(by_itself=False):
    """One backup. Returns True when it worked."""
    c = store.get("backup")
    if not c["drive"] or not _lock.acquire(blocking=False):
        return False
    _proc["stop"] = False
    try:
        d = _drive(c["drive"])
        if not d:
            raise ValueError(f"Plug in “{c.get('name') or 'the backup drive'}”.")
        _set(state="running", pct=0, what="Looking for what's new")
        store.DATA.mkdir(parents=True, exist_ok=True)
        (store.DATA / "backup-apps.json").write_text(json.dumps(hooks["apps"]()))
        items = [str(store.HOME / p) for p in _folders() + [e for e in EXTRA if (store.HOME / e).exists()]]
        for e in (store.CONF / "settings.json", store.DATA / "widget-notes.json", store.DATA / "backup-apps.json"):
            if e.exists() and str(e) not in items:
                items.append(str(e))
        def said(m):
            if m.get("message_type") == "status":
                _set(state="running", pct=round(100 * m.get("percent_done", 0)), what=f"{m.get('files_done', 0):,} of {m.get('total_files', 0):,} files", left=m.get("seconds_remaining"))
            elif m.get("message_type") == "summary":
                done.update(m)
        done = {}
        _restic(d, "unlock", timeout=120)                             # a lock left behind when the drive was pulled out
        _out, rc = _restic(d, "backup", "--tag", "doodle", *[x for s in SKIP for x in ("--exclude", s)], *items, stream=said)
        n = store.get("backup").get("runs", 0) + 1
        if n % 14 == 1 and n > 1:
            _set(state="running", pct=100, what="Tidying up old versions")
            _restic(d, "forget", "--tag", "doodle", "--group-by", "host", *KEEP, "--prune", stream=lambda m: None)
        store.update("backup", {"last": int(time.time()), "runs": n, "new_files": done.get("files_new", 0) + done.get("files_changed", 0), "skipped": rc == 3, "error": ""})
        _set(state="done", at=int(time.time()))
        return True
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        if not (by_itself and "Plug in" in str(e)):
            store.update("backup", {"error": str(e)})
        _set(state="error", error=str(e))
        return False
    finally:
        _lock.release()

def due(now=None):
    c = store.get("backup")
    return bool(c["drive"]) and (now or time.time()) - c["last"] >= EVERY.get(c["every"], 86400)

def watcher():
    """Looks once a minute whether it's time and the drive is there. Big work waits for low-power mode to end."""
    told, failed = 0, 0
    while True:
        _wake.wait(60 if not store.DEV else 5)
        _wake.clear()
        c = store.get("backup")
        if not due() or hooks["busy"]() or time.time() < failed:
            continue
        if _drive(c["drive"], mount=True):
            if not run(by_itself=True):
                failed = time.time() + 1800                         # not again every minute
        elif c["last"] and time.time() - c["last"] > 10 * 86400 and time.time() - told > 3 * 86400:
            told = time.time()
            hooks["notify"]("Time for a backup", f"The last one was {int((time.time() - c['last']) / 86400)} days ago. Plug in “{c.get('name') or 'your backup drive'}”.")

# ---------------------------------------------------------------- getting things back
def _open(q):
    """The drive and password for looking into a backup: this computer's own, or another drive with the password typed in."""
    d = _drive(str(q.get("drive") or store.get("backup")["drive"] or ""))
    if not d or not (_repo(d) / "config").exists():
        raise ValueError("Plug in the drive with the backup.")
    return d, (q["password"] if q.get("password") is not None else None)

def snapshots(q):
    d, pw = _open(q)
    out, _ = _restic(d, "snapshots", "--tag", "doodle", password=pw, timeout=180)
    l = json.loads(out or "[]") or []
    return {"snapshots": [{"id": s["short_id"], "at": int(time.mktime(time.strptime(s["time"][:19], "%Y-%m-%dT%H:%M:%S"))), "host": s.get("hostname", ""), "home": _home(s), "size": (s.get("summary") or {}).get("total_bytes_processed")} for s in reversed(l)]}

def _home(s):
    """The home folder a backup was made from: what its paths have in common."""
    p = [x for x in s.get("paths") or [] if x.startswith("/")]
    for x in p:
        m = re.match(r"^(/home/[^/]+)", x)
        if m:
            return m.group(1)
    return os.path.commonpath([os.path.dirname(x) for x in p]) if p else str(store.HOME)

def _snap(v):
    if not re.fullmatch(r"[0-9a-f]{8,64}", str(v or "")):
        raise ValueError("Pick a backup first.")
    return v

def _path(v):
    p = "/" + str(v or "").strip("/")
    if ".." in p.split("/") or "\0" in p:
        raise ValueError("No such folder.")
    return p

def ls(q):
    """What's in a folder of one backup."""
    d, pw = _open(q)
    path, home = _path(q.get("path")), _path(q.get("home"))
    if not path.startswith(home):
        path = home
    out, _ = _restic(d, "ls", _snap(q.get("snap")), path, password=pw, timeout=180)
    items = []
    for line in out.splitlines():
        try:
            n = json.loads(line)
        except ValueError:
            continue
        if n.get("struct_type") == "node" or n.get("message_type") == "node":
            if os.path.dirname(n["path"]) == path and not n["name"].startswith("."):
                items.append({"name": n["name"], "path": n["path"], "dir": n["type"] == "dir", "size": n.get("size"), "at": n.get("mtime", "")[:16]})
    return {"path": path, "items": sorted(items, key=lambda i: (not i["dir"], i["name"].lower()))}

def restore(b):
    """Brings files back: where they were, or into a folder of their own. everything=True is for a fresh install."""
    d, pw = _open(b)
    snap, home, where = _snap(b.get("snap")), _path(b.get("home")), b.get("where", "folder")
    paths = [_path(p) for p in b.get("paths") or []]
    everything = bool(b.get("everything"))
    if not paths and not everything:
        raise ValueError("Pick what you want back.")
    if any(not p.startswith(home + "/") for p in paths):
        raise ValueError("Those files aren't in this backup.")
    if not _lock.acquire(blocking=False):
        raise ValueError("A backup is running. Wait until it's done.")
    target = store.HOME if where == "back" or everything else store.HOME / f"Restored {time.strftime('%Y-%m-%d %H.%M')}"
    def work():
        _proc["stop"] = False
        try:
            target.mkdir(parents=True, exist_ok=True)
            _set(state="restoring", pct=0, what="Bringing your files back")
            args = [x for p in paths for x in ("--include", p[len(home):].replace("[", "\\[").replace("*", "\\*").replace("?", "\\?"))]
            if everything and not b.get("settings", True):
                args += ["--exclude", "/.config/doodle", "--exclude", "/.local/share/doodle"]
            def said(m):
                if m.get("message_type") == "status":
                    _set(state="restoring", pct=round(100 * m.get("percent_done", 0)), what=f"{m.get('files_restored', 0):,} of {m.get('total_files', 0):,} files")
            # a file that's newer here than in the backup stays when everything comes back
            _restic(d, "restore", f"{snap}:{home}", "--target", str(target), "--overwrite", "if-newer" if everything else "always", *args, password=pw, stream=said)
            apps = []
            if everything and b.get("settings", True):
                # this computer's own settings file is newer than the backup's, but here the old one is wanted
                _restic(d, "restore", f"{snap}:{home}", "--target", str(target), "--overwrite", "always", *[x for e in EXTRA for x in ("--include", "/" + e)], password=pw, stream=lambda m: None)
                store.reload()
                store.update("setup_done", True)
                if pw is not None:                                   # and backups go on to the same drive
                    with os.fdopen(os.open(PASS, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600), "w") as f:
                        f.write(pw)
                    store.update("backup", {"drive": d["id"], "name": d["name"]})
                hooks["apply"]()
                try:
                    here = {a["id"] for a in hooks["apps"]()}
                    apps = [a for a in json.loads((store.DATA / "backup-apps.json").read_text()) if a["id"] not in here]
                except (OSError, ValueError, KeyError):
                    pass
            _set(state="restored", path=str(target), apps=apps)
        except (ValueError, OSError, subprocess.SubprocessError) as e:
            _set(state="error", error=str(e))
        finally:
            _lock.release()
    threading.Thread(target=work, daemon=True).start()
    return {"ok": True}

# ---------------------------------------------------------------- Settings
def state(_q=None):
    c = store.get("backup")
    ds = drives()
    return {**c, "drives": ds, "there": any(d["id"] == c["drive"] for d in ds), "found": [d for d in repos()] if not c["drive"] else [], "job": _job, "engine": store.DEV or bool(shutil.which("restic")), "has_password": PASS.exists() and bool(PASS.read_text()),
            "next": None if not c["drive"] else max(int(c["last"] + EVERY.get(c["every"], 86400)), int(time.time()))}

def act(a, b):
    if a == "setup":
        return setup(b)
    if a == "now":
        threading.Thread(target=run, daemon=True).start()
        time.sleep(0.2)
    elif a == "stop":
        _proc["stop"] = True
        if _proc["p"]:
            _proc["p"].terminate()
    elif a == "every" and b.get("every") in EVERY:
        store.update("backup", {"every": b["every"]})
    elif a == "folder":
        l = [f for f in store.get("backup")["folders"] if f != b.get("name")]
        n = str(b.get("name", "")).strip().strip("/")
        if b.get("on"):
            p = (store.HOME / n).resolve()
            if not n or not p.is_dir() or not p.is_relative_to(store.HOME.resolve()) or p == store.HOME.resolve():
                raise ValueError("There is no folder by that name in your home folder.")
            l.append(n)
        store.update("backup", {"folders": l})
    elif a == "off":                                                 # the backup on the drive stays as it is
        store.update("backup", {"drive": None, "last": 0, "error": ""})
        PASS.unlink(missing_ok=True)
        _set(state="idle")
    return state()

SECTION = {"backup": (state, act)}
POST = {"backup/snapshots": snapshots, "backup/ls": ls, "backup/restore": restore}      # POST, because a password may be in it
