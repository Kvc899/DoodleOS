"""Desktop widgets: weather, calendar, notes, system stats, clock and battery, pinned to the wallpaper.

Weather comes from Open-Meteo (free, no account). It's asked only when there's a weather widget and a place was chosen,
and hears only that place's coordinates, rounded to about a kilometre."""
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request

import store

KINDS = ("clock", "weather", "calendar", "notes", "stats", "battery", "phone")
MAX = 16
_cache = {}
_lock = threading.Lock()
_cpu = [0, 0, 0.0]

def _items():
    return store.get("widgets")["items"]

def act(a, b):
    with _lock:
        items = _items()
        if a == "on":
            store.update("widgets", {"on": bool(b.get("on"))})
        elif a == "add":
            if b.get("kind") not in KINDS:
                raise ValueError("unknown widget")
            if len(items) >= MAX:
                raise ValueError(f"There's room for {MAX} widgets.")
            n = max([int(i["id"]) for i in items] or [0]) + 1
            items.append({"id": n, "kind": b["kind"], "x": _pos(b.get("x"), 0.04), "y": _pos(b.get("y"), 0.10)})
            store.update("widgets", {"items": items, "on": True})
        elif a == "move":
            for i in items:
                if i["id"] == b.get("id"):
                    i["x"], i["y"] = _pos(b.get("x"), i["x"]), _pos(b.get("y"), i["y"])
            store.update("widgets", {"items": items})
        elif a == "remove":
            store.update("widgets", {"items": [i for i in items if i["id"] != b.get("id")]})
            _drop_note(b.get("id"))
        elif a == "note":
            _save_note(int(b["id"]), str(b.get("text", ""))[:20000])
        elif a == "place":
            p = b.get("place")
            if p:
                p = {"name": str(p["name"])[:80], "lat": round(float(p["lat"]), 2), "lon": round(float(p["lon"]), 2)}
            store.update("weather", {"place": p or None})
            _cache.clear()
        elif a == "unit" and b.get("unit") in ("c", "f"):
            store.update("weather", {"unit": b["unit"]})
        else:
            raise ValueError("unknown action")
    store.broadcast({"type": "widgets"})
    return state()

def _pos(v, default):
    try:
        return round(max(0.0, min(float(v), 0.98)), 4)
    except (TypeError, ValueError):
        return default

def _notes_file():
    return store.DATA / "widget-notes.json"

def _notes():
    try:
        return json.loads(_notes_file().read_text())
    except (OSError, ValueError):
        return {}

def _write_notes(n):
    store.DATA.mkdir(parents=True, exist_ok=True)
    tmp = _notes_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(n, ensure_ascii=False))
    os.replace(tmp, _notes_file())

def _save_note(wid, text):
    if any(i["id"] == wid and i["kind"] == "notes" for i in _items()):
        _write_notes({**_notes(), str(wid): text})

def _drop_note(wid):
    n = _notes()
    if n.pop(str(wid), None) is not None:
        _write_notes(n)

def state():
    return {**store.get("widgets"), "notes": _notes(), "weather": store.get("weather"), "kinds": KINDS}

# ---------------------------------------------------------------- weather
def _web(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "DoodleOS"}), timeout=12) as r:
        return json.load(r)

def places(q):
    q = str(q or "").strip()[:80]
    if len(q) < 2:
        return []
    if store.DEV:
        return [{"name": f"{q.title()}, Example", "lat": 41.01, "lon": 28.95}]
    d = _web("https://geocoding-api.open-meteo.com/v1/search?" + urllib.parse.urlencode({"name": q, "count": 6, "format": "json"}))
    return [{"name": ", ".join(x for x in (r.get("name"), r.get("admin1"), r.get("country")) if x), "lat": r["latitude"], "lon": r["longitude"]} for r in d.get("results") or []]

WORDS = {0: "Clear", 1: "Mostly clear", 2: "Some clouds", 3: "Cloudy", 45: "Fog", 48: "Icy fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
         56: "Icy drizzle", 57: "Icy drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Icy rain", 67: "Icy rain", 71: "Light snow", 73: "Snow",
         75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm",
         96: "Thunderstorm, hail", 99: "Thunderstorm, hail"}

def weather():
    w = store.get("weather")
    p = w["place"]
    if not p:
        return {"place": None}
    key, hit = (p["lat"], p["lon"], w["unit"]), None
    with _lock:
        hit = _cache.get(key)
    if hit and time.time() - hit[0] < 900:
        return hit[1]
    if store.DEV:
        return {"place": p["name"], "unit": w["unit"], "now": 14, "text": "Some clouds", "code": 2, "day": True, "high": 16, "low": 8, "at": time.time(),
                "days": [{"day": d, "code": c, "high": h, "low": l} for d, c, h, l in (("2026-12-13", 1, 15, 7), ("2026-12-14", 61, 12, 8), ("2026-12-15", 3, 13, 6))]}
    q = {"latitude": p["lat"], "longitude": p["lon"], "current": "temperature_2m,weather_code,is_day", "daily": "weather_code,temperature_2m_max,temperature_2m_min",
         "forecast_days": 5, "timezone": "auto", "temperature_unit": "fahrenheit" if w["unit"] == "f" else "celsius"}
    try:
        d = _web("https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(q))
    except (OSError, ValueError):
        return {**hit[1], "old": True} if hit else {"place": p["name"], "error": "No weather right now. Check the internet connection."}
    c, day = d["current"], d["daily"]
    out = {"place": p["name"], "unit": w["unit"], "now": round(c["temperature_2m"]), "code": c["weather_code"], "text": WORDS.get(c["weather_code"], ""), "day": bool(c["is_day"]),
           "high": round(day["temperature_2m_max"][0]), "low": round(day["temperature_2m_min"][0]), "at": time.time(),
           "days": [{"day": t, "code": k, "high": round(h), "low": round(l)} for t, k, h, l in
                    list(zip(day["time"], day["weather_code"], day["temperature_2m_max"], day["temperature_2m_min"]))[1:]]}
    with _lock:
        _cache[key] = (time.time(), out)
    return out

# ---------------------------------------------------------------- system stats
def stats():
    if store.DEV:
        return {"cpu": 12, "memory": 46, "memory_used": 7.4e9, "memory_total": 16e9, "disk": 28, "temp": 47}
    try:
        with open("/proc/stat") as f:
            v = [int(x) for x in f.readline().split()[1:9]]
        idle, total = v[3] + v[4], sum(v)
        if total > _cpu[1] + 20:
            _cpu[2] = 100 * (1 - (idle - _cpu[0]) / (total - _cpu[1]))
            _cpu[:2] = [idle, total]
        with open("/proc/meminfo") as f:
            m = {l.split(":")[0]: int(l.split()[1]) * 1024 for l in f if re.match(r"(MemTotal|MemAvailable):", l)}
        s = os.statvfs(store.HOME)
        temp = None
        for i in range(12):
            try:
                kind = open(f"/sys/class/thermal/thermal_zone{i}/type").read().strip()
                t = int(open(f"/sys/class/thermal/thermal_zone{i}/temp").read()) / 1000
            except (OSError, ValueError):
                continue
            if 10 < t < 120 and (temp is None or kind in ("x86_pkg_temp", "cpu-thermal", "cpu_thermal")):
                temp = round(t)
        used = m["MemTotal"] - m["MemAvailable"]
        return {"cpu": round(max(0, min(_cpu[2], 100))), "memory": round(100 * used / m["MemTotal"]), "memory_used": used, "memory_total": m["MemTotal"],
                "disk": round(100 * (1 - s.f_bavail / s.f_blocks)), "temp": temp}
    except (OSError, ValueError, KeyError, ZeroDivisionError):
        return {"cpu": 0, "memory": 0, "disk": 0, "temp": None}

GET = {"widgets": lambda q: state(), "widgets/weather": lambda q: weather(), "widgets/stats": lambda q: stats(), "widgets/places": lambda q: places(q.get("q"))}
POST = {"widgets": lambda b: act(b.get("action", ""), b)}
