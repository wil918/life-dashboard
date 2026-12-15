"""What you actually ate, from Cronometer, for the food and gym planner.

Cronometer doesn't offer a personal API. Two ways in:

1. Apple Health. Cronometer writes your daily totals to Health; the iPhone app
   "Health Auto Export" can save them as JSON to an iCloud Drive folder on a schedule.
   Point the planner at that folder (on this Mac) and new files are read when the page
   asks. Its JSON: {"data": {"metrics": [{"name": "dietary_energy", "units": "kcal",
   "data": [{"date": "2026-12-15 00:00:00 +0000", "qty": 2104}]}, ...]}}
2. Cronometer's own export (Settings > Account > Export Data > Daily Nutrition), a CSV
   with columns like "Date", "Energy (kcal)", "Protein (g)", "Carbs (g)", "Fat (g)",
   "Fiber (g)", loaded on the page.

Daily totals are kept in fitness/nutrition.json (git-ignored). The folder is only read.
"""
import csv
import io
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
STORE = os.path.join(HERE, "nutrition.json")
FIELDS = ("kcal", "protein", "carbs", "fat", "fiber")

# Health Auto Export metric names (snake_case, sometimes with spaces) -> our field
METRICS = {
    "dietary_energy": "kcal", "energy_consumed": "kcal",
    "protein": "protein", "dietary_protein": "protein",
    "carbohydrates": "carbs", "dietary_carbohydrates": "carbs",
    "total_fat": "fat", "dietary_fat_total": "fat", "dietary_fat": "fat",
    "fiber": "fiber", "dietary_fiber": "fiber",
}
# Cronometer CSV headers -> our field (compared lower-cased, from the start)
CSV_COLS = [("energy (kcal)", "kcal"), ("protein (g)", "protein"), ("carbs (g)", "carbs"),
            ("net carbs (g)", None), ("fat (g)", "fat"), ("fiber (g)", "fiber")]


def _read(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f)
    os.replace(tmp, path)


def load(path=STORE):
    d = _read(path, {})
    d.setdefault("days", {})
    d.setdefault("settings", {})
    d.setdefault("seen", {})
    return d


def parse_hae(data):
    """Health Auto Export JSON -> {date: {field: value}}. Energy in kJ is turned into kcal."""
    out = {}
    metrics = ((data or {}).get("data") or {}).get("metrics") or (data or {}).get("metrics") or []
    for m in metrics:
        name = re.sub(r"[\s-]+", "_", str(m.get("name", "")).strip().lower())
        field = METRICS.get(name)
        if not field:
            continue
        units = str(m.get("units", "")).lower()
        for p in m.get("data") or []:
            q = p.get("qty")
            date = str(p.get("date", ""))[:10]
            if not isinstance(q, (int, float)) or not re.fullmatch(r"\d{4}-\d\d-\d\d", date):
                continue
            if field == "kcal" and units == "kj":
                q = q / 4.184
            day = out.setdefault(date, {})
            day[field] = round(day.get(field, 0) + q, 1)  # samples within a day add up
    return out


def parse_cronometer_csv(text):
    """Cronometer's Daily Nutrition export -> {date: {field: value}}."""
    out = {}
    rows = csv.reader(io.StringIO(text.lstrip("﻿")))
    head = next(rows, None)
    if not head:
        return out
    low = [h.strip().lower() for h in head]
    try:
        di = low.index("date") if "date" in low else low.index("day")
    except ValueError:
        return out
    cols = {}
    for i, h in enumerate(low):
        for prefix, field in CSV_COLS:
            if h.startswith(prefix):
                if field and field not in cols.values():
                    cols[i] = field
                break
    for r in rows:
        if len(r) <= di or not re.fullmatch(r"\d{4}-\d\d-\d\d", r[di].strip()):
            continue
        day = {}
        for i, field in cols.items():
            try:
                day[field] = round(float(r[i]), 1)
            except (ValueError, IndexError):
                pass
        if day:
            out[r[di].strip()] = day
    return out


def merge(days, source, path=STORE):
    """Each day's totals replace what was there: an export holds the whole day."""
    d = load(path)
    for date, vals in days.items():
        d["days"][date] = {**{k: v for k, v in vals.items() if k in FIELDS}, "source": source}
    _write(path, d)
    return len(days)


def import_text(text, path=STORE):
    """A pasted or uploaded file: Health Auto Export JSON, or a Cronometer CSV."""
    t = text.strip()
    if t.startswith("{") or t.startswith("["):
        return merge(parse_hae(json.loads(t)), "health", path), "Health Auto Export"
    return merge(parse_cronometer_csv(text), "cronometer", path), "Cronometer CSV"


def scan_folder(path=STORE, limit=400):
    """Read new or changed .json files in the Health Auto Export folder, if one is set."""
    d = load(path)
    folder = os.path.expanduser(d["settings"].get("folder") or "")
    if not folder or not os.path.isdir(folder):
        return 0
    seen, read = d["seen"], 0
    files = []
    for root, _dirs, names in os.walk(folder):
        for n in names:
            if n.lower().endswith(".json"):
                p = os.path.join(root, n)
                try:
                    files.append((os.path.getmtime(p), p))
                except OSError:
                    pass
    for mtime, p in sorted(files)[-limit:]:
        if seen.get(p) == mtime:
            continue
        try:
            with open(p) as f:
                days = parse_hae(json.load(f))
        except (OSError, ValueError):
            continue
        merge(days, "health", path)
        d = load(path)
        d["seen"][p] = mtime
        _write(path, d)
        read += 1
    return read
