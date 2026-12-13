"""Gaming: Steam with Proton, which of your games work, the performance overlay, and what happens while a game runs.

Whether a game's anti-cheat lets Linux players in is decided by the game's makers. DoodleOS only says how it is, with data
from AreWeAntiCheatYet (MIT licence), and never tries to get around it. For the others there's "Restart into Windows"."""
import json
import os
import platform
import re
import subprocess
import threading
import time
import urllib.request
from pathlib import Path

import apps
import appstore
import focus
import store
import system

STEAM = "com.valvesoftware.Steam"
HUD = "org.freedesktop.Platform.VulkanLayer.MangoHud"
DATA_URL = "https://raw.githubusercontent.com/AreWeAntiCheatYet/AreWeAntiCheatYet/master/games.json"
SHIPPED = Path("/usr/share/doodle/anticheat.json") if not store.DEV else Path(__file__).resolve().parents[2] / "session/root/usr/share/doodle/anticheat.json"
TOOLS = re.compile(r"^(proton|steam linux runtime|steamworks common|steamvr|steam controller)", re.I)
# What each answer means for the person in front of the screen.
STATUS = {"Supported": ("yes", "Works. Its makers support Linux players."), "Running": ("yes", "Works, says the community. Its makers don’t promise it."),
          "Planned": ("no", "Doesn’t work yet. Its makers said they plan it."), "Broken": ("no", "Its anti-cheat doesn’t work on Linux, so online play is blocked."),
          "Denied": ("no", "Its makers block Linux. Play it on Windows.")}
hooks = {"notify": lambda *a, **k: None}
_list = {"at": 0, "games": None, "by_id": {}}
_now = {"game": None, "profile": None, "focus": False}
_job = {"state": "idle"}

def _steam_dir():
    return store.HOME / ".var/app" / STEAM / ".local/share/Steam"

# ---------------------------------------------------------------- does its anti-cheat let Linux in?
def trim(raw):
    """Only what's shown: name, answer, anti-cheat, Steam number."""
    out = []
    for g in raw:
        s = (g.get("storeIds") or {}).get("steam")
        if g.get("status") in STATUS and g.get("name"):
            out.append([str(g["name"])[:120], g["status"], [str(a)[:40] for a in g.get("anticheats") or []][:4], str(s) if str(s or "").isdigit() else None])
    return out

def _cache():
    return store.DATA / "anticheat.json"

def games_list():
    if _list["games"] is None:
        for f in (_cache(), SHIPPED):
            try:
                d = json.loads(f.read_text())
                if len(d["games"]) > 100:
                    _list.update(at=d["at"], games=d["games"], by_id={g[3]: g for g in d["games"] if g[3]})
                    break
            except (OSError, ValueError, KeyError, TypeError):
                continue
        else:
            _list.update(games=[], by_id={})
    return _list["games"]

def refresh():
    """New answers once a week; the ones that came with DoodleOS until then."""
    games_list()
    if time.time() - _list["at"] < 7 * 86400:
        return
    req = urllib.request.Request(DATA_URL, headers={"User-Agent": "DoodleOS"})
    with urllib.request.urlopen(req, timeout=30) as r:
        g = trim(json.loads(r.read(20_000_000)))
    if len(g) > 100:
        _cache().parent.mkdir(parents=True, exist_ok=True)
        tmp = _cache().with_suffix(".tmp")
        tmp.write_text(json.dumps({"at": int(time.time()), "games": g}))
        os.replace(tmp, _cache())
        _list["games"] = None

def _badge(g):
    if not g:
        return {"works": "unknown", "why": "No anti-cheat is known for it. Most games like this work.", "anticheat": []}
    return {"works": STATUS[g[1]][0], "why": STATUS[g[1]][1], "anticheat": g[2]}

def _plain(s):
    return re.sub(r"[^a-z0-9]+", " ", s.lower().replace("’", "'").replace("'", "")).strip()

def check(q):
    """"Will it run?" for any game, by name."""
    w = _plain(str(q.get("q", "")))
    if len(w) < 2:
        return {"games": []}
    hits = []
    for g in games_list():
        n = _plain(g[0])
        if w == n or n.startswith(w) or (len(w) > 3 and f" {w}" in f" {n}"):
            hits.append((n != w, not n.startswith(w), len(n), g))
    hits.sort(key=lambda h: h[:3])
    return {"games": [{"name": g[0], "steam": g[3], **_badge(g)} for *_s, g in hits[:8]]}

def blocked(q):
    """For Spotlight: a game with exactly this name that doesn't let Linux in."""
    w = _plain(q)
    g = next((g for g in games_list() if len(w) > 3 and _plain(g[0]) == w and STATUS[g[1]][0] == "no"), None)
    return {"name": g[0], "why": STATUS[g[1]][1]} if g else None

# ---------------------------------------------------------------- Steam's own files
def vdf(text):
    """Valve's text format: "key" "value" and "key" { … }."""
    tok = re.findall(r'"((?:\\.|[^"\\])*)"|([{}])', re.sub(r'^\s*//.*$', "", text, flags=re.M))
    root, stack, key = {}, [], None
    cur = root
    for s, b in tok:
        if b == "{":
            if key is None:
                raise ValueError("bad vdf")
            stack.append(cur)
            cur[key] = cur = {} if not isinstance(cur.get(key), dict) else cur[key]
            key = None
        elif b == "}":
            if not stack:
                raise ValueError("bad vdf")
            cur = stack.pop()
        elif key is None:
            key = s
        else:
            cur[key], key = s, None
    if stack:
        raise ValueError("bad vdf")
    return root

def vdf_text(d, deep=0):
    t = "\t" * deep
    return "".join(f'{t}"{k}"\n{t}{{\n{vdf_text(v, deep + 1)}{t}}}\n' if isinstance(v, dict) else f'{t}"{k}"\t\t"{v}"\n' for k, v in d.items())

def _ci(d, *path):
    """Steam isn't consistent about capitals in its own keys."""
    for p in path:
        d = next((v for k, v in (d or {}).items() if k.lower() == p.lower()), None) if isinstance(d, dict) else None
    return d

def library():
    dirs, out, seen = [_steam_dir()], [], set()
    try:
        for v in (_ci(vdf((_steam_dir() / "steamapps/libraryfolders.vdf").read_text(errors="replace")), "libraryfolders") or {}).values():
            if isinstance(v, dict) and v.get("path"):
                dirs.append(Path(v["path"]))
    except (OSError, ValueError):
        pass
    for d in dirs:
        for f in (d / "steamapps").glob("appmanifest_*.acf"):
            try:
                a = _ci(vdf(f.read_text(errors="replace")), "AppState") or {}
            except (OSError, ValueError):
                continue
            i, n = _ci(a, "appid"), _ci(a, "name")
            if not str(i).isdigit() or not n or TOOLS.match(n) or i in seen:
                continue
            seen.add(i)
            games_list()
            size, flags = _ci(a, "SizeOnDisk"), _ci(a, "StateFlags")
            out.append({"id": i, "name": n, "size": int(size) if str(size).isdigit() else 0, "ready": not str(flags).isdigit() or bool(int(flags) & 4),
                        "played": int(_ci(a, "LastPlayed") or 0) if str(_ci(a, "LastPlayed")).isdigit() else 0, **_badge(_list["by_id"].get(i))})
    return sorted(out, key=lambda g: (-g["played"], g["name"].lower()))

def _steam_running():
    return not store.DEV and bool(system.quiet("flatpak", "ps", "--columns=application").count(STEAM))

def proton_everywhere():
    """Steam's switch "Run other titles with…": Proton for every Windows game, not only the ones Valve tested."""
    f = _steam_dir() / "config/config.vdf"
    if not f.is_file() or _steam_running():
        return False
    text = f.read_text(errors="replace")
    d = vdf(text)
    steam = _ci(d, "InstallConfigStore", "Software", "Valve", "Steam")
    if steam is None:
        return False
    m = next((v for k, v in steam.items() if k.lower() == "compattoolmapping" and isinstance(v, dict)), None)
    if m is None:
        m = steam["CompatToolMapping"] = {}
    if "0" in m:
        return True                                               # on already, or somebody picked another Proton
    m["0"] = {"name": "proton_experimental", "config": "", "priority": "75"}
    f.with_name("config.vdf.before-doodle").write_text(text)
    tmp = f.with_name("config.vdf.doodle-new")
    tmp.write_text(vdf_text(d))
    os.replace(tmp, f)
    return True

# ---------------------------------------------------------------- one click
def _say(**k):
    global _job
    _job = k
    store.broadcast({"type": "gaming", "job": k})

def _flatpak(*a, timeout=3600):
    r = subprocess.run(["flatpak", *a], capture_output=True, text=True, timeout=timeout, check=False)
    if r.returncode:
        raise ValueError((r.stderr or r.stdout).strip().splitlines()[-1][:200] if (r.stderr or r.stdout).strip() else "flatpak failed")
    return r.stdout

def installed():
    return any(a["id"] == STEAM for a in appstore.installed()) or (store.DEV and _steam_dir().exists())

def setup(_b=None):
    if platform.machine() not in ("x86_64", "AMD64") and not store.DEV:
        raise ValueError("Steam only exists for computers with an Intel or AMD processor. This one has an ARM processor.")
    if _job["state"] == "running":
        return state()
    def work():
        try:
            if not installed():
                appstore._jobs.pop(STEAM, None)
                appstore.install(STEAM)
                while True:
                    time.sleep(0.5)
                    j = appstore._jobs.get(STEAM) or {}
                    _say(state="running", what="Getting Steam", pct=j.get("pct", 0))
                    if j.get("state") == "error":
                        raise ValueError(j.get("error") or "Steam couldn't be installed.")
                    if j.get("state") == "done":
                        break
            _say(state="running", what="Getting the performance overlay", pct=100)
            if not store.DEV:
                hud_install()
                overlay(store.get("gaming")["overlay"])
            proton_everywhere()
            _say(state="done")
            if not store.DEV:
                time.sleep(3)                                     # the menu notices new apps by itself
                subprocess.Popen(["flatpak", "run", STEAM], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception as e:
            _say(state="error", error=str(e)[:300])
    _say(state="running", what="Getting Steam", pct=0)
    threading.Thread(target=work, daemon=True).start()
    return state()

def hud_install():
    """The overlay has to fit the version of Steam's base system."""
    m = re.search(r"runtime=\S+?/([\w.]+)$", _flatpak("info", "--show-metadata", STEAM), re.M)
    if m:
        try:
            _flatpak("install", "--user", "-y", "--noninteractive", "flathub", f"runtime/{HUD}/{platform.machine()}/{m.group(1)}")
        except ValueError as e:
            print(f"gaming: {e}", flush=True)                     # games run without it

def hud_there():
    return store.DEV or HUD in system.quiet("flatpak", "list", "--runtime", "--columns=application")

def overlay(on):
    """Frames per second, processor, graphics and heat in the corner of every game Steam starts. Counts from the next start of Steam."""
    if store.DEV or not installed():
        return
    if on and not hud_there():
        hud_install()
    look = "fps,frametime=0,cpu_stats,cpu_temp,gpu_stats,gpu_temp,ram,position=top-left,background_alpha=0.35,round_corners=10,font_size=20,toggle_hud=Shift_R+F12"
    _flatpak("override", "--user", f"--env=MANGOHUD={1 if on else 0}", f"--env=MANGOHUD_CONFIG={look}", STEAM)

# ---------------------------------------------------------------- while a game runs
def playing():
    """The game that's open now: Steam names its windows steam_app_NUMBER. Other games say so in their menu entry."""
    for w in apps.windows():
        m = re.fullmatch(r"steam_app_(\d+)", str(w.get("app_id") or ""))
        if m:
            return {"id": m.group(1), "name": w.get("title") or "A game"}
        a = apps.get(w["app"]) if w.get("app") else None
        if a and "Game" in (a.get("categories") or []) and a["id"] != STEAM + ".desktop":
            return {"id": a["id"], "name": a["name"]}
    return None

def busy():
    """True while big background jobs should wait."""
    return bool(_now["game"])

def _begin(g):
    cfg = store.get("gaming")
    _now["game"] = g
    if cfg["performance"] and not store.get("low_power")["on"]:
        if not store.DEV:
            _now["profile"] = system.quiet("powerprofilesctl", "get").strip() or None
            system.quiet("powerprofilesctl", "set", "performance")
    if cfg["auto_focus"] and not store.get("focus")["active"] and focus.mode("gaming"):
        focus.switch("gaming", auto="game")
        _now["focus"] = True
    store.broadcast({"type": "gaming", "game": g})

def _end():
    p = _now["profile"]
    if p and p != "performance" and not store.get("low_power")["on"]:
        system.quiet("powerprofilesctl", "set", p)
    f = store.get("focus")
    if _now["focus"] and f["active"] == "gaming" and f["auto"] == "game":
        focus.switch(None)
    _now.update(game=None, profile=None, focus=False)
    store.broadcast({"type": "gaming", "game": None})

def watcher():
    time.sleep(15)
    f = store.get("focus")
    if f["active"] == "gaming" and f["auto"] == "game":           # the computer went off in the middle of a game
        focus.switch(None)
    tick, gone = 0, 0
    while True:
        try:
            g = playing()
            if g and not _now["game"]:
                _begin(g)
            gone = gone + 1 if _now["game"] and not g else 0      # a game that swaps its window isn't over yet
            if gone >= 3:
                _end()
            if tick % 4320 == 0:                                  # at login, then every six hours
                refresh()
        except Exception as e:
            print(f"gaming: {type(e).__name__}: {e}", flush=True)
        tick += 1
        time.sleep(5)

# ---------------------------------------------------------------- Restart into Windows
def windows_entry(text=None):
    """The start menu entry of a Windows on this computer, if there is one."""
    if text is None:
        text = "Boot0003* Windows Boot Manager\tHD(1,GPT)" if store.DEV else system.quiet("efibootmgr")
    m = re.search(r"^Boot([0-9A-Fa-f]{4})\*? +Windows Boot Manager\b", text, re.M)
    return m.group(1) if m else None

def into_windows(_b=None):
    if not windows_entry():
        raise ValueError("There's no Windows on this computer.")
    if not store.DEV:
        system.admin("boot-windows")
        system.power_action("restart")
    return {**state(), "said": "Restarting into Windows. The time after that, DoodleOS starts again."}

# ---------------------------------------------------------------- Settings
def play(b):
    i = str(b.get("id", ""))
    if not i.isdigit():
        raise ValueError("No such game.")
    if not store.DEV:
        subprocess.Popen(["flatpak", "run", STEAM, f"steam://rungameid/{i}"], start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return state()

def state(_q=None):
    have = installed()
    return {**store.get("gaming"), "steam": have, "can": store.DEV or platform.machine() in ("x86_64", "AMD64"), "job": _job, "games": library() if have else [], "playing": _now["game"],
            "windows": bool(windows_entry()), "data_at": _list["at"] or (games_list() and _list["at"])}

def act(a, b):
    if a == "set":
        new = {k: bool(b[k]) for k in ("overlay", "auto_focus", "performance") if k in b}
        if "overlay" in new:
            overlay(new["overlay"])
        store.update("gaming", new)
        return state()
    fn = {"setup": setup, "play": play, "windows": into_windows}.get(a)
    if not fn:
        raise ValueError("Unknown")
    return fn(b)

GET = {"gaming/check": check}
SECTION = {"gaming": (state, act)}
