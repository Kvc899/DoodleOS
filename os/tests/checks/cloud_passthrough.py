"""End-to-end checks for DoodleOS 2.0 zero-storage pass-through cloud capabilities:
  * JS (public/crypto.js) <-> Python (tunnel.py) cryptographic interoperability
  * Doodle Drop live E2EE file & note streaming, path-traversal confinement, duplicate naming, 5-try lockout
  * Away-From-Home Phone Connect relay: clipboard, AI, Desktop/Downloads file confinement (no symlinks/dotfiles/locked)
  * Emergency Remote Lock: live WebSocket push, offline burn-on-wake HTTP poll, replay protection, gtklock banner
"""
import base64
import hashlib
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlparse

TMP = Path(tempfile.mkdtemp(prefix="doodle-cloud-check-"))
os.environ.update(
    DOODLE_DEV="1",
    DOODLE_HOME=str(TMP / "home"),
    XDG_RUNTIME_DIR=str(TMP / "run"),
)
(TMP / "home" / "Desktop").mkdir(parents=True, exist_ok=True)
(TMP / "home" / "Downloads").mkdir(parents=True, exist_ok=True)

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "services" / "doodled"))

import bio  # noqa: E402
import clip  # noqa: E402
import cloud  # noqa: E402
import drop  # noqa: E402
import help as rhelp  # noqa: E402
import phonerelay  # noqa: E402
import remotelock  # noqa: E402
import store  # noqa: E402
import tunnel  # noqa: E402
from websockets.sync.client import connect  # noqa: E402
from websockets.sync.server import serve  # noqa: E402

bad = 0


def ok(name, cond, detail=""):
    global bad
    print("ok  " if cond else "FAIL", name, "" if cond else detail)
    if not cond:
        bad += 1


# ---------------------------------------------------------------- zero-storage stand-in relay
# Mirrors services/cloud/src/index.js Room Durable Object:
#   WS  /v1/drop/:room?role=sender|receiver
#   WS  /v1/phone/:pair?role=computer|phone
#   WS  /v1/lock/:id  +  HTTP POST/GET /v1/lock/:id (burn-on-delivery)
ROOMS = {}
LOCK_QUEUE = {}
LOCK_SOCKS = {}

FIRST_ROLE = {"drop": "sender", "phone": "computer"}
OTHER_ROLE = {
    "drop": {"sender": "receiver", "receiver": "sender"},
    "phone": {"computer": "phone", "phone": "computer"},
}


def parse_ws(path_str):
    u = urlparse(path_str)
    parts = [p for p in u.path.split("/") if p]
    kind = parts[1] if len(parts) >= 3 else ""
    room_id = parts[2] if len(parts) >= 3 else ""
    role = (parse_qs(u.query).get("role") or ["device"])[0]
    return kind, room_id, role


def ws_door(conn, req):
    kind, room_id, role = parse_ws(req.path)
    if kind == "lock":
        if room_id in LOCK_SOCKS:
            return conn.respond(409, "busy")
        return None
    if kind not in FIRST_ROLE or role not in OTHER_ROLE[kind]:
        return conn.respond(400, "bad")
    r = ROOMS.setdefault((kind, room_id), {})
    if role in r:
        return conn.respond(409, "busy")
    if role != FIRST_ROLE[kind] and FIRST_ROLE[kind] not in r:
        return conn.respond(404, "nobody")
    return None


def ws_room(conn):
    kind, room_id, role = parse_ws(conn.request.path)
    if kind == "lock":
        LOCK_SOCKS[room_id] = conn
        sig = LOCK_QUEUE.pop(room_id, None)
        if sig:
            conn.send(json.dumps(sig))
        try:
            for _ in conn:
                pass
        except Exception:
            pass
        LOCK_SOCKS.pop(room_id, None)
        return

    key = (kind, room_id)
    r = ROOMS[key]
    other = OTHER_ROLE[kind][role]
    r[role] = conn
    if role != FIRST_ROLE[kind] and other in r:
        r[other].send('{"relay":"joined"}')
    try:
        for m in conn:
            peer = r.get(other)
            if peer:
                peer.send(m)
    except Exception:
        pass
    r.pop(role, None)
    peer = r.get(other)
    if peer:
        try:
            peer.send('{"relay":"left"}')
            if role == FIRST_ROLE[kind]:
                peer.close()
        except Exception:
            pass


WS_SRV = serve(ws_room, "127.0.0.1", 0, process_request=ws_door, max_size=950_000, compression=None)
WS_PORT = WS_SRV.socket.getsockname()[1]
threading.Thread(target=WS_SRV.serve_forever, daemon=True).start()


class LockHTTPHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        room_id = self.path.rstrip("/").split("/")[-1]
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        envelope = {"data": str(body["data"]), "queued_at": int(time.time() * 1000)}
        sock = LOCK_SOCKS.get(room_id)
        if sock:
            sock.send(json.dumps(envelope))
            out = {"ok": True, "delivered": "live"}
        else:
            LOCK_QUEUE[room_id] = envelope
            out = {"ok": True, "delivered": "queued_until_wake"}
        raw = json.dumps(out).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        room_id = self.path.rstrip("/").split("/")[-1]
        sig = LOCK_QUEUE.pop(room_id, None)
        raw = json.dumps({"signal": sig}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


HTTP_SRV = http.server.ThreadingHTTPServer(("127.0.0.1", 0), LockHTTPHandler)
HTTP_PORT = HTTP_SRV.server_address[1]
threading.Thread(target=HTTP_SRV.serve_forever, daemon=True).start()

# Route HTTP /v1/lock to HTTP_PORT and WebSockets /v1/drop, /v1/phone, /v1/lock to WS_PORT
cloud.server = lambda: f"http://127.0.0.1:{WS_PORT}"


# ---------------------------------------------------------------- 1. JS <-> Python Crypto Interop
if shutil.which("node"):
    crypto_js = (ROOT / "services" / "cloud" / "public" / "crypto.js").as_uri()
    code20 = "ABCD-EFGH-JKMN-PQRS-TVWX"
    py_chan, py_raw = tunnel.derive_pairing_keys(code20, "doodle-remote-lock")
    py_short = tunnel.derive_short_secret_key("482913", "KTRX-9PWM", "doodle-drop")
    py_env = tunnel.seal_json(py_raw, "lock", {"do": "lock", "at": 1700000123, "message": "Call +1 555 0100"})

    js_script = f"""
    import {{ derivePairingKeys, deriveShortSecretKey, sealJson, unsealJson }} from {json.dumps(crypto_js)};
    const p = await derivePairingKeys({json.dumps(code20)}, 'doodle-remote-lock');
    const s = await deriveShortSecretKey('482 913', 'ktrx-9pwm', 'doodle-drop');
    const opened = await unsealJson(p.rawKey, 'lock', {json.dumps(py_env)});
    const sealed = await sealJson(p.rawKey, 'lock', {{ do: 'lock', at: 1700000999, message: 'From JS' }});
    const hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
    console.log(JSON.stringify({{
      channel: p.channelId,
      rawHex: hex(p.rawKey),
      shortHex: hex(s),
      opened,
      sealed,
    }}));
    """
    r = subprocess.run(["node", "--input-type=module", "-e", js_script], capture_output=True, text=True, timeout=20, check=False)
    ok("node crypto.js ran cleanly", r.returncode == 0, r.stderr)
    if r.returncode == 0:
        jd = json.loads(r.stdout.strip())
        ok("JS scrypt channel == Python scrypt channel", jd["channel"] == py_chan, (jd["channel"], py_chan))
        ok("JS scrypt AES key == Python scrypt AES key", jd["rawHex"] == py_raw.hex())
        ok("JS PBKDF2 short key == Python PBKDF2 short key", jd["shortHex"] == py_short.hex())
        ok("JS unsealJson decrypts Python seal_json", jd["opened"]["message"] == "Call +1 555 0100", jd["opened"])
        py_opened = tunnel.unseal_json(py_raw, "lock", jd["sealed"])
        ok("Python unseal_json decrypts JS sealJson", py_opened == {"do": "lock", "at": 1700000999, "message": "From JS"}, py_opened)
        try:
            tunnel.unseal_json(py_raw, "wrong-aad", jd["sealed"])
            ok("wrong AAD rejected", False)
        except Exception:
            ok("wrong AAD rejected", True)


# ---------------------------------------------------------------- 2. Doodle Drop live streaming & security
NOTIFS = []
drop.hooks["notify"] = lambda title, body="": NOTIFS.append((title, body))

# 2a. Actual JS openTunnel() (Node WebSocket + WebCrypto) receiving a note from Python drop.start_send()
if shutil.which("node"):
    st_js = drop.start_send(note="Hello from DoodleOS 2.0 to Browser WebCrypto!")
    r6_js = st_js["active"]["code"].replace(" ", "")
    s8_js = st_js["active"]["secret"]
    crypto_js = (ROOT / "services" / "cloud" / "public" / "crypto.js").as_uri()
    node_ws_test = f"""
    globalThis.location = {{ protocol: 'http:', host: '127.0.0.1:{WS_PORT}' }};
    const {{ deriveShortSecretKey, openTunnel }} = await import({json.dumps(crypto_js)});
    const psk = await deriveShortSecretKey({json.dumps(r6_js)}, {json.dumps(s8_js)}, 'doodle-drop');
    await new Promise((resolve, reject) => {{
      let tun;
      const timer = setTimeout(() => reject(new Error('timeout')), 8000);
      openTunnel({{
        path: '/v1/drop/{r6_js}',
        role: 'receiver',
        peerRole: 'sender',
        firstRole: 'sender',
        preSharedKey: psk,
        domain: 'doodle-drop',
        onJson: async m => {{
          if (m.kind === 'note') {{
            console.log(JSON.stringify({{ note: m.note }}));
            await tun.sendJson({{ kind: 'done' }});
            clearTimeout(timer);
            setTimeout(() => {{ tun.close(); resolve(); }}, 80);
          }}
        }},
        onClose: why => {{ clearTimeout(timer); }},
      }}).then(t => {{ tun = t; }}).catch(reject);
    }});
    """
    rj = subprocess.run(["node", "--input-type=module", "-e", node_ws_test], capture_output=True, text=True, timeout=15, check=False)
    ok("JS openTunnel() <-> Python TunnelSession live E2EE note", rj.returncode == 0 and "Hello from DoodleOS 2.0 to Browser WebCrypto!" in rj.stdout, rj.stderr or rj.stdout)
    time.sleep(0.2)

payload = os.urandom(205_000)  # multiple 64 KiB encrypted chunks
src_file = TMP / "home" / "Desktop" / "boarding-pass.pdf"
src_file.write_bytes(payload)

st = drop.start_send(str(src_file))
ok("drop send waiting", st["active"] and st["active"]["status"] == "waiting", st)
room_code, sec_code = st["active"]["code"], st["active"]["secret"]

# Receiver simulated via TunnelSession
recv_chunks = bytearray()
recv_meta = {}
recv_done = threading.Event()


def r_json(tun, m):
    if m.get("kind") == "file":
        recv_meta.update(m)
    elif m.get("kind") == "eof":
        tun.send_json({"kind": "done"})
        recv_done.set()


recv_psk = tunnel.derive_short_secret_key(room_code, sec_code, "doodle-drop")
rtun = tunnel.TunnelSession(
    ws_url=f"ws://127.0.0.1:{WS_PORT}/v1/drop/{room_code.replace(' ', '')}",
    role="receiver",
    peer_role="sender",
    first_role="sender",
    psk=recv_psk,
    domain="doodle-drop",
    on_json=r_json,
    on_binary=lambda _t, b: recv_chunks.extend(b),
).connect_async()

ok("drop file streamed live", recv_done.wait(8))
time.sleep(0.25)
ok("drop SHA-256 byte-for-byte match", hashlib.sha256(recv_chunks).digest() == hashlib.sha256(payload).digest())
ok("drop sender cleared active & logged history", drop.state()["active"] is None and drop.state()["history"][0]["name"] == "boarding-pass.pdf")
rtun.close()

# Receive onto DoodleOS desktop with path-traversal attempt ("../../etc/evil.txt") and duplicate numbering
for expected_name in ("evil.txt", "evil (2).txt"):
    room6, sec8 = tunnel.new_room_and_secret()
    psk = tunnel.derive_short_secret_key(room6, sec8, "doodle-drop")
    sent_done = threading.Event()

    def s_ready(tun):
        tun.send_json({"kind": "file", "name": "../../etc/evil.txt", "size": 19, "mime": "text/plain"})
        tun.send_bytes(b"zero-cloud-storage!")
        tun.send_json({"kind": "eof"})

    stun = tunnel.TunnelSession(
        ws_url=f"ws://127.0.0.1:{WS_PORT}/v1/drop/{room6}",
        role="sender",
        peer_role="receiver",
        first_role="sender",
        psk=psk,
        domain="doodle-drop",
        on_ready=s_ready,
        on_json=lambda _t, m: sent_done.set() if m.get("kind") == "done" else None,
    ).connect_async()

    # Pass full #fragment link on first run, split code+secret on second run
    if expected_name == "evil.txt":
        drop.start_receive(f"https://doodleos-cloud.kvchub.com/drop/#{room6}.{sec8}")
    else:
        drop.start_receive(room6, sec8)

    ok(f"drop receive ({expected_name}) completed", sent_done.wait(8))
    time.sleep(0.25)
    saved = TMP / "home" / "Downloads" / expected_name
    ok(f"drop confined to Downloads/{expected_name}", saved.is_file() and saved.read_bytes() == b"zero-cloud-storage!")
    stun.close()

# 5 wrong secrets kill the Doodle Drop room
st = drop.start_send(note="top secret note")
r6 = st["active"]["code"].replace(" ", "")
for _ in range(5):
    bad_tun = tunnel.TunnelSession(
        ws_url=f"ws://127.0.0.1:{WS_PORT}/v1/drop/{r6}",
        role="receiver",
        peer_role="sender",
        first_role="sender",
        psk=tunnel.derive_short_secret_key(r6, "BBBB-BBBB", "doodle-drop"),
        domain="doodle-drop",
    ).connect_async()
    bad_tun.over.wait(3)
time.sleep(0.3)
ok("drop 5 wrong codes kills room", drop.state()["active"] is None and "five times" in drop.state()["error"], drop.state())


# ---------------------------------------------------------------- 3. Away-From-Home Phone Connect Relay
locked_flag = {"on": False}
rhelp.locked = lambda: locked_flag["on"]
clip.seed_dev()
phonerelay.hooks["ai"] = lambda prompt, _cb: f"Local Gemma says: {prompt[::-1]}"

# Populate Desktop/Downloads with safe file, dotfile, and symlink escape
(TMP / "home" / "Desktop" / "notes.txt").write_text("buy milk and coffee")
(TMP / "home" / "Desktop" / ".hidden_secret").write_text("nope")
outside = TMP / "outside_secret.txt"
outside.write_text("must never leak")
(TMP / "home" / "Downloads" / "escape_link.txt").symlink_to(outside)

threading.Thread(target=phonerelay.watcher, daemon=True).start()
pst = phonerelay.act("toggle", {"on": True})
phonerelay.act("set", {"key": "files", "on": True})
pcode = phonerelay.state()["code"]
ok("phone relay 20-char code generated", len(tunnel.clean_code(pcode)) == 20, pcode)

for _ in range(30):
    if phonerelay.state()["listening"]:
        break
    time.sleep(0.1)
ok("phone relay computer listening on WS", phonerelay.state()["listening"])
p_chan, p_psk = tunnel.derive_pairing_keys(pcode, "doodle-phone-relay")
phone_msgs = []
phone_bins = bytearray()
phone_ready = threading.Event()
msg_ev = threading.Event()


def p_json(_t, m):
    phone_msgs.append(m)
    msg_ev.set()


ptun = tunnel.TunnelSession(
    ws_url=f"ws://127.0.0.1:{WS_PORT}/v1/phone/{p_chan}",
    role="phone",
    peer_role="computer",
    first_role="computer",
    psk=p_psk,
    domain="doodle-phone-relay",
    on_ready=lambda _t: phone_ready.set(),
    on_json=p_json,
    on_binary=lambda _t, b: phone_bins.extend(b),
).connect_async()

ok("phone relay E2EE handshake ready", phone_ready.wait(5))
for _ in range(20):
    if any(m.get("type") == "hello" for m in phone_msgs):
        break
    time.sleep(0.1)
ok("phone received hello", any(m.get("type") == "hello" for m in phone_msgs), phone_msgs)

# Clipboard round-trip
phone_msgs.clear()
ptun.send_json({"type": "set_clipboard", "text": "Copied on 5G phone!"})
for _ in range(20):
    if phonerelay._get_clipboard_text() == "Copied on 5G phone!":
        break
    time.sleep(0.1)
ok("phone -> computer clipboard", phonerelay._get_clipboard_text() == "Copied on 5G phone!")

phone_msgs.clear()
ptun.send_json({"type": "get_clipboard"})
for _ in range(20):
    if any(m.get("type") == "clipboard" for m in phone_msgs):
        break
    time.sleep(0.1)
ok("computer -> phone clipboard", any(m.get("text") == "Copied on 5G phone!" for m in phone_msgs), phone_msgs)

# Local AI over 5G relay
phone_msgs.clear()
ptun.send_json({"type": "ask_ai", "prompt": "hello"})
for _ in range(20):
    if any(m.get("type") == "ai_reply" for m in phone_msgs):
        break
    time.sleep(0.1)
ok("phone -> home AI reply", any(m.get("text") == "Local Gemma says: olleh" for m in phone_msgs), phone_msgs)

# File confinement: notes.txt listed, never .hidden_secret or symlink escape_link.txt
phone_msgs.clear()
ptun.send_json({"type": "list_files"})
for _ in range(20):
    if any(m.get("type") == "files" for m in phone_msgs):
        break
    time.sleep(0.1)
listed = [x["name"] for m in phone_msgs if m.get("type") == "files" for x in m["items"]]
ok("phone files lists safe regular files only (no dotfiles, no symlinks)",
   "Desktop/notes.txt" in listed and not any("hidden" in x or "escape" in x for x in listed), listed)

# Attempt path-traversal & symlink download directly -> nothing sent; safe file -> streams cleanly
phone_msgs.clear()
phone_bins.clear()
ptun.send_json({"type": "get_file", "name": "Downloads/escape_link.txt"})
ptun.send_json({"type": "get_file", "name": "../outside_secret.txt"})
ptun.send_json({"type": "get_file", "name": "Desktop/.hidden_secret"})
time.sleep(0.25)
ok("symlink/traversal/dotfile get_file strictly ignored", not phone_msgs and not phone_bins)

ptun.send_json({"type": "get_file", "name": "Desktop/notes.txt"})
for _ in range(20):
    if any(m.get("type") == "file_end" for m in phone_msgs):
        break
    time.sleep(0.1)
ok("safe Desktop file streamed over E2EE relay", bytes(phone_bins) == b"buy milk and coffee")

# Screen locked -> clipboard and file list refused (empty)
locked_flag["on"] = True
phone_msgs.clear()
ptun.send_json({"type": "list_files"})
ptun.send_json({"type": "get_clipboard"})
for _ in range(20):
    if len(phone_msgs) >= 2:
        break
    time.sleep(0.1)
locked_items = [x for m in phone_msgs if m.get("type") == "files" for x in m["items"]]
locked_clips = [m.get("text") for m in phone_msgs if m.get("type") == "clipboard"]
ok("locked screen blocks remote file list and clipboard", locked_items == [] and locked_clips == [""], phone_msgs)
locked_flag["on"] = False
ptun.close()
phonerelay.act("toggle", {"on": False})


# ---------------------------------------------------------------- 4. Emergency Remote Lock & gtklock banner
lock_calls = []
bio.hooks.update(remote_banner=remotelock.banner_text, remote_unlocked=remotelock.clear_active)
remotelock.hooks["lock_screen"] = lambda: lock_calls.append("locked")

# Start watcher thread and arm Remote Lock
threading.Thread(target=remotelock.watcher, daemon=True).start()
rst = remotelock.act("toggle", {"on": True})
rcode = rst["code"]
r_chan, r_key = tunnel.derive_pairing_keys(rcode, "doodle-remote-lock")

for _ in range(30):
    if remotelock.state()["listening"]:
        break
    time.sleep(0.1)
ok("remote lock armed & listening on WS", remotelock.state()["listening"])

# Send live lock envelope through HTTP POST -> relay pushes over live WS -> immediate lock!
now_ts = int(time.time())
env1 = tunnel.seal_json(r_key, "lock", {"do": "lock", "at": now_ts, "message": "If found please call +1-555-0142"})
req = urllib.request.Request(
    f"http://127.0.0.1:{HTTP_PORT}/v1/lock/{r_chan}",
    data=json.dumps({"data": env1}).encode(),
    headers={"Content-Type": "application/json"},
)
resp = json.loads(urllib.request.urlopen(req, timeout=5).read())
ok("remote lock pushed live", resp["delivered"] == "live", resp)

for _ in range(30):
    if lock_calls:
        break
    time.sleep(0.1)
hint_file = TMP / "run" / "doodle" / "lock-hint"
ok("remote lock triggered lock_screen()", lock_calls == ["locked"])
ok("gtklock lock-hint banner written", hint_file.is_file() and "If found please call +1-555-0142" in hint_file.read_text(), hint_file.read_text() if hint_file.exists() else "")
ok("bio remote_banner hook active (pauses face/finger auto-unlock)", "If found please call +1-555-0142" in bio.hooks["remote_banner"]())

# Replay attack with same or older timestamp rejected
ok("replay envelope rejected", remotelock.apply_envelope(r_key, {"data": env1}) is False)

# Simulate password unlock clearing banner
bio.hooks["remote_unlocked"]()
ok("password unlock clears remote lock state & banner", not remotelock.state()["active"] and bio.hooks["remote_banner"]() == "" and hint_file.read_text() == "")

# Offline burn-on-wake HTTP poll: switch cloud HTTP to HTTP_PORT while WS is disconnected
remotelock._close_ws()
cloud.server = lambda: f"http://127.0.0.1:{HTTP_PORT}"
env2 = tunnel.seal_json(r_key, "lock", {"do": "lock", "at": now_ts + 10, "message": "Left at library desk"})
req2 = urllib.request.Request(
    f"http://127.0.0.1:{HTTP_PORT}/v1/lock/{r_chan}",
    data=json.dumps({"data": env2}).encode(),
    headers={"Content-Type": "application/json"},
)
resp2 = json.loads(urllib.request.urlopen(req2, timeout=5).read())
ok("offline lock queued until wake", resp2["delivered"] == "queued_until_wake", resp2)
ok("poll_once() consumes & locks on wake", remotelock.poll_once() is True and "Left at library desk" in hint_file.read_text())
ok("second poll_once() sees null (burned on first read)", remotelock.poll_once() is False)

shutil.rmtree(TMP, ignore_errors=True)
print("ALL OK" if not bad else f"{bad} BAD")
os._exit(0 if not bad else 1)
