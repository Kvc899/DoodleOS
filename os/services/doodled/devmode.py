"""Developer mode: one switch that installs Git, Python's tools and Node next to the Doodle SDK (which is always there).
Switching it off removes only what the switch installed, never what somebody had put there before."""
import shutil
import subprocess

import store
import system

TOOLS = [("git", "Git", "Keeps every version of your code", ("git", "--version")),
         ("python", "Python", "With pip and venv, for packages", ("python3", "--version")),
         ("node", "Node", "With npm", ("node", "--version")),
         ("make", "Compilers", "gcc, g++ and make", ("gcc", "-dumpfullversion")),
         ("sdk", "Doodle SDK", "Makes apps for DoodleOS", ("doodle-sdk", "--version"))]

def _version(cmd):
    if not shutil.which(cmd[0]):
        return None
    try:
        t = subprocess.run(cmd, capture_output=True, text=True, timeout=10, check=False).stdout.strip().splitlines()
        return t[0].split()[-1].lstrip("v") if t and t[0] else ""
    except (OSError, subprocess.TimeoutExpired):
        return ""

def _have_pip():
    return subprocess.run(["python3", "-c", "import pip, ensurepip"], capture_output=True, check=False).returncode == 0

def state():
    if store.DEV:
        on = store.get("developer")["on"]
        return {"on": on, "job": system._jobs.get("devmode"), "tools": [{"id": i, "name": n, "text": t, "version": "1.0.3" if i == "sdk" else "2.47" if on else None} for i, n, t, _ in TOOLS]}
    tools = []
    for i, n, t, cmd in TOOLS:
        v = _version(cmd)
        tools.append({"id": i, "name": n, "text": t, "version": None if i == "python" and not _have_pip() else v})
    return {"on": all(t["version"] is not None for t in tools), "job": system._jobs.get("devmode"), "tools": tools}

def act(b):
    on = bool(b.get("on"))
    def work():
        if not store.DEV:
            system.admin("dev-tools", "on" if on else "off", timeout=3600)
        store.update("developer", {"on": on})
        return state()["on"]
    system.job("devmode", work)
    return state()

SECTION = {"developer": (state, lambda _a, b: act(b))}
