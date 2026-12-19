"""Away-From-Home Phone Connect Relay: reach this computer from your phone over 5G/LTE with zero cloud storage.

Pairs via a 20-character code (`scrypt` salt `doodle-phone-relay` -> 32-hex channel + 32-byte key).
Everything passes through `wss://<cloud>/v1/phone/<channel>` encrypted with ECDH P-256 + AES-256-GCM.
"""
import mimetypes
import os
import platform
import re
import subprocess
import threading
import time
from pathlib import Path

import clip
import cloud
import help as rhelp
import store
import tunnel

CHUNK = 64 * 1024
MAX_STREAM_FILE = 250 * 1024 * 1024  # 250 MiB quick-grab ceiling over mobile relay
_lock = threading.RLock()
_wake = threading.Event()
_tun: tunnel.TunnelSession | None = None
_peer_connected = False
_last_err = ""
_dev_clip = ""  # fallback clipboard text when DOODLE_DEV=1
hooks = {"ai": lambda text, say: ""}


def _cfg() -> dict:
    return store.get("phone_relay") or {"on": False, "code": "", "clipboard": True, "ai": True, "files": False}


def _ensure_code() -> str:
    c = _cfg()
    if c.get("code") and len(tunnel.clean_code(c["code"])) == 20:
        return c["code"]
    fresh = tunnel.new_code20()
    store.update("phone_relay", {"code": fresh})
    return fresh


def _changed():
    store.broadcast({"type": "phone_relay", "phone_relay": state()})
    store.broadcast({"type": "phone"})


def _allowed_roots() -> list[tuple[str, Path]]:
    out = []
    for label in ("Desktop", "Downloads"):
        p = store.HOME / label
        if p.is_dir() and not p.is_symlink():
            out.append((label, p.resolve()))
    return out


def _list_safe_files() -> list[dict]:
    found = []
    for label, root in _allowed_roots():
        try:
            for entry in os.scandir(root):
                if entry.name.startswith(".") or entry.is_symlink():
                    continue
                if entry.is_file(follow_symlinks=False):
                    st = entry.stat(follow_symlinks=False)
                    if 0 < st.st_size <= MAX_STREAM_FILE:
                        found.append({"name": f"{label}/{entry.name}", "size": st.st_size, "_mtime": st.st_mtime})
        except OSError:
            pass
    found.sort(key=lambda x: -x["_mtime"])
    return [{"name": x["name"], "size": x["size"]} for x in found[:40]]


def _resolve_safe_file(req_name: str) -> Path | None:
    s = str(req_name or "").strip().replace("\\", "/")
    if not s or "\x00" in s or ".." in s.split("/"):
        return None
    parts = [p for p in s.split("/") if p]
    if not parts or len(parts) > 2 or any(p.startswith(".") for p in parts):
        return None
    roots = dict(_allowed_roots())
    if len(parts) == 2:
        root = roots.get(parts[0])
        if not root:
            return None
        cand = root / parts[1]
    else:
        cand = next(((r / parts[0]) for _, r in roots.items() if (r / parts[0]).is_file()), None)
        if not cand:
            return None
        root = cand.parent
    try:
        if cand.is_symlink() or not cand.is_file():
            return None
        resolved = cand.resolve()
        if resolved.parent != root:
            return None
        return resolved
    except OSError:
        return None


def _set_clipboard_text(text: str):
    global _dev_clip
    t = str(text or "")[:200_000]
    if not t:
        return
    if store.DEV:
        _dev_clip = t
        return
    try:
        subprocess.Popen(["wl-copy"], stdin=subprocess.PIPE).communicate(t.encode(), timeout=5)
    except (OSError, subprocess.TimeoutExpired):
        pass


def _get_clipboard_text() -> str:
    if store.DEV and _dev_clip:
        return _dev_clip
    for it in clip.items():
        if it.get("kind") == "text" and it.get("text"):
            return it["text"]
    return ""


def _on_ready(tun: tunnel.TunnelSession):
    global _peer_connected
    _peer_connected = True
    _changed()
    tun.send_json({"type": "hello", "name": platform.node() or "DoodleOS"})


def _on_peer_left(_tun):
    global _peer_connected
    _peer_connected = False
    _changed()


def _on_json(tun: tunnel.TunnelSession, msg: dict):
    cfg = _cfg()
    t = msg.get("type")
    if t == "hello":
        tun.send_json({"type": "hello", "name": platform.node() or "DoodleOS"})
        return

    if t == "set_clipboard":
        if cfg.get("clipboard") and not rhelp.locked():
            _set_clipboard_text(msg.get("text") or "")
        return

    if t == "get_clipboard":
        if not cfg.get("clipboard") or rhelp.locked():
            tun.send_json({"type": "clipboard", "text": ""})
        else:
            tun.send_json({"type": "clipboard", "text": _get_clipboard_text()})
        return

    if t == "list_files":
        if not cfg.get("files") or rhelp.locked():
            tun.send_json({"type": "files", "items": []})
        else:
            tun.send_json({"type": "files", "items": _list_safe_files()})
        return

    if t == "get_file":
        if not cfg.get("files") or rhelp.locked():
            return
        target = _resolve_safe_file(msg.get("name") or "")
        if not target:
            return
        threading.Thread(target=_stream_file, args=(tun, target), daemon=True).start()
        return

    if t == "ask_ai":
        if not cfg.get("ai"):
            tun.send_json({"type": "ai_reply", "text": "AI access from the phone relay is switched off in Settings › Phone."})
            return
        prompt = str(msg.get("prompt") or "").strip()[:4000]
        if not prompt:
            return
        threading.Thread(target=_answer_ai, args=(tun, prompt), daemon=True).start()


def _stream_file(tun: tunnel.TunnelSession, target: Path):
    try:
        sz = target.stat().st_size
        if sz > MAX_STREAM_FILE:
            return
        mime = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        tun.send_json({"type": "file_start", "name": target.name, "mime": mime, "size": sz})
        with open(target, "rb") as fp:
            while not tun.over.is_set():
                buf = fp.read(CHUNK)
                if not buf:
                    break
                tun.send_bytes(buf)
        tun.send_json({"type": "file_end"})
    except OSError:
        pass


def _answer_ai(tun: tunnel.TunnelSession, prompt: str):
    try:
        ans = hooks["ai"](prompt, lambda _tok: None)
    except Exception as e:
        ans = str(e) or "The AI on the computer couldn't answer."
    tun.send_json({"type": "ai_reply", "text": ans})


def _disconnect():
    global _tun, _peer_connected
    with _lock:
        t, _tun = _tun, None
        _peer_connected = False
    if t:
        t.close()


def connect_once() -> tunnel.TunnelSession:
    """Connects one relay listener immediately (used by watcher and tests)."""
    global _tun, _peer_connected, _last_err
    base = cloud.server()
    cfg = _cfg()
    if not base or not cfg.get("on"):
        raise ValueError("Phone relay is switched off.")
    code = _ensure_code()
    channel, psk = tunnel.derive_pairing_keys(code, "doodle-phone-relay")
    ws_base = re.sub(r"^http", "ws", base)
    _disconnect()

    def closed(sess, why):
        global _tun, _peer_connected, _last_err
        with _lock:
            if _tun is sess:
                _tun = None
                _peer_connected = False
                if why:
                    _last_err = why
        _wake.set()
        _changed()

    sess = tunnel.TunnelSession(
        ws_url=f"{ws_base}/v1/phone/{channel}",
        role="computer",
        peer_role="phone",
        first_role="computer",
        psk=psk,
        domain="doodle-phone-relay",
        persist_when_peer_leaves=True,
        on_ready=_on_ready,
        on_json=_on_json,
        on_peer_left=_on_peer_left,
        on_close=closed,
    ).connect_async()
    with _lock:
        _tun = sess
        _last_err = ""
    _changed()
    return sess


def watcher():
    backoff = 5
    while True:
        _wake.clear()
        cfg = _cfg()
        base = cloud.server()
        if not cfg.get("on") or not base:
            _disconnect()
            _wake.wait(30)
            backoff = 5
            continue
        if _tun and not _tun.over.is_set():
            _wake.wait(25)
            continue
        try:
            connect_once()
            backoff = 5
            _wake.wait(25)
        except Exception as e:
            global _last_err
            _last_err = str(e)
            _changed()
            _wake.wait(backoff)
            backoff = min(60, backoff * 2)


def state(_q=None) -> dict:
    cfg = _cfg()
    base = cloud.server()
    code = _ensure_code() if cfg.get("on") else cfg.get("code", "")
    page = f"{base}/phone-relay/" if base else None
    return {
        "cloud": bool(base),
        "on": bool(cfg.get("on")),
        "connected": bool(_tun and not _tun.over.is_set() and _peer_connected),
        "listening": bool(_tun and not _tun.over.is_set()),
        "code": code,
        "page": page,
        "qr": tunnel.qr_svg_data_url(page) if (cfg.get("on") and page) else None,
        "clipboard": bool(cfg.get("clipboard", True)),
        "ai": bool(cfg.get("ai", True)),
        "files": bool(cfg.get("files", False)),
        "error": _last_err,
    }


def act(a: str, b: dict) -> dict:
    global _last_err
    if a == "toggle":
        on = bool(b.get("on"))
        if on:
            _ensure_code()
        store.update("phone_relay", {"on": on})
        _last_err = ""
        if not on:
            _disconnect()
        _wake.set()
        _changed()
        return state()
    if a == "rotate":
        store.update("phone_relay", {"code": tunnel.new_code20()})
        _last_err = ""
        _disconnect()
        _wake.set()
        _changed()
        return state()
    if a == "set":
        k = str(b.get("key") or "")
        if k not in ("clipboard", "ai", "files"):
            raise ValueError("Unknown setting")
        store.update("phone_relay", {k: bool(b.get("on"))})
        _changed()
        return state()
    raise ValueError("Unknown action")


SECTION = {"phone_relay": (state, act)}
