#!/usr/bin/env python3
"""Puts docs/CODING.md, the beginner's guide, into the developer site's learn.html, so GitHub and the website always say the same.

    website/make-guide.py learn.html SOURCE_URL     (publish-site.sh does this)

It knows the Markdown that the guide uses: headings, paragraphs, lists (also with code inside), tables, code, pictures and links."""
import html
import re
import sys
from pathlib import Path

GUIDE = Path(__file__).resolve().parent.parent / "docs" / "CODING.md"
LABEL = {"sh": "Terminal", "powershell": "PowerShell", "html": "HTML", "css": "CSS", "js": "JavaScript", "json": "doodle.json"}
COPY = ('<button class="copy" aria-label="Copy the code"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/>'
        '<path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button>')
ITEM = re.compile(r"(\d+\. +|\* )")


def slug(text):
    return re.sub(r"[^\w\- ]", "", text.lower()).replace(" ", "-")


class Page:
    def __init__(self, source):
        self.source, self.file = source.rstrip("/"), ""

    def link(self, to):
        if to.startswith("#"):
            return to, ""
        if to.startswith("SDK.md#the-api"):
            to = "/#api"
        elif not to.startswith("http"):
            path, _, part = to.partition("#")
            to = f"{self.source}/blob/main/os/" + (path.removeprefix("../") if path.startswith("../") else "docs/" + path) + (f"#{part}" if part else "")
        return to, ' target="_blank" rel="noopener"'

    def text(self, s):
        """Bold, code, links and keys inside a line."""
        kept = []

        def keep(h):
            kept.append(h)
            return f"\0{len(kept) - 1}\0"

        def a(words, to):
            to, new = self.link(to)
            return keep(f'<a href="{html.escape(to)}"{new}>') + words + keep("</a>")
        s = re.sub(r"`([^`]+)`", lambda m: keep(f"<code>{html.escape(m[1])}</code>"), s)
        s = re.sub(r"</?kbd>", lambda m: keep(m[0]), s)
        s = re.sub(r"<(https?://[^>]+)>", lambda m: a(m[1], m[1]), s)
        s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", lambda m: a(m[1], m[2]), s)
        s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html.escape(s, quote=False))
        return re.sub("\0(\\d+)\0", lambda m: kept[int(m[1])], s)

    def blocks(self, lines):
        out, i = [], 0
        while i < len(lines):
            ln = lines[i]
            if not ln.strip():
                i += 1
            elif ln.startswith("```"):
                end = next(j for j in range(i + 1, len(lines)) if lines[j].startswith("```"))
                label = self.file or LABEL.get(ln[3:].strip(), "")
                out.append(f'<div class="lrn-code"><span>{label}</span><pre>{html.escape(chr(10).join(lines[i + 1:end]))}</pre>{COPY}</div>')
                self.file, i = "", end + 1
            elif m := re.match(r"(#+) (.*)", ln):
                out.append(f"<h{len(m[1])}>{self.text(m[2])}</h{len(m[1])}>")
                i += 1
            elif m := re.fullmatch(r"!\[([^\]]*)\]\(front/([\w.-]+)\)", ln):
                out.append(f'<img src="/img/{m[2]}" alt="{html.escape(m[1])}" width="1188" height="948">')
                i += 1
            elif ln.startswith("|"):
                rows = []
                while i < len(lines) and lines[i].startswith("|"):
                    rows.append([self.text(c.strip()) for c in lines[i].strip().strip("|").split("|")])
                    i += 1
                out.append('<div class="lrn-tbl"><table><thead><tr>' + "".join(f'<th scope="col">{c}</th>' for c in rows[0]) + "</tr></thead><tbody>" +
                           "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows[2:]) + "</tbody></table></div>")
            elif m := ITEM.match(ln):
                tag, first, items = ("ol" if ln[0].isdigit() else "ul"), re.match(r"\d*", ln)[0], []
                while i < len(lines) and (m := ITEM.match(lines[i])):
                    w, item = len(m[1]), [lines[i][len(m[1]):]]
                    i += 1
                    while i < len(lines) and (lines[i].startswith(" " * w) or not lines[i].strip()):
                        item.append(lines[i][w:])
                        i += 1
                    while not item[-1].strip():
                        item.pop()
                    inner = self.blocks(item)
                    items.append("<li>" + (inner[3:-4] if inner.startswith("<p>") and inner.count("<p>") == 1 and inner.endswith("</p>") else inner) + "</li>")
                out.append(f"<{tag}{f' start={chr(34)}{first}{chr(34)}' if tag == 'ol' and first != '1' else ''}>" + "\n".join(items) + f"</{tag}>")
            else:
                para = []
                while i < len(lines) and lines[i].strip() and not re.match(r"```|#+ |\||!\[", lines[i]) and not (para and ITEM.match(lines[i])):
                    para.append(lines[i].strip())
                    i += 1
                if m := re.match(r"\*\*`([\w.]+)`\*\* is ", para[0]):   # "**`app.js`** is what it does:" names the code below it
                    self.file = m[1]
                out.append(f"<p>{self.text(' '.join(para))}</p>")
        return "\n".join(out)


def build(md, source):
    """(the guide's contents, the guide)"""
    page = Page(source)
    head, *parts = re.split(r"^## ", md, flags=re.M)
    title, intro = re.fullmatch(r"# (.*?)\n(.*)", head, re.S).groups()
    intro = re.sub(r"^\* \[.*\n", "", intro, flags=re.M)          # the list of chapters goes beside the guide
    toc, body = [], [f'<span class="eyebrow">Beginner’s guide</span>\n<h1>{page.text(title)}</h1>', page.blocks(intro.split("\n")).replace("<p>", '<p class="lead">', 1)]
    for p in parts:
        name, _, rest = p.partition("\n")
        toc.append(f'<li><a href="#{slug(name)}">{page.text(name)}</a></li>')
        body.append(f'<section id="{slug(name)}">\n<h2>{page.text(name)}</h2>\n{page.blocks(rest.split(chr(10)))}\n</section>')
    return "\n".join(toc), "\n".join(body)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    out = Path(sys.argv[1])
    toc, body = build(GUIDE.read_text(encoding="utf-8"), sys.argv[2])
    out.write_text(out.read_text(encoding="utf-8").replace("<!--toc-->", toc).replace("<!--guide-->", body), encoding="utf-8")
