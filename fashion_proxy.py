"""Shared tasks and timetable: forwards /api/fashion/* to the fashion reference tool.

The fashion reference tool (Referencetool, Flask on 127.0.0.1:5050) owns the task
list, categories, timetable (commitments) and scheduler. The dashboard reads and
writes them through this proxy, so there is one task list for both apps.

Only the routes below are forwarded. Everything that calls an AI model in the
fashion tool (brief and document parsing, generated task fields, the timetable
model fallback, reference tagging and analysis) is not on the list, and a
timetable import always goes with ?no_model=1. So nothing the dashboard does
through here can reach an AI service.

The Archive and Projects page (fashion/) reads references, projects, folders and
thumbnails, read-only. A search with ?q= is dropped before forwarding: in the
fashion tool it loads the CLIP model, so the page filters by title, tags and
description itself. GET /api/fashion/media/... maps to the tool's /media/...
(image files and thumbnails), which live outside its /api/.

Set FASHION_TOOL_URL to change the address (default http://127.0.0.1:5050).
"""
import json
import os
import re
import urllib.error
import urllib.request

BASE = os.environ.get("FASHION_TOOL_URL", "http://127.0.0.1:5050").rstrip("/")
PREFIX = "/api/fashion/"
ID = r"[A-Za-z0-9_-]+"

ALLOWED = {
    "GET": [r"tasks", rf"tasks/{ID}", r"categories", r"commitments", r"commitments/feed",
            r"schedule", r"schedule/today", r"projects", rf"projects/{ID}/deliverables",
            r"locations", r"recurrence-rules", r"schedule-settings",
            # Archive and Projects page (read-only)
            r"references", rf"projects/{ID}", rf"projects/{ID}/folders", r"folders/rollup",
            r"folders/rollup/[^/]+/references", rf"folders/{ID}/references",
            rf"media/{ID}", rf"media/{ID}/thumb", r"tool",
            # Moodboard (a project's canvas on the steel sheet in the room), read-only
            rf"projects/{ID}/canvas", rf"portfolio/pages/{ID}/thumb"],
    "POST": [r"tasks", r"categories", r"commitments", r"commitments/import", r"schedule/plan",
             rf"tasks/{ID}/(complete|partial|not-completed)"],
    "PUT": [rf"tasks/{ID}", rf"categories/{ID}", rf"commitments/{ID}"],
    "DELETE": [rf"tasks/{ID}", rf"categories/{ID}", rf"commitments/{ID}"],
}


def allowed(method, route):
    return any(re.fullmatch(p, route) for p in ALLOWED.get(method, []))


def cacheable(path):
    """Thumbnails and files: the page adds ?v=<content hash>, so a cached copy is never stale."""
    return path.startswith(PREFIX + "media/") or (path.startswith(PREFIX + "portfolio/pages/") and path.endswith("/thumb"))


def forward(method, path, query, body, content_type):
    """Returns (status, content_type, bytes), or None if the path isn't ours."""
    if not path.startswith(PREFIX):
        return None
    route = path[len(PREFIX):].strip("/")
    if not allowed(method, route):
        return 403, "application/json", b'{"error": "not available from the dashboard"}'
    if method == "GET" and route == "tool":
        # Where the fashion tool runs, for "Open in fashion tool" links.
        return 200, "application/json", json.dumps({"url": BASE}).encode()
    if method == "GET" and route == "references":
        query = "&".join(p for p in query.split("&") if p and not p.lower().startswith("q="))
    if route == "commitments/import":
        # Drop any no_model the caller sent (Flask reads the first one) and force it on.
        keep = [p for p in query.split("&") if p and not p.lower().startswith("no_model")]
        query = "&".join(keep + ["no_model=1"])
    path_out = ("/" if route.startswith("media/") else "/api/") + route
    url = BASE + path_out + ("?" + query if query else "")
    headers = {"Content-Type": content_type} if content_type else {}
    req = urllib.request.Request(url, data=body if method in ("POST", "PUT") else None,
                                 headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.headers.get("Content-Type", "application/json"), r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", "application/json"), e.read()
    except OSError:
        return 502, "application/json", (b'{"error": "The fashion reference tool is not running. '
                                         b'Start it to see tasks and the timetable."}')
