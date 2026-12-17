"""Weather for the homepage: the temperature, what it feels like, and how many layers to wear.

Data comes from Open-Meteo (free, no key, no account). The place defaults to London, the
same place the sky in the window follows; put {"name": "...", "lat": .., "lon": ..} in
weather/settings.json to change it.

  GET /api/weather      {place, now: {temp, feels, code, sky, wind, rain_mm, is_day},
                         later: {feels_min, feels_max, rain_chance, until},
                         layers: {count, items, extras, line, why},
                         quick: {same shape, for a few minutes out, from now only}, updated}

Answers are cached for 10 minutes, so the page can ask as often as it likes.
"""
import json
import os
import threading
import time
import urllib.parse
import urllib.request

PREFIX = "/api/weather"
HERE = os.path.dirname(os.path.abspath(__file__))
SETTINGS_PATH = os.path.join(HERE, "settings.json")
DEFAULT_PLACE = {"name": "London", "lat": 51.5072, "lon": -0.1276}
API = "https://api.open-meteo.com/v1/forecast"
CACHE_SECONDS = 600
AHEAD_HOURS = 10  # "later" looks this far ahead: roughly the time you'd be out

# WMO weather codes, as Open-Meteo uses them
SKY = {0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Freezing fog",
       51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle",
       61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
       71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
       80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers",
       95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm"}
WET = {51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99}
SNOW = {71, 73, 75, 77, 85, 86}

_lock = threading.Lock()
_cache = {"at": 0.0, "key": None, "data": None}


def place():
    p = dict(DEFAULT_PLACE)
    try:
        with open(SETTINGS_PATH) as f:
            s = json.load(f)
        if isinstance(s, dict):
            p.update({k: s[k] for k in ("name", "lat", "lon") if k in s})
    except (OSError, ValueError):
        pass
    return p


def fetch_raw(lat, lon):
    """Ask Open-Meteo. Overridden in tests."""
    q = urllib.parse.urlencode({
        "latitude": lat, "longitude": lon, "timezone": "auto", "forecast_hours": AHEAD_HOURS + 1,
        "current": "temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day",
        "hourly": "apparent_temperature,precipitation_probability,weather_code,wind_speed_10m",
    })
    req = urllib.request.Request(f"{API}?{q}", headers={"User-Agent": "life-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=8) as r:
        return json.load(r)


def layers(feels_now, feels_min, wet=False, snow=False, windy=False, swing=0):
    """How many layers, and which. Based on the coldest it will feel while you're out,
    because you can take a layer off but can't put on one you left at home."""
    t = min(feels_now, feels_min)
    if t >= 22:
        count, items, why = 1, ["T-shirt"], "warm"
    elif t >= 17:
        count, items, why = 1, ["T-shirt or shirt"], "mild"
    elif t >= 12:
        count, items, why = 2, ["T-shirt", "light jacket or overshirt"], "cool"
    elif t >= 6:
        count, items, why = 3, ["T-shirt", "knit", "jacket"], "cold"
    elif t >= 0:
        count, items, why = 3, ["T-shirt", "knit", "warm coat"], "very cold"
    else:
        count, items, why = 4, ["thermal base", "T-shirt", "knit", "insulated coat"], "freezing"
    extras = []
    if snow:
        extras.append("waterproof boots")
    if wet and count == 1:
        extras.append("umbrella")
    elif wet:
        outer = {"light jacket or overshirt": "light jacket", "warm coat": "coat"}.get(items[-1], items[-1])
        items[-1] = "waterproof " + outer
    if windy and count >= 2 and not wet:
        extras.append("something windproof on top")
    if t < 4:
        extras.append("scarf and gloves")
    if swing >= 6 and count >= 2:
        extras.append("a top layer you can take off")
    word = {1: "One layer", 2: "Two layers", 3: "Three layers", 4: "Four layers"}[count]
    line = f"{word}: " + ", ".join(items).lower().replace("t-shirt", "T-shirt")
    if extras:
        line += " · " + ", ".join(extras)
    return {"count": count, "items": items, "extras": extras, "line": line, "why": why}


def summarise(raw, name):
    cur = raw.get("current") or {}
    hourly = raw.get("hourly") or {}
    times = hourly.get("time") or []
    now_time = cur.get("time") or ""
    # hourly entries from now on (Open-Meteo times are local ISO strings, so they sort as text)
    idx = [i for i, t in enumerate(times) if t[:13] >= now_time[:13]][:AHEAD_HOURS]

    def col(key):
        vals = hourly.get(key) or []
        return [vals[i] for i in idx if i < len(vals) and vals[i] is not None]

    feels_now = cur.get("apparent_temperature")
    temp = cur.get("temperature_2m")
    if feels_now is None or temp is None:
        raise ValueError("no current weather in the answer")
    feels = col("apparent_temperature") or [feels_now]
    rain = col("precipitation_probability")
    codes = col("weather_code") + [cur.get("weather_code")]
    winds = col("wind_speed_10m") + [cur.get("wind_speed_10m") or 0]
    code = cur.get("weather_code")
    rain_chance = max(rain) if rain else None
    wet = (code in WET) or (rain_chance or 0) >= 50
    snow = any(c in SNOW for c in codes if c is not None)
    windy = max(w for w in winds if w is not None) >= 30
    feels_min, feels_max = min(feels + [feels_now]), max(feels + [feels_now])
    until = times[idx[-1]][11:16] if idx else None
    return {
        "place": name,
        "now": {"temp": round(temp), "feels": round(feels_now), "code": code, "sky": SKY.get(code, ""),
                "wind": round(cur.get("wind_speed_10m") or 0), "rain_mm": cur.get("precipitation") or 0,
                "is_day": bool(cur.get("is_day", 1))},
        "later": {"feels_min": round(feels_min), "feels_max": round(feels_max),
                  "rain_chance": rain_chance, "until": until},
        "layers": layers(feels_now, feels_min, wet=wet, snow=snow, windy=windy, swing=feels_max - feels_min),
        # for a few minutes out of the door (the leaving page's bin run): only how it is right now
        "quick": layers(feels_now, feels_now, wet=code in WET, snow=code in SNOW,
                        windy=(cur.get("wind_speed_10m") or 0) >= 30),
        "updated": now_time,
    }


def current(force=False):
    """(status, body). Cached for CACHE_SECONDS per place."""
    p = place()
    key = (round(float(p["lat"]), 3), round(float(p["lon"]), 3))
    with _lock:
        if not force and _cache["key"] == key and time.time() - _cache["at"] < CACHE_SECONDS:
            return 200, _cache["data"]
    try:
        data = summarise(fetch_raw(*key), p["name"])
    except Exception as e:  # offline, Open-Meteo down, odd answer
        with _lock:
            if _cache["key"] == key and _cache["data"]:  # an older answer beats none
                return 200, dict(_cache["data"], stale=True)
        return 502, {"error": f"weather unavailable ({type(e).__name__})"}
    with _lock:
        _cache.update(at=time.time(), key=key, data=data)
    return 200, data


def handle(path, query):
    if path.rstrip("/") != PREFIX:
        return 404, {"error": "not found"}
    return current(force=bool(query.get("refresh")))
