// A real package: com.example.Summarize-1.0.doodle, made with `doodle-sdk new summarize --template ai` and
// `doodle-sdk pack` (with a throwaway developer key). Generated; the dev page's package explorer reads it.
window.DOODLE_PKG = {
 "files": {
  "app.js": "import { $ } from '/_doodle/ui.js';\n\nconst go = $('#go'), out = $('#out');\ngo.addEventListener('click', async () => {\n  const text = $('#text').value.trim();\n  if (!text) return;\n  go.disabled = true;\n  out.textContent = '';\n  try {\n    // The first time, DoodleOS asks the person whether this app may use the AI (with the purpose from doodle.json).\n    await doodle.ai.ask(text, {\n      system: 'Summarize the user’s text in three short bullet points. Plain language.',\n      onToken: t => { out.textContent += t; },\n    });\n  } catch (e) {\n    out.textContent = e.message === 'denied' ? 'Allow the AI in Settings › Privacy & Security to use this app.' : `Couldn’t summarize: ${e.message}`;\n  } finally {\n    go.disabled = false;\n  }\n});\n",
  "doodle.json": "{\n  \"id\": \"com.example.Summarize\",\n  \"name\": \"Summarize\",\n  \"version\": \"1.0\",\n  \"developer\": \"Your Name\",\n  \"description\": \"Paste text, get a short summary. Runs on the AI built into DoodleOS: nothing leaves the computer.\",\n  \"entry\": \"index.html\",\n  \"icon\": \"icon.svg\",\n  \"permissions\": {\n    \"ai\": \"Summarize the text you paste, on this computer\"\n  },\n  \"privacy\": {\n    \"collects\": [],\n    \"tracking\": false\n  },\n  \"window\": {\n    \"width\": 760,\n    \"height\": 600,\n    \"min_width\": 420,\n    \"min_height\": 360\n  }\n}\n",
  "icon.svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 256 256\"><rect width=\"256\" height=\"256\" rx=\"56\" fill=\"#FFF8A8\"/><path d=\"M128 52l14 44 44 14-44 14-14 44-14-44-44-14 44-14z\" fill=\"#F5E636\" stroke=\"#403A1B\" stroke-width=\"10\" stroke-linejoin=\"round\"/><path d=\"M74 184h108M74 208h70\" stroke=\"#403A1B\" stroke-width=\"12\" stroke-linecap=\"round\"/></svg>\n",
  "index.html": "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Summarize</title>\n<link rel=\"stylesheet\" href=\"/_doodle/ui.css\">\n<link rel=\"stylesheet\" href=\"style.css\">\n<script type=\"module\" src=\"app.js\"></script>\n</head>\n<body>\n<main>\n  <textarea class=\"field\" id=\"text\" placeholder=\"Paste something long…\" aria-label=\"Text to summarize\"></textarea>\n  <div class=\"row\"><span class=\"muted small\" id=\"note\">Runs on this computer. Nothing is sent anywhere.</span><span class=\"grow\"></span>\n    <button class=\"btn primary\" id=\"go\">Summarize</button></div>\n  <article id=\"out\" aria-live=\"polite\"></article>\n</main>\n</body>\n</html>\n",
  "style.css": "main { max-width: 680px; margin: 0 auto; padding: 24px; display: grid; gap: 12px; }\ntextarea { min-height: 200px; resize: vertical; }\n#out { white-space: pre-wrap; line-height: 1.55; }\n"
 },
 "contents": "823e2a33c4c6b0d0dcbe4f90937774af417fd46c3513edc37b6dd864b0956340 745 app.js\ne5546f3b0ae6f33a1cd342ecd308f4a031b87525400e9a1dcf1c396195999645 517 doodle.json\nf0b5fa5a758990b980084a711a96f89e10952328bfe98080cdf50ef26b676290 351 icon.svg\ne12537a294e132f14972169918eb9a24a8aaaa73308c6e678c2213014b6b24ef 636 index.html\naee6489d8bff9f2990f514d6c0d6e011ea8891bf007e5bb93391701dbead1e58 185 style.css\n",
 "contentsSha": "6fb2c150269bffffb591a129870e69a53ba2a8241dd996e777345cee84ed99bf",
 "signature": "{\n \"format\": 1,\n \"key\": \"2TZiPI/E+CUoUXBOKYxrT/X75T5OIKt1sw6EbtEQWNE=\",\n \"sig\": \"RH2iXpGLGl219pI7rsyh0q3PHVR5jGGESDzEU+qoIHbbE5b3pxmX1USD4kqw019liTYFLX1H8D6W5JxbDvfWBQ==\"\n}",
 "tamper": {
  "file": "app.js",
  "from": "Plain language.",
  "to": "Plain language!",
  "sha": "3c2f171637d9b1e21439b5cb7883a369f577864c1802b19071a299d9def143cb",
  "size": 745
 }
};
