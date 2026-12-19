# DoodleOS Cloud (`services/cloud`)

DoodleOS Cloud is an optional, self-hostable Cloudflare Worker (`src/index.js`) designed around **zero user file storage**: personal relays pass end-to-end encrypted packets straight through memory without ever seeing keys or storing user files.

## Self-hosting locally or on your own Cloudflare account

Run a local instance in one command (Node 20+):

```sh
cd services/cloud
./run-local.sh
```

Point any DoodleOS 2.0 desktop at your instance:

```sh
doodlectl cloud http://127.0.0.1:8788
# Switch back to the default cloud or turn off:
doodlectl cloud off
```

To deploy to your own Cloudflare account, create a D1 database and R2 bucket matching `wrangler.toml`, apply `schema.sql`, and run `./deploy.sh`.

## Zero-storage pass-through capabilities

All four pass-through tools derive keys locally in the browser (`public/crypto.js`) and on the DoodleOS desktop (`services/doodled/tunnel.py`). Secrets placed in URL `#` fragments never leave the browser in HTTP requests.

| Feature | Web app | Worker route | End-to-end cryptography |
|:--|:--|:--|:--|
| **Remote Help** | `/help/` | `GET /v1/help/:room` | 8-letter secret → `PBKDF2-HMAC-SHA256` (200k rounds) + `ECDH P-256` authenticated handshake → directional `AES-256-GCM` |
| **Doodle Drop** | `/drop/` | `GET /v1/drop/:room` | 6-digit room + 8-letter secret → `PBKDF2-HMAC-SHA256` (200k rounds) + `ECDH P-256` → live 64 KiB `AES-256-GCM` chunks (0 bytes stored) |
| **Phone Away-From-Home Relay** | `/phone-relay/` | `GET /v1/phone/:pair` | 20-char code → `scrypt(N=16384, r=8, p=1, salt="doodle-phone-relay")` → 32-hex anonymous room + 32-byte auth secret + `ECDH P-256` → `AES-256-GCM` |
| **Browser Family Controls** | `/family/` | `/box/:id/:from` | 20-char code → `scrypt(N=16384, r=8, p=1, salt="doodle-family")` → 32-hex anonymous letterbox + 32-byte `AES-256-GCM` key |
| **Emergency Remote Lock** | `/lock/` | `POST\|GET /v1/lock/:id` | 20-char code → `scrypt(N=16384, r=8, p=1, salt="doodle-remote-lock")` → 32-hex anonymous channel + 32-byte `AES-256-GCM` burn-on-delivery signal |
