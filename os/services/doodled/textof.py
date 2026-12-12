"""The words inside a file, for file search and for the AI ("what does my lease say about pets?").

Reads text files, PDF, Word, LibreOffice, PowerPoint and Excel. Everything is capped (size, length, time), because
these are the person's files and one of them may be broken or made to be huge when unpacked."""
import os
import re
import subprocess
import zipfile
from html import unescape
from pathlib import Path

PLAIN = {".txt", ".md", ".markdown", ".rst", ".org", ".tex", ".csv", ".tsv", ".log", ".json", ".yaml", ".yml", ".toml", ".ini", ".conf", ".cfg", ".xml", ".srt", ".vtt",
         ".py", ".js", ".ts", ".jsx", ".tsx", ".java", ".c", ".h", ".cpp", ".hpp", ".cs", ".go", ".rs", ".rb", ".php", ".sh", ".sql", ".css", ".swift", ".kt", ".lua", ".r", ".bib", ".ics", ".vcf", ".eml"}
MARKUP = {".html", ".htm", ".xhtml", ".svg"}
PACKED = {".docx": r"word/(document|footnotes|endnotes|header\d*|footer\d*)\.xml", ".odt": r"content\.xml", ".ods": r"content\.xml", ".odp": r"content\.xml",
          ".pptx": r"ppt/(slides|notesSlides)/[^/]+\.xml", ".xlsx": r"xl/(sharedStrings|worksheets/[^/]+)\.xml", ".epub": r".*\.x?html?"}
KINDS = PLAIN | MARKUP | set(PACKED) | {".pdf", ".rtf"}
BIGGEST = 60_000_000

def can(path):
    return os.path.splitext(path)[1].lower() in KINDS

def _clean(s):
    s = re.sub(r"[ \t\xa0]+", " ", s.replace("\r", "\n"))
    return re.sub(r"\s*\n\s*\n\s*", "\n\n", s).strip()

def _tags(s, sheet=False):
    s = re.sub(r"(?is)<(script|style|head)\b.*?</\1>", " ", s)
    s = re.sub(r"(?i)</(w:p|text:p|text:h|a:p|p|div|li|h\d|tr|row|si|table:table-row)>|<(br|w:br)\b[^>]*>", "\n", s)
    s = re.sub(r"(?i)<(w:tab|text:tab)\b[^>]*>|</(td|th|c|table:table-cell)>", "\t", s)
    return unescape(re.sub(r"<[^>]*>", "", s))

def text(path, limit=200_000):
    """The text of a file, at most `limit` letters; "" when there's none or it can't be read."""
    p = Path(path)
    ext = p.suffix.lower()
    try:
        size = p.stat().st_size
        if not p.is_file() or size == 0 or size > BIGGEST:
            return ""
        if ext in PLAIN or ext in MARKUP:
            with open(p, "rb") as f:
                raw = f.read(limit * 4)
            if b"\0" in raw[:4000] and not raw.startswith((b"\xff\xfe", b"\xfe\xff")):
                return ""
            s = raw.decode("utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8", errors="replace")
            return _clean(_tags(s) if ext in MARKUP else s)[:limit]
        if ext == ".pdf":
            r = subprocess.run(["pdftotext", "-q", "-l", "400", "-enc", "UTF-8", str(p), "-"], capture_output=True, timeout=40)
            return _clean(r.stdout[:limit * 4].decode("utf-8", errors="replace"))[:limit]
        if ext == ".rtf":
            with open(p, "rb") as f:
                s = f.read(limit * 6).decode("latin-1")
            s = re.sub(r"\{\\(?:fonttbl|colortbl|stylesheet|info|pict|\*)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}", "", s)
            s = re.sub(r"\\'([0-9a-fA-F]{2})", lambda m: bytes.fromhex(m.group(1)).decode("cp1252", "replace"), s)
            s = re.sub(r"\\(par|line)\b ?", "\n", s)
            return _clean(re.sub(r"\\[a-zA-Z]+-?\d* ?|[{}]", "", s))[:limit]
        if ext in PACKED:
            out, left = [], limit * 12            # how much may be unpacked in all
            with zipfile.ZipFile(p) as z:
                names = [n for n in z.namelist() if re.fullmatch(PACKED[ext], n)]
                names.sort(key=lambda n: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", n)])
                for n in names[:400]:
                    if left <= 0:
                        break
                    with z.open(n) as f:
                        raw = f.read(left)
                    left -= len(raw)
                    out.append(_tags(raw.decode("utf-8", errors="replace")))
            return _clean("\n".join(out))[:limit]
    except (OSError, zipfile.BadZipFile, subprocess.TimeoutExpired, NotImplementedError, RuntimeError, ValueError, EOFError):
        pass
    return ""
