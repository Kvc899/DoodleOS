"""Themes: an accent colour, a wallpaper and, if its maker added them, app icons. Made here, shared in the store.

A theme can't run anything: the colour is checked so text on it stays readable, the wallpaper has to be a picture, and icons
are only taken as PNG or as SVG without scripts and without anything from outside."""
import base64
import hashlib
import io
import json
import os
import re
import secrets
import shutil
import zipfile
from pathlib import Path

import cloud
import store

ACCENTS = [["#F5E636", "Sunny"], ["#FFC46B", "Apricot"], ["#FFB0A1", "Coral"], ["#F7B3D2", "Blossom"], ["#CDBBFF", "Lilac"], ["#A9CCFF", "Sky"], ["#9BE3D8", "Lagoon"], ["#B9E38D", "Meadow"], ["#E3DCC8", "Sand"]]
INK = "#403A1B"
PICTURE, ICONS = 2_400_000, 1_400_000                   # a bit less than the server takes
hooks = {"apply": lambda: None}

def _dir():
    return store.DATA / "themes"

# ---------------------------------------------------------------- colour
def _light(c):
    v = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(a, b=INK):
    x, y = sorted((_light(a), _light(b)), reverse=True)
    return (x + 0.05) / (y + 0.05)

def accent(c):
    c = str(c or "").strip().upper()
    if not re.fullmatch(r"#[0-9A-F]{6}", c):
        raise ValueError("That isn't a colour.")
    if contrast(c) < 4.5:
        raise ValueError("That colour is too dark: the text on buttons would be hard to read. Pick a lighter one.")
    return c

# ---------------------------------------------------------------- pictures and icons
def kind(b):
    return "png" if b.startswith(b"\x89PNG\r\n\x1a\n") else "jpg" if b[:3] == b"\xff\xd8\xff" else "webp" if b[:4] == b"RIFF" and b[8:12] == b"WEBP" else None

def own_picture(b):
    """The picture somebody chose as their wallpaper, kept in a place of its own so it stays when the original moves."""
    try:
        data = base64.b64decode(str(b.get("data", "")).split(",")[-1], validate=True)
    except ValueError:
        raise ValueError("That isn't a picture.")
    k = kind(data)
    if not k:
        raise ValueError("Use a PNG, JPEG or WebP picture.")
    d = store.HOME / "Pictures" / "Wallpapers"
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"wallpaper-{hashlib.sha256(data).hexdigest()[:8]}.{k}"
    f.write_bytes(data)
    _set(wallpaper=str(f))
    return state()

def safe_svg(b):
    t = b.decode("utf-8", "replace")
    return bool(re.search(r"<svg[\s>]", t)) and not re.search(r"<\s*(script|foreignObject|iframe|image|use[^>]+href\s*=\s*[\"'](?!#)|!ENTITY|!DOCTYPE[^>]*\[)|\son\w+\s*=|javascript:|(href|src)\s*=\s*[\"']\s*(?!#)|@import|url\(\s*[\"']?(?!#)", t, re.I)

def read_icons(data):
    """{name: (kind, bytes)} out of a zip. Files are named like the app: org.gimp.GIMP.svg, chromium.png."""
    if len(data) > ICONS:
        raise ValueError("The icons can be 1.4 MB at most.")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        names = [i for i in z.infolist() if not i.is_dir() and not Path(i.filename).name.startswith(".") and "__MACOSX" not in i.filename]
        if len(names) > 400:
            raise ValueError("That's too many icons: 400 at most.")
        out = {}
        for i in names:
            m = re.fullmatch(r"([A-Za-z0-9][\w.+-]{0,120})\.(svg|png)", Path(i.filename).name)
            if not m or i.file_size > 400_000:
                continue
            b = z.read(i)
            if m[2] == "svg" and safe_svg(b) or m[2] == "png" and kind(b) == "png":
                out[m[1]] = (m[2], b)
    except (zipfile.BadZipFile, RuntimeError, NotImplementedError, OSError):
        raise ValueError("That isn't a zip file with icons.")
    if not out:
        raise ValueError("No icons in there. Put SVG or PNG files in a zip, named like the app: org.gimp.GIMP.svg.")
    return out

def icon(name):
    """The active theme's picture for an app, or None."""
    f = store.get("theme")["icons"]
    if not f or not re.fullmatch(r"[\w.+-]+", str(name)):
        return None
    for e in ("svg", "png"):
        p = _dir() / f / "icons" / f"{name}.{e}"
        if p.is_file():
            return str(p)
    return None

def _put_icons(i, icons):
    d = _dir() / i / "icons"
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    for n, (e, b) in icons.items():
        (d / f"{n}.{e}").write_bytes(b)

def icons_file(b):
    """An icon pack from a file, for trying it out or for a theme of one's own."""
    try:
        data = base64.b64decode(str(b.get("data", "")).split(",")[-1], validate=True)
    except ValueError:
        raise ValueError("That isn't a zip file with icons.")
    icons = read_icons(data)
    _put_icons("own", icons)
    (_dir() / "own" / "icons.zip").write_bytes(data)
    _set(icons="own")
    return {**state(), "said": f"{len(icons)} icons are in use."}

# ---------------------------------------------------------------- using one
def _set(**k):
    look = {x: k[x] for x in ("accent", "wallpaper") if x in k}
    if look:
        store.update("look", look)
    store.update("theme", {"current": k.get("current"), **({"icons": k["icons"]} if "icons" in k else {})})
    hooks["apply"]()

def _id(v):
    if not re.fullmatch(r"[0-9a-f]{16}", str(v or "")):
        raise ValueError("No such theme.")
    return v

def use(b):
    i = _id(b.get("id"))
    t = next((t for t in cloud.call("GET", "/themes", sign=False)["themes"] if t["id"] == i), None)
    if not t:
        raise ValueError("That theme is gone.")
    new = {"accent": accent(t["accent"]), "icons": "", "current": {"id": i, "name": str(t["name"])[:30]}}
    d = _dir() / i
    d.mkdir(parents=True, exist_ok=True)
    if t["wallpaper"]:
        p = cloud.call("GET", f"/themes/{i}/wallpaper", sign=False, raw=True, timeout=60)
        if not kind(p):
            raise ValueError("The theme's picture is damaged.")
        f = d / f"wallpaper.{kind(p)}"
        f.write_bytes(p)
        new["wallpaper"] = str(f)
    if t["icons"]:
        z = cloud.call("GET", f"/themes/{i}/icons", sign=False, raw=True, timeout=60)
        if hashlib.sha256(z).hexdigest() != t["icons"]:
            raise ValueError("The theme's icons are damaged.")
        _put_icons(i, read_icons(z))
        new["icons"] = i
    cur = store.get("theme")
    if not cur.get("before"):                                    # what it looked like before any theme, for "Back to my own"
        lk = store.get("look")
        store.update("theme", {"before": {"accent": lk["accent"], "wallpaper": lk["wallpaper"], "icons": cur["icons"]}})
    _set(**new)
    for old in _dir().iterdir():                                 # only the one in use stays on the disk
        if old.name not in (i, "own"):
            shutil.rmtree(old, ignore_errors=True)
    try:
        cloud.call("POST", f"/themes/{i}/used", {}, sign=False)
    except (cloud.Offline, cloud.Refused):
        pass
    return state()

def back(_b=None):
    old = store.get("theme").get("before") or {"accent": ACCENTS[0][0], "wallpaper": "glow", "icons": ""}
    if str(old["wallpaper"]).startswith("/") and not os.path.isfile(old["wallpaper"]):
        old["wallpaper"] = "glow"
    store.update("theme", {"before": None})
    _set(**old)
    return state()

def pick(b):
    """A colour from Settings › Appearance."""
    _set(accent=accent(b.get("accent")))
    return state()

def no_icons(_b=None):
    _set(icons="")
    return state()

# ---------------------------------------------------------------- sharing one
def _smaller(path):
    """A picture the server takes: at most 2560 wide, as JPEG."""
    data = Path(path).read_bytes()
    if not kind(data):
        raise ValueError("Your wallpaper isn't a PNG, JPEG or WebP picture.")
    if len(data) <= PICTURE and kind(data) != "png":
        return data, kind(data)
    if store.DEV and not shutil.which("gm"):
        if len(data) <= PICTURE:
            return data, kind(data)
        raise ValueError("The picture can be 2.4 MB at most.")
    import gi
    gi.require_version("GdkPixbuf", "2.0")
    from gi.repository import GdkPixbuf
    _f, w, h = GdkPixbuf.Pixbuf.get_file_info(str(path))
    for width, q in ((2560, "86"), (2560, "72"), (1920, "70")):
        pb = GdkPixbuf.Pixbuf.new_from_file_at_scale(str(path), min(width, w), -1, True)
        ok, out = pb.save_to_bufferv("jpeg", ["quality"], [q])
        if ok and len(out) <= PICTURE:
            return bytes(out), "jpg"
    raise ValueError("The picture is too big.")

def share(b):
    """Sends what this computer looks like right now. Others see it after it has been looked at."""
    n = re.sub(r"\s+", " ", str(b.get("name", ""))).strip()
    if not 2 <= len(n) <= 30:
        raise ValueError("Give it a name with 2 to 30 letters.")
    if not cloud.me():
        raise ValueError("Sign in first (Settings › Doodle Account).")
    if store.get("theme").get("current"):
        raise ValueError("This is somebody else's theme. Change the colour or the wallpaper to make your own.")
    lk, parts, edge = store.get("look"), [], "doodle" + secrets.token_hex(12)
    def part(name, data, file=None, mime=None):
        head = f'--{edge}\r\nContent-Disposition: form-data; name="{name}"' + (f'; filename="{file}"\r\nContent-Type: {mime}' if file else "")
        parts.append(head.encode() + b"\r\n\r\n" + data + b"\r\n")
    part("name", n.encode())
    part("accent", accent(lk["accent"]).encode())
    if str(lk["wallpaper"]).startswith("/"):
        data, k = _smaller(lk["wallpaper"])
        part("wallpaper", data, "wallpaper." + k, {"jpg": "image/jpeg"}.get(k, "image/" + k))
    z = _dir() / "own" / "icons.zip"
    if store.get("theme")["icons"] == "own" and z.is_file():
        part("icons", z.read_bytes(), "icons.zip", "application/zip")
    if len(parts) == 2 and lk["accent"] in [a[0] for a in ACCENTS]:
        raise ValueError("Add a wallpaper, icons or a colour of your own first, so there's something new to share.")
    cloud.call("POST", "/themes", b"".join(parts) + f"--{edge}--\r\n".encode(), kind=f"multipart/form-data; boundary={edge}", timeout=120)
    return {"ok": True, "said": "Sent. It shows up in the store when somebody has looked at it."}

# ---------------------------------------------------------------- the store's page
def listing(q):
    if not cloud.server():
        return {"open": False, "themes": [], "user": None, **state()}
    r = cloud.call("GET", "/themes?sort=" + ("new" if q.get("sort") == "new" else "liked"))
    return {"open": True, "themes": [t for t in r["themes"] if re.fullmatch(r"#[0-9A-F]{6}", t["accent"]) and contrast(t["accent"]) >= 4.5], "user": (cloud.me() or {}).get("user"), **state()}

def picture(q):
    b = cloud.call("GET", f"/themes/{_id(q.get('id'))}/wallpaper", sign=False, raw=True, timeout=60)
    if not kind(b):
        raise ValueError("No picture.")
    return b, {"jpg": "image/jpeg"}.get(kind(b), "image/" + kind(b))

def state(_q=None):
    t, lk = store.get("theme"), store.get("look")
    return {"accents": ACCENTS, "accent": lk["accent"], "wallpaper": lk["wallpaper"], "icons": t["icons"], "current": t["current"], "before": bool(t.get("before"))}

GET = {"themes": listing, "themes/mine": lambda q: cloud.call("GET", "/themes/mine")}
POST = {"themes/use": use, "themes/back": back, "themes/accent": pick, "themes/picture": own_picture, "themes/icons": icons_file, "themes/no-icons": no_icons, "themes/share": share,
        "themes/like": lambda b: cloud.call("POST", f"/themes/{_id(b.get('id'))}/like", {"on": bool(b.get("on"))}), "themes/delete": lambda b: cloud.call("DELETE", f"/themes/{_id(b.get('id'))}")}
