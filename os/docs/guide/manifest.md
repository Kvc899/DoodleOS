# doodle.json

Every `.doodle` app has a file named `doodle.json`. It says what the app is and what it may use. `doodle-sdk new` makes it for you, and `doodle-sdk check` finds mistakes in it.

## The smallest one

```json
{
  "id": "com.example.Hello",
  "name": "Hello",
  "version": "1.0",
  "developer": "Your Name",
  "icon": "icon.svg",
  "privacy": { "collects": [], "tracking": false }
}
```

## Every field

| Field | Needed? | What it is |
|:--|:-:|:--|
| `id` | Yes | A name nobody else has, with at least three parts, such as `com.yourname.Notes`. Letters, digits and `_`. Up to 100 characters. **It can never change** |
| `name` | Yes | What people see. 1 to 40 characters |
| `version` | Yes | Such as `1.0` or `2.3.1`. One to four numbers |
| `developer` | Yes | Your name. 1 to 60 characters |
| `icon` | Yes | An `.svg`, or a `.png` of 256 × 256 or larger |
| `privacy` | Yes | What the app collects, see below |
| `description` | | One sentence that people see when they install it. Up to 300 characters |
| `entry` | | The page that opens first. `index.html` if you leave it out |
| `permissions` | | What the app may use, see below |
| `window` | | The size of the window, see below |
| `file_types` | | Files that people can open with your app |
| `shortcuts` | | Up to 8 keyboard shortcuts |
| `categories` | | A list for the app menu, such as `["Office"]`. `["Utility"]` if you leave it out |
| `keywords` | | A list of words that also find your app in search |

## permissions

Each one needs a **purpose**: a sentence of 8 to 200 characters that says why. People read it.

| Permission | What it's for | Asks first? |
|:--|:--|:-:|
| `network` | Connecting to the internet | No, it's shown before installing |
| `ai` | The AI on this computer | Yes |
| `files` | Opening and saving files that the person picks | The person picks each file |
| `camera` | The camera | Yes |
| `microphone` | The microphone | Yes |
| `notifications` | Showing notifications | Yes |
| `clipboard` | Reading what the person copied, and copying more than 500 characters | Yes, to read |

```json
"permissions": {
  "ai": "Summarize the text you paste, on this computer",
  "network": { "hosts": ["api.example.com", "*.example.org"], "purpose": "Sync your notes between devices" }
}
```

* `hosts` are names only: no `https://` and no paths. `*.example.org` means every name that ends in it.
* `["*"]` lets the app reach any website. People see that before they install it.
* **Without `network`, the app is offline.** DoodleOS enforces this.

Private storage, printing, opening a link in the browser and copying up to 500 characters need no permission.

## privacy

```json
"privacy": { "collects": ["usage", "diagnostics"], "tracking": false }
```

`collects` lists what leaves the person's computer. Leave the list empty if nothing does.

| Kind | What it means |
|:--|:--|
| `contact` | Contact info |
| `location` | Location |
| `contacts` | Their contacts |
| `content` | What they make or write |
| `browsing` | Browsing history |
| `identifiers` | Identifiers |
| `usage` | Usage data |
| `diagnostics` | Diagnostics |
| `purchases` | Purchases |
| `health` | Health |

`tracking` is `true` if you follow people across other apps or websites.

## window

| Field | From | To |
|:--|:--|:--|
| `width` | 240 | 4000 |
| `height` | 200 | 3000 |
| `min_width` | 200 | 4000 |
| `min_height` | 160 | 3000 |

`"resizable": false` fixes the size. `"titlebar": "minimal"` gives a plainer title bar than `"normal"`.

## file_types

```json
"file_types": [{ "name": "Markdown", "extensions": ["md"], "mime": "text/markdown" }]
```

Extensions have no dot. Your app then appears in **Open With**. To save such a file under a new name, the app also needs `files`.

## shortcuts

```json
"shortcuts": [{ "id": "new-note", "keys": "Super+Shift+N", "title": "New note" }]
```

| Field | Rules |
|:--|:--|
| `id` | Lowercase letters, digits and dashes. Starts with a letter. Up to 32 characters |
| `keys` | Starts with `Super` or `Ctrl+Alt`. Ends with a letter, a digit or `F1` to `F12` |
| `title` | What it does. Up to 40 characters |

DoodleOS's own [shortcuts](shortcuts.md) can't be used. [How to react to a shortcut](../SDK.md#keyboard-shortcuts).

## Limits

| What | Most |
|:--|:--|
| The whole app | 1 GB |
| One file | 512 MB |
| Number of files | 20,000 |

Hidden files, `node_modules`, `.git` and similar folders are left out of the package. Symbolic links aren't allowed.
