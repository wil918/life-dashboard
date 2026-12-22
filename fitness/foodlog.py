"""What was really eaten and cooked, logged on the planner or the phone page.

One small document per thing, the newest version wins, so the phone can log offline and
send it later:

  "2026-12-22:lunch"         {date, slot, state: planned|else|missed, portions?, items?, at}
  "2026-12-22:snack"         {date, slot, items: extra snacks, out: planned snacks not had, at}
  "cook:2026-12-20:<recipe>" {date, r, amounts: {ingredient: qty}, portions, per: macros, at}

Kept in fitness/food-log.json (git-ignored). food/log.js does the sums.
"""
import datetime
import json
import os
import re
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
STORE = os.path.join(HERE, "food-log.json")
ID = re.compile(r"^(\d{4}-\d\d-\d\d:(breakfast|lunch|dinner|snack)|cook:\d{4}-\d\d-\d\d:[\w.-]{1,80})$")
MAX_DOC = 9000
_lock = threading.Lock()


def _load(path):
    try:
        with open(path) as f:
            d = json.load(f)
    except FileNotFoundError:
        return {}
    return d if isinstance(d, dict) else {}


def get(path=None, days=60, today=None):
    """The last `days` days, by id."""
    today = today or datetime.date.today()
    since = (today - datetime.timedelta(days=days)).isoformat()
    with _lock:
        docs = _load(path or STORE)
    return 200, {"docs": {k: v for k, v in docs.items() if v.get("date", "") >= since}}


def put(data, path=None):
    """{"doc": {...}}: stored unless a newer version is already here. Returns the one kept."""
    path = path or STORE
    doc = data.get("doc") if isinstance(data, dict) else None
    if not isinstance(doc, dict) or not ID.match(str(doc.get("id", ""))):
        return 400, {"error": "not a log entry"}
    if not isinstance(doc.get("at"), (int, float)) or isinstance(doc["at"], bool):
        return 400, {"error": "at must be a time"}
    if len(json.dumps(doc)) > MAX_DOC:
        return 413, {"error": "too big"}
    parts = doc["id"].split(":")
    doc = {**doc, "date": parts[1] if parts[0] == "cook" else parts[0]}
    with _lock:
        docs = _load(path)
        old = docs.get(doc["id"])
        if old and old.get("at", 0) > doc["at"]:
            return 200, {"doc": old}
        docs[doc["id"]] = doc
        tmp = path + ".tmp"
        with open(tmp, "w") as f:
            json.dump(docs, f)
        os.replace(tmp, path)
    return 200, {"doc": doc}
