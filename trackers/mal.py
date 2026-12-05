"""MyAnimeList list reader for the trackers page (served by ../server.py).

GET /api/mal/list?user=<name>&kind=anime|manga   header X-MAL-CLIENT-ID: <id>
-> {"items": [...]} normalised for trackers/app.js, or {"error": "..."}

Uses MAL's official API v2, which only needs a Client ID to read a public list.
The browser can't call MAL directly (no CORS), so this local server does it.
"""
import json
import re
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.myanimelist.net/v2"
STATUS = {"watching": "active", "reading": "active", "completed": "done", "on_hold": "hold",
          "dropped": "dropped", "plan_to_watch": "plan", "plan_to_read": "plan"}


def _kind(kind, media_type):
    if kind == "anime":
        return "anime"
    if media_type in ("light_novel", "novel"):
        return "book"
    if media_type in ("manhwa", "manhua"):
        return "webtoon"
    return "manga"


def fetch_list(user, kind, client_id, max_pages=20):
    if kind not in ("anime", "manga"):
        return 400, {"error": "kind must be anime or manga"}
    if not re.fullmatch(r"[A-Za-z0-9_-]{2,32}", user or ""):
        return 400, {"error": "that doesn't look like a MyAnimeList username"}
    if not re.fullmatch(r"[A-Za-z0-9]{16,64}", client_id or ""):
        return 400, {"error": "missing or invalid MyAnimeList Client ID"}
    fields = "list_status,media_type," + ("num_episodes" if kind == "anime" else "num_chapters,num_volumes")
    url = f"{API}/users/{urllib.parse.quote(user)}/{kind}list?" + urllib.parse.urlencode(
        {"fields": fields, "limit": 1000, "nsfw": "true"})
    items = []
    for _ in range(max_pages):
        req = urllib.request.Request(url, headers={"X-MAL-CLIENT-ID": client_id})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                page = json.load(r)
        except urllib.error.HTTPError as e:
            msg = {401: "MyAnimeList rejected the Client ID",
                   403: "this list is private, or the Client ID isn't allowed",
                   404: "no MyAnimeList user with that name"}.get(e.code, f"MyAnimeList returned HTTP {e.code}")
            return 502, {"error": msg}
        except Exception as e:
            return 502, {"error": f"couldn't reach MyAnimeList ({type(e).__name__})"}
        for row in page.get("data", []):
            n, ls = row.get("node", {}), row.get("list_status", {})
            if kind == "anime":
                cur, total = ls.get("num_episodes_watched", 0), n.get("num_episodes") or None
            else:
                cur, total = ls.get("num_chapters_read", 0), n.get("num_chapters") or None
            items.append({
                "malId": f"{kind}:{n.get('id')}",
                "title": n.get("title", "?"),
                "kind": _kind(kind, n.get("media_type")),
                "current": cur or 0,
                "total": total,
                "status": STATUS.get(ls.get("status"), "plan"),
                "link": f"https://myanimelist.net/{kind}/{n.get('id')}",
                "image": (n.get("main_picture") or {}).get("medium"),
                "malUpdated": ls.get("updated_at"),
            })
        url = (page.get("paging") or {}).get("next")
        if not url or not url.startswith(API + "/"):
            break
    return 200, {"items": items}


def handle(path, query, headers):
    """Returns (status, payload) for /api/mal/* paths, else None."""
    if path != "/api/mal/list":
        return None
    q = lambda k: (query.get(k) or [""])[0]
    return fetch_list(q("user").strip(), q("kind"), (headers.get("X-MAL-CLIENT-ID") or "").strip())
