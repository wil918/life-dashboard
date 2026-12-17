"""The food planner on the iPhone, through Apple's own apps (they sync over iCloud):

  - the shopping list goes to a Reminders list ("Shopping" by default), one reminder a line;
  - the week goes to a calendar ("Food & gym" by default): gym, cooking, shops, chores and
    lessons as timed events (a cook carries its recipes and amounts), and each day's meals
    as an all-day event.

Everything this writes is tagged, so a resend replaces only its own items: your own
reminders and events are never touched, and ticked-off shopping stays ticked.

Runs JavaScript for Automation through osascript, with the data passed as an argument
(never pasted into the script). The first run asks macOS for permission to use
Reminders and Calendar; allow both.
"""
import json
import re
import subprocess

TAG = "[dashboard food]"

SCRIPT = r"""
function run(argv) {
  const d = JSON.parse(argv[0]);
  const TAG = d.tag, wk = TAG + " " + d.week;
  // "2026-12-17" is midnight here, not in UTC; "2026-12-17T18:00" is already local
  const dt = (v) => v.length === 10 ? new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)) : new Date(v);
  const out = { reminders: 0, events: 0, errors: [] };

  if (d.reminders) {
    try {
      const R = Application("Reminders");
      let list = R.lists.whose({ name: d.listName })();
      list = list.length ? list[0] : (R.lists.push(R.List({ name: d.listName })), R.lists.whose({ name: d.listName })()[0]);
      // replace this planner's open items; ticked ones stay as you left them
      const old = list.reminders.whose({ completed: false })().filter((r) => (r.body() || "").indexOf(TAG) >= 0);
      for (const r of old) R.delete(r);
      for (const x of d.reminders) {
        list.reminders.push(R.Reminder({ name: x.name, body: x.body + "\n" + wk }));
        out.reminders++;
      }
    } catch (e) { out.errors.push("Reminders: " + e.message); }
  }

  if (d.events) {
    try {
      const C = Application("Calendar");
      let cal = C.calendars.whose({ name: d.calendarName })();
      if (!cal.length) {
        try { C.calendars.push(C.Calendar({ name: d.calendarName })); } catch (e) {}
        cal = C.calendars.whose({ name: d.calendarName })();
      }
      if (!cal.length) throw new Error("no calendar called " + d.calendarName + ": make one in the Calendar app (in iCloud, so it reaches the phone)");
      cal = cal[0];
      const from = dt(d.from), to = dt(d.to);
      const old = cal.events.whose({ _and: [{ startDate: { ">=": from } }, { startDate: { "<": to } }] })()
        .filter((e) => (e.description() || "").indexOf(TAG) >= 0);
      for (const e of old) C.delete(e);
      for (const x of d.events) {
        const ev = C.Event({ summary: x.title, startDate: dt(x.start), endDate: dt(x.end), description: (x.notes ? x.notes + "\n\n" : "") + wk, alldayEvent: !!x.allDay });
        cal.events.push(ev);
        out.events++;
      }
    } catch (e) { out.errors.push("Calendar: " + e.message); }
  }
  return JSON.stringify(out);
}
"""

ISO = re.compile(r"^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?)?$")
NAME = re.compile(r"^[^\n\r]{1,60}$")


def _text(v, n):
    return str(v or "").replace("\r", "")[:n]


def clean(data):
    """Check and trim what the page sent. Raises ValueError with a message for the page."""
    week = _text(data.get("week"), 10)
    if not ISO.match(week):
        raise ValueError("week must be a date")
    list_name = _text(data.get("listName") or "Shopping", 60)
    cal_name = _text(data.get("calendarName") or "Food & gym", 60)
    if not NAME.match(list_name) or not NAME.match(cal_name):
        raise ValueError("bad list or calendar name")
    out = {"tag": TAG, "week": week, "listName": list_name, "calendarName": cal_name}
    if data.get("reminders") is not None:
        rs = data["reminders"]
        if not isinstance(rs, list) or len(rs) > 200:
            raise ValueError("too many reminders")
        out["reminders"] = [{"name": _text(r.get("name"), 120), "body": _text(r.get("body"), 400)} for r in rs if r.get("name")]
    if data.get("events") is not None:
        es = data["events"]
        if not isinstance(es, list) or len(es) > 300:
            raise ValueError("too many events")
        for k in ("from", "to"):
            if not ISO.match(str(data.get(k, ""))):
                raise ValueError(f"{k} must be a date")
        out["from"], out["to"] = data["from"], data["to"]
        ev = []
        for e in es:
            if not (ISO.match(str(e.get("start", ""))) and ISO.match(str(e.get("end", "")))):
                continue
            ev.append({"title": _text(e.get("title"), 120), "start": e["start"], "end": e["end"],
                       "notes": _text(e.get("notes"), 4000), "allDay": bool(e.get("allDay"))})
        out["events"] = ev
    return out


def send(data, run=subprocess.run):
    """Send to Reminders and Calendar. Returns (status, payload)."""
    try:
        d = clean(data)
    except ValueError as e:
        return 400, {"error": str(e)}
    try:
        r = run(["osascript", "-l", "JavaScript", "-e", SCRIPT, json.dumps(d)],
                capture_output=True, text=True, timeout=120)
    except FileNotFoundError:
        return 501, {"error": "This only works on the Mac (osascript not found)."}
    except subprocess.TimeoutExpired:
        return 504, {"error": "Reminders or Calendar didn't answer. Check for a permission prompt on the Mac."}
    if r.returncode != 0:
        msg = (r.stderr or "").strip()
        if "-1743" in msg or "not allowed" in msg.lower():
            msg = "macOS hasn't allowed the dashboard to use Reminders and Calendar yet: System Settings > Privacy & Security > Automation."
        return 502, {"error": msg[-300:] or "osascript failed"}
    try:
        res = json.loads((r.stdout or "{}").strip() or "{}")
    except ValueError:
        res = {}
    return 200, res


# ---------- the phone page: a snapshot of the week, and shopping ticks both ways ----------
import datetime
import os
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SNAP = os.path.join(HERE, "phone-snapshot.json")
_lock = threading.Lock()


def _load(path=None):
    try:
        with open(path or SNAP) as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(d, path=None):
    path = path or SNAP
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(d, f)
    os.replace(tmp, path)


def _week_of(day, weeks):
    """The stored week (Sunday start) that holds this ISO day, or None."""
    for k in sorted(weeks, reverse=True):
        if k <= day < _plus(k, 7):
            return k
    return None


def _plus(iso, n):
    return (datetime.date.fromisoformat(iso) + datetime.timedelta(days=n)).isoformat()


def save_snapshot(snap, path=None, today=None):
    """The Mac page's week, for the phone. Ticks are kept apart and laid over it when read."""
    if not isinstance(snap, dict) or not ISO.match(str(snap.get("week", ""))):
        return 400, {"error": "week must be a date"}
    if len(json.dumps(snap)) > 2_000_000:
        return 413, {"error": "too big"}
    today = today or datetime.date.today().isoformat()
    with _lock:
        d = _load(path)
        weeks = d.get("weeks", {})
        weeks[snap["week"]] = snap
        # weeks that ended over a week ago go; then at most 6, the earliest first
        for k in list(weeks):
            if _plus(k, 14) <= today:
                weeks.pop(k)
        for k in sorted(weeks)[6:]:
            weeks.pop(k, None)
        d["weeks"] = weeks
        _save(d, path)
    return 200, {"ok": True}


def get_snapshot(week=None, path=None, today=None):
    """One week for the phone: the one asked for, else the one with today in it."""
    d = _load(path)
    weeks = d.get("weeks", {})
    today = today or datetime.date.today().isoformat()
    w = week if week in weeks else _week_of(today, weeks) or (sorted(weeks)[-1] if weeks else None)
    snap = weeks.get(w)
    if not snap:
        return 404, {"error": "Nothing sent from the Mac yet. Open the food planner there once."}
    snap = json.loads(json.dumps(snap))
    ticks = d.get("ticks", {}).get(w, {})
    for x in snap.get("shopping", []):
        if x.get("key") in ticks:
            x["have"] = bool(ticks[x["key"]]["have"])
    return 200, {**snap, "weeks": sorted(weeks), "today": today}


def set_tick(data, path=None):
    week, key = str(data.get("week", "")), str(data.get("key", ""))[:200]
    if not ISO.match(week) or not key:
        return 400, {"error": "week and key"}
    with _lock:
        d = _load(path)
        d.setdefault("ticks", {}).setdefault(week, {})[key] = {"have": bool(data.get("have")), "at": time.time()}
        for k in sorted(d["ticks"])[:-6]:
            d["ticks"].pop(k, None)
        _save(d, path)
    return 200, {"ok": True}


def get_ticks(week, path=None):
    return 200, {"ticks": {k: v["have"] for k, v in _load(path).get("ticks", {}).get(week, {}).items()}}
