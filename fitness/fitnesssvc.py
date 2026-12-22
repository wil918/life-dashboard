"""The planner's outside data: The Gym Group (live headcount, visits, your gym's busy
hours) and Cronometer via Apple Health (what you ate). See gymgroup.py and health.py.

  GET  /api/gymgroup/status    {connected, live?, error?, curve: {byDow, samples}, visits?}
  POST /api/gymgroup/login     {email, password}   checks them with The Gym Group, then keeps them
  POST /api/gymgroup/forget
  GET  /api/health/days        {days: {date: {kcal, protein, carbs, fat, fiber, source}}, folder}
  POST /api/health/import      body: Health Auto Export JSON or a Cronometer CSV
  POST /api/health/settings    {folder}   the Health Auto Export folder in iCloud Drive
  GET/POST /api/phone/snapshot  the week for the phone page;  POST /api/phone/have, GET /api/phone/ticks
  GET/POST /api/phone/log      what was really eaten and cooked (foodlog.py)
  POST /api/phone/send         {week, reminders?, events?, from, to}   to Reminders and Calendar (phonesync.py)
"""
import json
import os
import urllib.error
import urllib.parse

import foodlog
import gymgroup
import health
import phonesync

PREFIXES = ("/api/gymgroup/", "/api/health/", "/api/phone/")
client = gymgroup.Client()
sampler = None


def start():
    """Start the 15-minute gym sampler (once)."""
    global sampler
    if sampler is None:
        sampler = gymgroup.Sampler(client)
        sampler.start()


def _err(e):
    if isinstance(e, gymgroup.AuthError):
        return str(e)
    if isinstance(e, urllib.error.HTTPError):
        return f"The Gym Group answered {e.code}."
    return "Couldn't reach The Gym Group."


def handle(method, path, query, body=b""):
    """Returns (status, payload)."""
    route = path.split("/api/", 1)[1].strip("/")
    try:
        data = json.loads(body or b"{}") if method == "POST" and route != "health/import" else {}
    except ValueError:
        return 400, {"error": "bad JSON"}

    if route == "phone/send" and method == "POST":
        return phonesync.send(data)
    if route == "phone/snapshot":
        if method == "POST":
            return phonesync.save_snapshot(data)
        return phonesync.get_snapshot(urllib.parse.parse_qs(query).get("week", [None])[0])
    if route == "phone/have" and method == "POST":
        return phonesync.set_tick(data)
    if route == "phone/ticks" and method == "GET":
        return phonesync.get_ticks(urllib.parse.parse_qs(query).get("week", [""])[0])

    if route == "phone/log":
        return foodlog.put(data) if method == "POST" else foodlog.get()

    if route == "gymgroup/status" and method == "GET":
        out = {"connected": client.connected(), "curve": gymgroup.curve()}
        if not out["connected"]:
            return 200, out
        try:
            b = client.busyness() or {}
            out["live"] = {"pct": b.get("currentPercentage"), "count": b.get("currentCapacity"),
                           "gym": b.get("gymLocationName"), "status": b.get("status")}
            out["visits"] = client.visits()
        except Exception as e:  # noqa: BLE001  shown on the page, never crashes the server
            out["error"] = _err(e)
        if sampler and sampler.last_error:
            out["samplerError"] = sampler.last_error
        return 200, out

    if route == "gymgroup/login" and method == "POST":
        email, pw = str(data.get("email", "")).strip(), str(data.get("password", ""))
        if not email or not pw:
            return 400, {"error": "Email and password, please."}
        try:
            client.save_login(email, pw)
        except Exception as e:  # noqa: BLE001
            return 400, {"error": _err(e)}
        start()
        return 200, {"connected": True}

    if route == "gymgroup/forget" and method == "POST":
        client.forget()
        return 200, {"connected": False}

    if route == "health/days" and method == "GET":
        read = health.scan_folder()
        d = health.load()
        return 200, {"days": d["days"], "folder": d["settings"].get("folder", ""), "read": read,
                     "folderFound": bool(d["settings"].get("folder")) and os.path.isdir(os.path.expanduser(d["settings"]["folder"]))}

    if route == "health/import" and method == "POST":
        try:
            n, kind = health.import_text(body.decode("utf-8", "replace"))
        except ValueError:
            return 400, {"error": "That isn't a Health Auto Export JSON or a Cronometer CSV."}
        if not n:
            return 400, {"error": "No days with nutrition found in it."}
        return 200, {"days": n, "kind": kind}

    if route == "health/settings" and method == "POST":
        d = health.load()
        d["settings"]["folder"] = str(data.get("folder", "")).strip()
        health._write(health.STORE, d)
        return 200, {"folder": d["settings"]["folder"]}

    return 404, {"error": "not found"}
