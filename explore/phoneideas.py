"""Ideas noted on the phone page (food/phone.html), kept in Explore's own database.

  GET  /api/phone/ideas   {"ideas": [...], "interests": [...], "projects": [...], "tags": [...]}
  POST /api/phone/ideas   {"op": {"id", "new"?, "at"?, "set"?: {...}, "archive"?, "convert"?, "analyse"?}}

The phone makes an idea's id itself, so it can note things without the Mac and send them
later; sending the same change twice does no harm. Only what the phone page shows leaves here:
no notes, images or project plans. An idea's `video` is what the Mac made of
the video it links to (ideavideos.py); the phone only reads it.
"""
import json
import re

import exploresvc as svc
import ideavideos

PATH = "/api/phone/ideas"
TEXT = ("text", "title", "body", "url")


def snapshot():
    out = {"ideas": svc.rows("SELECT id, text, title, body, url, status, project_id, created_at FROM ideas"
                             " WHERE status <> 'archived' ORDER BY created_at DESC"),
           # `old` ones are only shown on ideas that already have them
           "interests": svc.rows("SELECT id, name, status = 'archived' AS old FROM interests ORDER BY position, created_at"),
           "projects": svc.rows("SELECT id, title AS name, status IN ('completed', 'abandoned') AS old FROM projects"
                                " ORDER BY COALESCE(last_activity_at, created_at) DESC")}
    videos = ideavideos.views()
    tags, links = {}, {"interests": {}, "projects": {}}
    for r in svc.rows("SELECT entity_id, tag FROM tags WHERE entity_type = 'idea' ORDER BY tag"):
        tags.setdefault(r["entity_id"], []).append(r["tag"])
    for other in links:
        jt, a, b = svc.LINKS[("ideas", other)]
        for i, o in svc.link_pairs(jt, a, b):
            links[other].setdefault(i, []).append(o)
    for i in out["ideas"]:
        i.update(tags=tags.get(i["id"], []), interests=links["interests"].get(i["id"], []),
                 projects=links["projects"].get(i["id"], []), video=videos.get(i["id"]))
    out["tags"] = sorted({t.lower(): t for i in out["ideas"] for t in i["tags"]}.values(), key=str.lower)
    return out


def apply(op):
    if not isinstance(op, dict) or not re.fullmatch(r"[0-9a-f]{12}", str(op.get("id"))):
        raise svc.Bad("bad idea id")
    iid, change = op["id"], op.get("set") or {}
    if not isinstance(change, dict):
        raise svc.Bad("bad change")
    fields = {k: change[k] for k in TEXT if k in change}
    if svc.get("ideas", iid):
        if fields:
            svc.update("ideas", iid, fields)
    elif op.get("new"):
        svc.create("ideas", fields, rid=iid)
        at = op.get("at")  # when it was noted, not when the Mac heard of it
        if isinstance(at, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", at) and at < svc.now():
            svc.db().execute("UPDATE ideas SET created_at = ? WHERE id = ?", (at, iid))
    else:
        return {"ok": True, "gone": True}
    for other in ("interests", "projects"):
        if isinstance(change.get(other), list):  # ones deleted on the Mac meanwhile are left out
            svc.set_links("ideas", iid, other, [x for x in change[other] if isinstance(x, str) and svc.get(other, x)])
    if "tags" in change:
        svc.set_tags("ideas", iid, change["tags"])
    idea = svc.get("ideas", iid)
    if op.get("convert") and not (idea["project_id"] and svc.get("projects", idea["project_id"])):
        svc.convert_idea(iid, op["convert"] if isinstance(op["convert"], dict) else {})
    elif op.get("archive"):
        svc.delete("ideas", iid)
    if op.get("analyse") and idea["url"] and svc.get("ideas", iid)["status"] != "archived":
        ideavideos.ask_for(idea)
    return {"ok": True}


def handle(method, path, query="", body=b""):
    with svc._lock:
        try:
            if method == "GET":
                return 200, snapshot()
            data = json.loads(body or b"{}")
            res = apply(data.get("op") if isinstance(data, dict) else None)
            svc.db().commit()
            return 200, res
        except (svc.Bad, ValueError) as e:  # Bad is a ValueError too
            svc.db().rollback()
            return 400, {"error": str(e)}
