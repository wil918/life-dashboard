"""Vision: the distilled ideal life, its reel and the daily goals, the Mac side.

Routes (hooked into server.py, prefix /api/vision/):
  GET  state               the lifestyle (statement, chapters, goals), the media per chapter,
                           today's written goals, the streak and the last entries
  POST content             {statement?, chapters?, goals?}  save edits
  POST content/reset       go back to vision/default.json
  POST settings            {play_bedtime?, play_alarm?}  whether the reel plays by itself
  POST entry               {text}  today's goals, written out (one entry per day, rewritable)
  POST media?chapter=&name=  the raw file as the body: add a picture or clip to a chapter
  POST media/delete        {chapter, name}
  GET  media/<chapter>/<name>  a picture or clip (Range requests, so video can seek)

The defaults are in vision/default.json. Edits, entries and media stay on this Mac in
vision/data/ and vision/media/ (both git-ignored). Media files can also be dropped straight
into vision/media/<chapter id>/.
"""
import json
import os
import re
import tempfile
import time
from datetime import date, timedelta

PREFIX = "/api/vision/"
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT = os.path.join(HERE, "default.json")
DATA = os.path.join(HERE, "data")
CONTENT = os.path.join(DATA, "vision.json")
ENTRIES = os.path.join(DATA, "entries.json")
SETTINGS = os.path.join(DATA, "settings.json")
SETTING_DEFAULTS = {"play_bedtime": True, "play_alarm": True}
MEDIA = os.path.join(HERE, "media")

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
TYPES = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
    ".gif": "image/gif", ".avif": "image/avif",
    ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm",
}
MAX_UPLOAD = 600 * 1024 * 1024
MAX_TEXT = 4000


def _read(path, fallback):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return fallback


def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    os.replace(tmp, path)


def defaults():
    return _read(DEFAULT, {"statement": "", "chapters": [], "goals": []})


def content():
    base = defaults()
    saved = _read(CONTENT, {})
    return {k: saved.get(k, base.get(k)) for k in ("statement", "chapters", "goals")}


def _clean_text(v, limit=MAX_TEXT):
    if not isinstance(v, str):
        raise ValueError("expected text")
    return v.strip()[:limit]


def _clean_chapters(chs):
    if not isinstance(chs, list) or len(chs) > 40:
        raise ValueError("chapters must be a list (40 at most)")
    out, seen = [], set()
    for c in chs:
        if not isinstance(c, dict):
            raise ValueError("bad chapter")
        cid = str(c.get("id") or "").strip().lower()
        if not ID_RE.match(cid) or cid in seen:
            raise ValueError(f"bad or repeated chapter id: {cid!r}")
        seen.add(cid)
        tint = str(c.get("tint") or "#202020")
        if not re.match(r"^#[0-9a-fA-F]{6}$", tint):
            tint = "#202020"
        lines = [_clean_text(x, 400) for x in (c.get("lines") or []) if isinstance(x, str) and x.strip()][:20]
        shots = [_clean_text(x, 200) for x in (c.get("shots") or []) if isinstance(x, str) and x.strip()][:20]
        out.append({"id": cid, "time": _clean_text(c.get("time") or "", 12), "title": _clean_text(c.get("title") or "", 60),
                    "tint": tint, "lines": lines, "shots": shots})
    return out


def save_content(body):
    cur = content()
    if "statement" in body:
        cur["statement"] = _clean_text(body["statement"])
    if "chapters" in body:
        cur["chapters"] = _clean_chapters(body["chapters"])
    if "goals" in body:
        g = body["goals"]
        if not isinstance(g, list) or len(g) > 60:
            raise ValueError("goals must be a list (60 at most)")
        cur["goals"] = [_clean_text(x, 300) for x in g if isinstance(x, str) and x.strip()]
    _write(CONTENT, cur)
    return cur


# ---------- settings (kept apart from the content, so "restore the original text" leaves them) ----------
def settings():
    saved = _read(SETTINGS, {})
    return {k: bool(saved.get(k, v)) if isinstance(saved, dict) else v for k, v in SETTING_DEFAULTS.items()}


def save_settings(body):
    cur = settings()
    for k in SETTING_DEFAULTS:
        if k in body:
            if not isinstance(body[k], bool):
                raise ValueError(f"{k} must be true or false")
            cur[k] = body[k]
    _write(SETTINGS, cur)
    return cur


# ---------- daily entries ----------
def entries():
    e = _read(ENTRIES, {})
    return e if isinstance(e, dict) else {}


def streak(e, today=None):
    """Days in a row with written goals, ending today (or yesterday, if today isn't written yet)."""
    d = today or date.today()
    if d.isoformat() not in e:
        d -= timedelta(days=1)
    n = 0
    while d.isoformat() in e:
        n += 1
        d -= timedelta(days=1)
    return n


def save_entry(text, today=None):
    text = _clean_text(text)
    e = entries()
    key = (today or date.today()).isoformat()
    if text:
        e[key] = {"text": text, "at": int(time.time())}
    else:
        e.pop(key, None)
    _write(ENTRIES, e)
    return e


# ---------- media ----------
def _safe_name(name):
    base = os.path.basename(str(name or "")).strip()
    stem, ext = os.path.splitext(base)
    ext = ext.lower()
    stem = re.sub(r"[^A-Za-z0-9._ -]+", "", stem).strip(" .")[:80]
    if not stem or ext not in TYPES:
        return None
    return stem + ext


def media_path(chapter, name):
    if not ID_RE.match(chapter or ""):
        return None
    safe = _safe_name(name)
    if not safe or safe != name:
        return None
    return os.path.join(MEDIA, chapter, safe)


def media_list(chapters):
    out = {}
    for c in chapters:
        folder = os.path.join(MEDIA, c["id"])
        items = []
        try:
            names = sorted(os.listdir(folder), key=str.lower)
        except OSError:
            names = []
        for n in names:
            ext = os.path.splitext(n)[1].lower()
            if ext not in TYPES or _safe_name(n) != n:
                continue
            items.append({"name": n, "kind": "video" if TYPES[ext].startswith("video") else "image",
                          "url": f"{PREFIX}media/{c['id']}/{n}"})
        out[c["id"]] = items
    return out


def save_upload(chapter, name, stream, length):
    """Write `length` bytes from `stream` into the chapter's folder. Returns the saved name."""
    if not ID_RE.match(chapter or ""):
        raise ValueError("unknown chapter")
    if not any(c["id"] == chapter for c in content()["chapters"]):
        raise ValueError("unknown chapter")
    safe = _safe_name(name)
    if not safe:
        raise ValueError("pictures (jpg, png, webp, gif) or clips (mp4, mov, webm) only")
    if length <= 0 or length > MAX_UPLOAD:
        raise ValueError("file is empty or over 600 MB")
    folder = os.path.join(MEDIA, chapter)
    os.makedirs(folder, exist_ok=True)
    stem, ext = os.path.splitext(safe)
    final, i = safe, 2
    while os.path.exists(os.path.join(folder, final)):
        final = f"{stem} {i}{ext}"
        i += 1
    fd, tmp = tempfile.mkstemp(dir=folder, suffix=".part")
    try:
        with os.fdopen(fd, "wb") as f:
            left = length
            while left:
                chunk = stream.read(min(left, 1 << 20))
                if not chunk:
                    raise ValueError("upload cut short")
                f.write(chunk)
                left -= len(chunk)
        os.replace(tmp, os.path.join(folder, final))
    except BaseException:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise
    return final


def delete_media(chapter, name):
    p = media_path(chapter, name)
    if not p or not os.path.isfile(p):
        raise ValueError("no such file")
    os.remove(p)


# ---------- API ----------
def state():
    c = content()
    e = entries()
    today = date.today().isoformat()
    recent = [{"date": k, "text": e[k]["text"]} for k in sorted(e, reverse=True)[:14]]
    return {**c, "settings": settings(), "media": media_list(c["chapters"]), "today": today,
            "entry": (e.get(today) or {}).get("text", ""), "streak": streak(e), "recent": recent}


def handle_api(method, path, body=b""):
    sub = path[len(PREFIX):]
    try:
        data = json.loads(body or b"{}") if method == "POST" else {}
        if not isinstance(data, dict):
            raise ValueError("expected an object")
        if method == "GET" and sub == "state":
            return 200, state()
        if method == "POST" and sub == "content":
            save_content(data)
            return 200, state()
        if method == "POST" and sub == "content/reset":
            try:
                os.remove(CONTENT)
            except OSError:
                pass
            return 200, state()
        if method == "POST" and sub == "settings":
            save_settings(data)
            return 200, state()
        if method == "POST" and sub == "entry":
            save_entry(data.get("text", ""))
            return 200, state()
        if method == "POST" and sub == "media/delete":
            delete_media(str(data.get("chapter", "")), str(data.get("name", "")))
            return 200, state()
    except ValueError as err:
        return 400, {"error": str(err)}
    return 404, {"error": "not found"}
