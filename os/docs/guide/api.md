# window.doodle

Everything a `.doodle` app can ask DoodleOS to do. `doodle` is always there: you don't load or import it.

Most of these return a promise, so write `await` in front. If something isn't allowed, the promise fails with a message that says why:

```js
try {
  const answer = await doodle.ai.ask('Say hello');
} catch (error) {
  console.log(error.message);
}
```

Types for your editor are in [`doodle.d.ts`](../../sdk/runtime/doodle.d.ts).

## app

`doodle.app` holds `id`, `name` and `version` from `doodle.json`, and `dev`, which is `true` under `doodle-sdk run`.

## storage

Private to your app, and kept until the app is removed. It holds anything that JSON can hold, up to 25 MB in total.

| Call | What you get |
|:--|:--|
| `storage.get(key, fallback)` | What you saved, or `fallback` |
| `storage.set(key, value)` | Saves it |
| `storage.remove(key)` | Removes it |
| `storage.keys()` | A list of all keys |
| `storage.clear()` | Removes everything |

```js
await doodle.storage.set('notes', [{ text: 'Buy milk' }]);
const notes = await doodle.storage.get('notes', []);
```

## files

Needs the `files` permission. Your app only gets files that the person picks, and only until it closes.

| Call | What you get |
|:--|:--|
| `files.open(options)` | A list of files. It's empty if the person cancels |
| `files.save(data, options)` | The saved file, or `null` if the person cancels |
| `files.read(file, options)` | The file again, with its newest contents |
| `files.write(file, data)` | Saves over it |
| `files.launched()` | The files that the app was opened with |

A file has `name`, `size`, and `text` or `bytes`.

| Option | For | What it does |
|:--|:--|:--|
| `multiple` | `open` | `true` lets people pick several |
| `types` | `open`, `save` | Such as `[{ name: 'Markdown', extensions: ['md'] }]` |
| `as` | `open`, `read` | `'text'` (the default), `'bytes'` or, for `open`, `'none'` |
| `name` | `save` | The name to suggest |

```js
const [file] = await doodle.files.open({ types: [{ name: 'Text', extensions: ['txt', 'md'] }] });
if (file) await doodle.files.write(file, file.text + '\nOne more line');
```

One file can be up to 64 MB to read.

## ai

Needs the `ai` permission. It runs on the person's computer.

| Call | What you get |
|:--|:--|
| `ai.ask(question, options)` | The answer, as text |
| `ai.chat(messages, options)` | The same, for a whole conversation |
| `ai.embed(texts)` | A list of numbers for each text, to search by meaning. Up to 256 texts |
| `ai.status()` | `{ permission }`: whether the person allowed it |

| Option | What it does |
|:--|:--|
| `onToken` | A function that gets the answer piece by piece |
| `system` | How the AI should behave (only for `ask`) |
| `temperature` | Lower is more predictable |
| `maxTokens` | The longest answer |
| `json` | `true` asks for JSON |

```js
let text = '';
await doodle.ai.ask('Write a haiku about rain', { onToken: piece => { text += piece; } });

await doodle.ai.chat([
  { role: 'system', content: 'You are a friendly teacher.' },
  { role: 'user', content: 'What is gravity?' },
]);
```

Pictures go in as `data:` addresses: `{ type: 'image_url', image_url: { url: 'data:image/png;base64,…' } }`. The person must have turned pictures on in **Settings › AI**.

**Always handle "no".** Somebody may have no model, or may not want the AI. The rest of your app should still work.

## notify

Needs `notifications`.

```js
await doodle.notify('Done', 'Your export is ready');
```

## clipboard

| Call | What it does |
|:--|:--|
| `clipboard.writeText(text)` | Copies, while your window is in front. Up to 500 characters without a permission |
| `clipboard.readText()` | Reads what the person copied. Needs `clipboard`, and people see a note each time |

## window

| Call | What it does |
|:--|:--|
| `window.setTitle(text)` | Changes the title |
| `window.minimize()` and `window.maximize()` | What they say |
| `window.fullscreen(true)` | `false` goes back |
| `window.close()` | Closes the app |

## print

`doodle.print()` opens the print window. You get `true` if it was printed, and `false` if the person cancelled. Your app never sees which printers there are. Use `@media print` in your CSS to hide buttons on paper. Needs DoodleOS 1.02.

## openURL

`doodle.openURL('https://example.com')` opens the person's own browser. It takes `https://`, `http://` and `mailto:` addresses.

## permissions

| Call | What you get |
|:--|:--|
| `permissions.query(name)` | `'granted'`, `'denied'`, `'prompt'` (it will ask) or `'undeclared'` (not in `doodle.json`) |
| `permissions.request(name)` | Asks now. `true` or `false`. For `camera`, `microphone`, `notifications` and `clipboard` |

The camera and the microphone use the web's own `navigator.mediaDevices.getUserMedia()`.

## look

`doodle.look()` gives `{ dark, textSize, highContrast, reduceMotion }`. DoodleOS also puts these on `<html>`, so CSS can use them:

```css
[data-theme="dark"] .card { background: #2d2914; }
[data-text="large"] { font-size: 120%; }
```

There's also `data-contrast="high"` and `data-motion="reduce"`.

## Events

`doodle.on(name, function)` listens. It returns a function that stops listening.

| Name | When |
|:--|:--|
| `open` | Somebody opened a file with your app |
| `shortcut` | One of your shortcuts was pressed. You get `{ id, keys, title }`, even if the press started the app |
| `look` | Dark mode, text size, contrast or motion changed |
| `focus` and `blur` | Your window came to the front, or went to the back |

## DoodleOS's own look

`<link rel="stylesheet" href="/_doodle/ui.css">` gives your app DoodleOS's fonts, colors, buttons and lists. Useful classes are `btn`, `btn primary`, `field`, `group`, `item`, `lbl` and `muted`.

```js
import { $, esc, ic } from '/_doodle/ui.js';
```

`$` finds something on the page, `esc` makes text safe to put in HTML, and `ic` draws an icon.

## What doesn't work in an app

* Code inside HTML, such as `onclick="…"` or a `<script>` with code in it
* `eval` and `new Function`
* Scripts from the internet. Put a copy in your app's folder
* Websites that aren't in your `hosts` list
