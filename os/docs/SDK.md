# Making apps for DoodleOS

Apps made for DoodleOS are web apps (HTML, CSS and JavaScript) that run in their own sandboxed window,
with a small, safe API for the things web pages can't do: the on-device AI, files the person picks,
notifications, private storage. They look like the rest of DoodleOS, follow light and dark mode
and text size, and install from a single `.doodle` file.

## Getting it

On DoodleOS, `doodle-sdk` is already there. Everywhere else it's one line, with no administrator password and no account:

```sh
curl -fsSL https://doodleos-dev.kvchub.com/sdk/install.sh | sh        # Mac and Linux
irm https://doodleos-dev.kvchub.com/sdk/install.ps1 | iex             # Windows, in PowerShell
```

It needs Python 3.9 or newer, and says how to get it if it's missing. Run the same line again to update. To remove it:

```sh
curl -fsSL https://doodleos-dev.kvchub.com/sdk/install.sh | sh -s -- --uninstall
& ([scriptblock]::Create((irm https://doodleos-dev.kvchub.com/sdk/install.ps1))) -Uninstall
```

Everything works on all of them: making, checking, signing, packing and notarizing. What differs is `doodle-sdk run`: on
DoodleOS the app opens in its real window and sandbox; elsewhere you get a [preview in your browser](#the-browser-preview).

## Quick start

```sh
doodle-sdk new hello              # or: doodle-sdk new summarize --template ai
doodle-sdk run hello              # opens it, and reloads when you save
doodle-sdk keygen                 # once: your developer key
doodle-sdk pack hello             # → com.example.Hello-1.0.doodle, signed
doodle-sdk notarize com.example.Hello-1.0.doodle   # optional: a Doodle Signature
```

Inside the app's folder, `doodle-sdk run`, `check` and `pack` need no folder name; the package is written next
to the folder, never inside it.

## The browser preview

On Mac, Windows and other Linux systems, `doodle-sdk run` shows your app in a DoodleOS-style window in your browser: the same
UI kit, the same `window.doodle`, the same code rules and the same permission questions. It reloads when you save, lists
anything DoodleOS would refuse, and has buttons for dark mode, large text and starting fresh. Only your own computer can open it.

The AI gives a sample answer there. To try a real one, point it at an AI on your computer that has an OpenAI-style API:
`doodle-sdk run --ai http://localhost:11434/v1 --ai-model gemma3`.

It isn't the sandbox, and your browser isn't the WebKit that DoodleOS uses. Before you publish, open the app once on DoodleOS
(a [virtual machine](https://doodleos.kvchub.com/#install) will do). `doodle-sdk run --browser` gives you the preview on DoodleOS too.

## The app folder

```
hello/
  doodle.json     what the app is and what it may use
  index.html      the entry page
  app.js          your code (an ES module)
  style.css
  icon.svg        or a 256×256+ .png
```

`doodle.json`:

```json
{
  "id": "com.example.Hello",
  "name": "Hello",
  "version": "1.0",
  "developer": "Your Name",
  "description": "One sentence shown when people install it.",
  "entry": "index.html",
  "icon": "icon.svg",
  "permissions": {
    "network": { "hosts": ["api.example.com"], "purpose": "Sync your notes between devices" },
    "ai": "Summarize the text you paste, on this computer",
    "files": "Open and save your notes"
  },
  "privacy": { "collects": [], "tracking": false },
  "window": { "width": 760, "height": 560, "min_width": 420, "titlebar": "normal" },
  "file_types": [{ "name": "Markdown", "extensions": ["md"], "mime": "text/markdown" }],
  "shortcuts": [{ "id": "new-note", "keys": "Super+Shift+N", "title": "New note" }]
}
```

- **id** is a reverse domain name with at least three parts. It never changes: updates are matched by it.
- **permissions** each need a *purpose*: a sentence people see when the app asks. Permissions:
  `network` (list the hosts; nothing else is reachable), `ai`, `files`, `camera`, `microphone`,
  `notifications`, `clipboard` (reading; writing up to 500 characters needs nothing).
  The ones marked “asks first” (camera, microphone, notifications, clipboard, ai) ask the first time they're used.
- **Without `network`, the app is offline**, enforced by the kernel (a network namespace), not by a promise.
- **privacy** says what the app collects (`contact`, `location`, `contacts`, `content`, `browsing`,
  `identifiers`, `usage`, `diagnostics`, `purchases`, `health`) and whether it tracks people across apps.
  It's shown before installing.

## Code rules

DoodleOS loads your app with a strict Content Security Policy:

- Scripts come from your app's own files: `<script type="module" src="app.js">`. No inline scripts,
  no `onclick="…"` attributes, no `eval` or `new Function`, no scripts from the internet.
- Network requests go only to the hosts you listed.
- `doodle-sdk check` tells you about anything that wouldn't work, before you package.

## The API: `window.doodle`

Types for your editor: `/usr/share/doodle/sdk/runtime/doodle.d.ts`.

```js
import { $, esc, ic } from '/_doodle/ui.js';     // DoodleOS's own UI helpers; styles: /_doodle/ui.css

await doodle.storage.set('notes', notes);           // private, JSON, kept until the app is removed (25 MB)
const notes = await doodle.storage.get('notes', []);

const [file] = await doodle.files.open({ types: [{ name: 'Markdown', extensions: ['md'] }] });
await doodle.files.write(file, file.text + '\n- more');
const saved = await doodle.files.save('# New note', { name: 'Note.md' });
doodle.on('open', files => { /* opened with your app from Files */ });

const reply = await doodle.ai.ask('Summarize: ' + text, { onToken: t => out.textContent += t });
const answer = await doodle.ai.chat([{ role: 'user', content: 'Hi' }], { temperature: 0.4 });
const vectors = await doodle.ai.embed(['first', 'second']);

await doodle.notify('Done', 'Your export is ready');
await doodle.clipboard.writeText('Copied!');        // while your window is in front
doodle.openURL('https://example.com');               // in the person's browser
const printed = await doodle.print();               // the print window: true, or false if the person cancelled
doodle.window.setTitle('Note — Hello');
doodle.on('look', look => { /* dark mode, text size… DoodleOS also sets them on <html> */ });
```

**Printing** needs no permission and no internet access: DoodleOS's own print window does it, and your app doesn't learn which
printers there are. Ctrl + P and Super + P open it in every app; `doodle.print()` is for a button of your own. It prints what
the app shows, in its light look. Use `@media print` in your CSS to hide buttons or change the layout. To use Ctrl + P for
something else, handle the key and call `preventDefault()`. Needs DoodleOS 1.02.

The AI runs on the person's computer. Nothing you send it leaves the device, and your app can't see
other apps' conversations.

## Signing, Doodle Signature and how people open your app

Every `.doodle` file is signed with your developer key (`doodle-sdk keygen`, then `pack`).
Installing checks the signature and every file. An update signed with a different key is refused,
so nobody can ship an “update” to your app. **Back up your key**: lose it and your updates can't install.

### How to sign, step by step

`pack` signs. There's no separate step, no account and no fee.

1. **Make your developer key, once:** `doodle-sdk keygen`. It's an Ed25519 key in
   `~/.config/doodle/developer/` and never leaves your computer. People see its fingerprint (like
   `77A2 8EBE 89BC 62AA`) when they install your apps. Copy that folder to a USB stick.
2. **Put your name on it:** `"developer"` in `doodle.json`, or `doodle-sdk new hello --developer "Ada Lovelace"`.
3. **Pack:** `doodle-sdk pack hello`. Every file's SHA-256 and size go in `META-INF/CONTENTS`, and your key
   signs that list. Change one byte afterwards and the file won't install.
4. **Check:** `doodle-sdk info com.example.Hello-1.0.doodle` shows what people will see:
   `signature OK, all 5 files accounted for`.
5. **Updates:** raise `"version"` and pack again with the same key.

To have your app open straight away on a school's or company's computers, send them your public key
(`cat ~/.config/doodle/developer/signing-key.pub`). They add one line to a file in
`/etc/doodleos/trusted-developers.d/`, as an administrator:

```sh
echo "<your public key> Ada Lovelace" | sudo tee /etc/doodleos/trusted-developers.d/ada-lovelace
```

`doodle-sdk info` then says `Developer: Ada Lovelace  (verified)`, or `(verified as …)` with the name they chose.

Every app is scanned by Doodle Antivirus when it's installed.

How an app opens afterwards depends on what DoodleOS can check:

| The app has | Installing | First open |
|---|---|---|
| A **Doodle Signature** | “Install” | opens |
| A verified developer key | “Install” | opens |
| Neither | “Install Anyway” | the person allows it once in **Settings › Privacy & Security › Open Anyway** |

**Doodle Signature** (notarization) is free and optional. https://doodleos-dev.kvchub.com/#signature says
whether the public notary is open. If your computer has no notary set up, `notarize` says so and sends nothing.

```sh
doodle-sdk notarize MyApp-1.0.doodle
```

The notary runs the SDK's checks, DoodleOS's own heuristics and about 3,000 YARA rules on every file.
(ClamAV runs too, but on people's computers, when the app is installed.) If everything is clean, the
notary signs a ticket for exactly that package and `doodle-sdk` puts it inside the file. The ticket is checked offline: DoodleOS never contacts anyone
when your app is installed or opened. If something is found, you get the list and nothing is signed.

If an app later turns out to be harmful, DoodleOS can revoke it (by app, build or developer key).
The signed list arrives with system updates, and revoked apps don't open.

## Keyboard shortcuts

An app can have up to 8 shortcuts of its own, and they work even when the app is closed: DoodleOS starts it, or brings its
window forward, and tells it which one was pressed. List them in `doodle.json`:

```json
"shortcuts": [
  { "id": "new-note", "keys": "Super+Shift+N", "title": "New note" },
  { "id": "search", "keys": "Ctrl+Alt+F", "title": "Search my notes" }
]
```

and listen in your code. You also get the press that started the app:

```js
doodle.on('shortcut', s => {          // { id: 'new-note', keys: 'Super + Shift + N', title: 'New note' }
  if (s.id === 'new-note') newNote();
});
```

- **keys** start with `Super`, or with `Ctrl+Alt`. Add `Shift`, `Ctrl` or `Alt` if you like, and end with a letter, a digit or
  `F1` to `F12`. Anything else would get in the way of typing.
- **DoodleOS's own shortcuts can't be used**, such as Super + P (print) and Super + Space (search). `check` and `pack` refuse
  them, so does the notary, and an app that has one anyway won't install. Settings › Keyboard lists them.
- **A shortcut nobody has** is your app's as soon as the app may open.
- **If another app already has it**, DoodleOS asks the person which app gets it. Give people another way to do the same thing.
- People see your shortcuts before they install, and can switch each one off in Settings › Keyboard.
- `title` is what they read there, so say what it does. The browser preview has a button for each shortcut.

## Checklist before you publish

- `doodle-sdk check` is clean, with no warnings you didn't mean.
- Every permission's purpose says *why*, in words a person understands.
- `privacy` is honest. People can see when an app without `network` couldn't possibly send anything.
- `doodle-sdk info` says `signature OK`, and you've backed up your developer key.
- `doodle-sdk notarize` (if the notary is open), so people can open it without the extra step.
