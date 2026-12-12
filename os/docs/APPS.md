# Making apps for DoodleOS

> **Two ways to build.** Native Linux apps (this page) run as they are. Or use the **DoodleOS SDK**: web apps
> with a sandbox, the on-device AI, a Doodle Signature, and a one-file `.doodle` installer. See [SDK.md](SDK.md).

DoodleOS runs ordinary Linux desktop apps. There is no special app format to learn. If your app runs on
a modern Linux desktop, it runs here and looks at home. This page covers the format, the packaging, and
the extras: the built-in AI, light and dark mode, and becoming the default browser.

## The short version

| | What to use |
|---|---|
| **Display** | Wayland. GTK 4, Qt 6, Chromium/CEF/Electron and Firefox/Gecko all speak it. |
| **Processors** | Build for **x86_64** and **aarch64** (ARM64). Both are first-class. |
| **Package** | **Flatpak** (best), or a `.deb` for Debian 13. An AppImage also runs. |
| **Start-up entry** | A `.desktop` file named after your app id, with a matching icon. |
| **AI** | HTTP (OpenAI-style) over the socket `$XDG_RUNTIME_DIR/doodle-ai/socket`. |

## Picking a toolkit (for a browser especially)

* **GTK 4 + libadwaita + WebKitGTK 6.0**: the closest match to DoodleOS. The system already has all
  three (the shell is built on them), so a `.deb` of your browser is tiny. Language bindings exist for
  C, Rust (`gtk4-rs`, `webkit6`), Python (PyGObject), Vala and JavaScript (GJS).
* **Qt 6 + Qt WebEngine** (Chromium inside): a good choice if you want Chromium's engine with native widgets.
* **CEF / Chromium / Electron**: start it with `--ozone-platform=wayland` (or
  `--ozone-platform-hint=auto`). Without that flag it runs through XWayland, which works but blurs on
  scaled screens.
* **Tauri**: uses WebKitGTK on Linux, so it fits too.

Whatever you pick, a browser should use these standard pieces, which DoodleOS provides:

* **Files**: open and save dialogs through the file-chooser portal (`xdg-desktop-portal`). GTK 4 and
  Qt 6 do this for you. With Chromium/CEF, check that the dialogs open, since builds differ.
* **Screen sharing (WebRTC)**: the ScreenCast portal plus PipeWire. This is already set up
  (`xdg-desktop-portal-wlr`).
* **Video**: VA-API hardware decoding through Mesa.
* **Passwords**: the Secret Service API (gnome-keyring, unlocked at login).
* **Notifications**: `org.freedesktop.Notifications`.

## Your window and the dock

The dock and the top bar match a window to its app by the window's **app id** (Wayland `app_id`). Make
these three the same:

* the app id (GTK: the `application_id`; Qt: `QGuiApplication::setDesktopFileName`; Chromium:
  `--class`);
* the `.desktop` file name, for example `com.example.Browser.desktop`;
* `StartupWMClass=com.example.Browser` inside it.

```ini
[Desktop Entry]
Type=Application
Name=Browser
Comment=Browse the web
Exec=com.example.Browser %U
Icon=com.example.Browser
Categories=Network;WebBrowser;
StartupWMClass=com.example.Browser
MimeType=text/html;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;
```

### Becoming the default browser

The `MimeType=` line above is what counts. DoodleOS comes with Chromium as the browser; once your app is
installed, it shows up next to it in **Settings › Default Apps › Browser**. When someone picks it there, every link on the system opens in it.
Your app can also offer this itself: `xdg-settings set default-web-browser com.example.Browser.desktop`.

## Packaging

### Flatpak (recommended)

Flatpak apps install from the App Store, update with the system, and run sandboxed. Build them with
`flatpak-builder` for both architectures (`--arch=x86_64` and `--arch=aarch64`) and publish on Flathub,
or hand out a `.flatpak` bundle: double-clicking a bundle in DoodleOS asks before installing it.

A browser needs these permissions in `finish-args`:

```json
"finish-args": [
  "--socket=wayland", "--socket=fallback-x11", "--device=dri",
  "--share=network", "--share=ipc", "--socket=pulseaudio",
  "--filesystem=xdg-download",
  "--filesystem=xdg-run/doodle-ai",
  "--talk-name=org.freedesktop.Notifications",
  "--talk-name=org.freedesktop.secrets"
]
```

`--filesystem=xdg-run/doodle-ai` is the built-in AI (below). Leave it out if you don't use it.

### .deb

DoodleOS is built on Debian 13 ("trixie"), so a `.deb` made for Debian 13 installs with
`sudo apt install ./your-app.deb`. Double-clicking it works too. Depend on the libraries you use
(`libwebkitgtk-6.0-4`, `libadwaita-1-0` and so on), and build one package per architecture (`amd64`, `arm64`).

## Using the built-in AI

Every DoodleOS computer has an AI model running on the device: Gemma 4, in the size the owner picked.
Apps talk to it over HTTP on a Unix socket, with the same API as OpenAI's:

    $XDG_RUNTIME_DIR/doodle-ai/socket

| Request | What it does |
|---|---|
| `POST /v1/chat/completions` | Chat. `"stream": true` streams tokens as server-sent events. |
| `POST /v1/completions` | Plain text completion. |
| `POST /v1/embeddings` | Embeddings (for search over your own data). |
| `GET /v1/models` | The model in use (empty when none is installed). |

There is no API key. DoodleOS recognises your app from the other end of the socket, by its Flatpak id or
by its program file. The first time your app asks, the person sees *"Let 'Browser' use the AI?"*. That
request waits until they answer, and the answer is remembered. They can change it in
**Settings › Privacy**.

Replies other than 200:

* **403**: the person said no, or they turned off "Let apps use the AI" in Settings › AI. Show your
  feature as unavailable; don't ask again.
* **503**: no model is installed yet, or AI is off. The `error.message` says which, in words you can
  show to the person.

Requests run one at a time, so a reply can take a moment to start if something else is using the AI.
The model loads on the first request and goes to sleep after a few idle minutes, so the first reply
after a while is slower.

Pictures work if the model has vision turned on: send them as `image_url` parts with a `data:` URL.

**curl**

```sh
curl --unix-socket "$XDG_RUNTIME_DIR/doodle-ai/socket" http://ai/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{"messages":[{"role":"user","content":"Summarize: ..."}]}'
```

**Python** (standard library only)

```python
import http.client, json, os, socket

class AI(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.connect(os.path.join(os.environ["XDG_RUNTIME_DIR"], "doodle-ai/socket"))

c = AI("ai", timeout=300)
c.request("POST", "/v1/chat/completions", json.dumps({"messages": [{"role": "user", "content": "Hello"}]}),
          {"Content-Type": "application/json"})
print(json.load(c.getresponse())["choices"][0]["message"]["content"])
```

**Node / Electron**

```js
const http = require('http'), path = require('path');
const req = http.request({ socketPath: path.join(process.env.XDG_RUNTIME_DIR, 'doodle-ai/socket'),
  path: '/v1/chat/completions', method: 'POST', headers: { 'Content-Type': 'application/json' } },
  res => { let b = ''; res.on('data', d => b += d); res.on('end', () => console.log(JSON.parse(b))); });
req.end(JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }));
```

**Rust**: `hyperlocal` (with hyper) or `ureq` over a `std::os::unix::net::UnixStream`.
**GLib/C/Vala**: `GSocketClient` with a `GUnixSocketAddress`, or libsoup 3 with a custom
`GSocketConnectable`.

> In a WebKit or Chromium browser, call the socket from your app's own code (the UI process), not from
> web pages. Pages must never reach it directly; that keeps the person in control of which sites get AI.

## Looking at home

* **Light and dark**: follow the system setting. GTK 4 and libadwaita do it automatically. Others can
  read `color-scheme` from the Settings portal (`org.freedesktop.appearance`) and listen for changes.
* **Accent**: yellow (`#F5E636`). libadwaita picks it up from the system.
* **Font**: Inter.
* **Palette**: `#F5E636` (yellow), `#FFF8A8` (soft yellow), `#F2F1E6` (paper), `#403A1B` (ink).
* **Corners**: around 12 px on windows and cards, 8 px on buttons.

## Trying it

Install your app in a DoodleOS VM or on a test machine, then check:

1. It appears in Launchpad and Spotlight with its icon.
2. The dock shows a dot under it while it's running, and the top bar shows its name.
3. **Settings › Default Apps** lists it (browsers, mail and so on).
4. The AI prompt appears the first time you use an AI feature, and **Settings › Privacy** lists the app.
