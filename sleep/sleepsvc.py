"""Sleep mode, the Mac side: Spotify, the sleep timer, caffeinate and the alarm.

Routes (hooked into server.py, prefix /api/sleep/):
  GET  status         settings, the running timer and alarm, whether this is a Mac
  GET  monitor        whether an external monitor's speakers can be set over DDC (ddc.py)
  POST settings       {playlist, wake_playlist, minutes, alarm_time, alarm_volume, shuffle, fade}
  POST music          {minutes}  open Spotify, play the sleep playlist, start the timer
  POST music/stop     stop the timer now (pauses Spotify, ends caffeinate)
  POST alarm          {alarms: [{"time": "07:30"} | {"in_hours": 8}, ...]}  replace the alarms
                      ({time: "07:30"} alone still sets one)
  POST alarm/test     a test alarm in one minute, 45 seconds long, no repeats
  GET  wake           whether alarms can wake the Mac from sleep (wake.py) and the one-time setup
  GET  log            the last lines of alarm.log (what each alarm did)
  POST alarm/challenge  a sum to solve: {id, question}
  POST alarm/silence  {challenge, answer}  stops the ringing alarm(s) if the answer is right
  POST alarm/stop     {id?}  (alarms that haven't rung yet only)  cancel one alarm, or with no id every alarm (silences a ringing one)
  POST presets        {preset: {id?, name, playlist, wake_playlist, minutes, alarm_volume, alarms}}
  POST presets/delete {id}
  POST presets/apply  {id}  copy a preset into the current settings

A ringing alarm plays for RING_MINUTES, then rings again every 5 minutes until Stop is
pressed, for up to an hour after the first ring ends (runner.py).

The timer and the alarm each run as a small detached process (runner.py), watched by
`caffeinate -i -w <pid>`, so the Mac does not idle-sleep until they finish. They keep
running if the dashboard server is closed. Settings live in sleep/sleep.json (git-ignored).
"""
import json
import os
import re
import secrets
import signal
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

import ddc
import wake

PREFIX = "/api/sleep/"
HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "sleep.json")
STATE = os.path.join(HERE, "state.json")
RUNNER = os.path.join(HERE, "runner.py")
IS_MAC = sys.platform == "darwin"

DEFAULTS = {
    "playlist": "",          # spotify:playlist:<id>
    "playlist_name": "",
    "wake_playlist": "",     # empty: the alarm plays a system sound instead
    "wake_playlist_name": "",
    "minutes": 30,
    "alarm_time": "07:30",
    "alarm_volume": 100,     # Mac and monitor-speaker volume while the alarm rings, 0-100
    "v": 2,                  # settings version (2: alarms default to full volume)
    "shuffle": True,
    "fade": True,            # lower Spotify's volume over the last minute
    "alarms": [{"time": "07:30"}],   # the alarm list offered at bedtime
    "presets": [],           # [{id, name, playlist, playlist_name, wake_playlist, ..., alarms}]
    "preset": "",            # id of the preset last applied
}
PRESET_KEYS = ("playlist", "playlist_name", "wake_playlist", "wake_playlist_name", "minutes", "alarm_volume", "alarms")
MAX_ALARMS = 8

_SPOTIFY_RE = re.compile(r"(?:spotify:(playlist|album|artist|track):|open\.spotify\.com/(?:intl-[a-z-]+/)?(playlist|album|artist|track)/)([A-Za-z0-9]{10,40})")


def spotify_uri(text):
    """A Spotify link or URI -> 'spotify:<kind>:<id>', or None if it isn't one."""
    m = _SPOTIFY_RE.search(str(text or "").strip())
    if not m:
        return None
    return f"spotify:{m.group(1) or m.group(2)}:{m.group(3)}"


def _oembed_title(uri):
    """Best effort: the playlist's name from Spotify's public oEmbed endpoint."""
    _, kind, ident = uri.split(":")
    url = "https://open.spotify.com/oembed?url=" + urllib.parse.quote(f"https://open.spotify.com/{kind}/{ident}", safe="")
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "dashboard"}), timeout=5) as r:
            return str(json.load(r).get("title") or "")[:120]
    except Exception:
        return ""


def _read(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def load_settings():
    raw = _read(CONFIG, {})
    s = dict(DEFAULTS)
    s.update({k: v for k, v in raw.items() if k in DEFAULTS})
    if raw and raw.get("v", 1) < 2:
        # 2026-12-07: the user asked for alarms at full volume; lift the old 50 default
        s["alarm_volume"] = 100
        for p in s.get("presets", []):
            p["alarm_volume"] = 100
        s["v"] = 2
        _write(CONFIG, s)
    return s


def _alive(pid):
    if not pid:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    # a finished child of this server stays a zombie until it is reaped
    try:
        done, _ = os.waitpid(pid, os.WNOHANG)
        return done == 0
    except ChildProcessError:
        return True


def _kill(pid):
    if not pid:
        return
    try:
        os.killpg(pid, signal.SIGTERM)   # the runner leads its own process group
    except (ProcessLookupError, PermissionError):
        try:
            os.kill(pid, signal.SIGTERM)
        except (ProcessLookupError, PermissionError):
            pass


def load_state():
    st = _read(STATE, {})
    changed = False
    if "alarm" in st:   # one alarm, from the first version
        a = st.pop("alarm")
        a.setdefault("id", "a1")
        st["alarms"] = [a]
        changed = True
    job = st.get("timer")
    if job and not _alive(job.get("pid")):
        st.pop("timer")
        changed = True
    alarms = [a for a in st.get("alarms", []) if _alive(a.get("pid"))]
    if len(alarms) != len(st.get("alarms", [])):
        changed = True
    st["alarms"] = alarms
    if changed:
        _write(STATE, st)
    return st


# ---------- Mac helpers (overridden in tests) ----------

def osascript(script, *args):
    """Run AppleScript with arguments passed as argv, never pasted into the script."""
    return subprocess.run(["osascript", "-e", script, *[str(a) for a in args]],
                          capture_output=True, text=True, timeout=30)


def spawn(argv):
    """Start a detached process in its own process group; returns its pid."""
    p = subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, start_new_session=True, close_fds=True)
    return p.pid


PLAY_SCRIPT = """
on run argv
  set uri to item 1 of argv
  set shuf to (item 2 of argv) is "1"
  if application "Spotify" is not running then
    do shell script "open -g -a Spotify"
    repeat 40 times
      delay 0.25
      if application "Spotify" is running then exit repeat
    end repeat
    delay 2
  end if
  tell application "Spotify"
    set shuffling to shuf
    play track uri
  end tell
  return "ok"
end run
"""


def _start_job(kind, runner_args):
    pid = spawn([sys.executable or "python3", RUNNER, kind, *[str(a) for a in runner_args]])
    caff = spawn(["caffeinate", "-i", "-w", str(pid)])
    return pid, caff


def _stop_job(st, key):
    job = st.pop(key, None)
    if job:
        _kill(job.get("pid"))
        _kill(job.get("caff"))
    return job


def _stop_alarms(st, ident=None, ringing=False):
    """Stop one alarm (by id) or all of them; returns the stopped ones.
    By default only alarms that haven't rung yet; ringing=True stops only ringing ones,
    which the page does after a solved sum (alarm/silence)."""
    keep, gone = [], []
    now = time.time()
    for a in st.get("alarms", []):
        hit = ident in (None, a.get("id")) and ((now >= a["at"]) == ringing)
        (gone if hit else keep).append(a)
    for a in gone:
        _kill(a.get("pid"))
        _kill(a.get("caff"))
        if a.get("wake") and a["wake"] > time.time():
            wake.cancel(a["wake"])
    st["alarms"] = keep
    return gone


def next_alarm(hhmm, now=None):
    m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", str(hhmm or "").strip())
    if not m:
        return None
    now = now or datetime.now()
    at = now.replace(hour=int(m.group(1)), minute=int(m.group(2)), second=0, microsecond=0)
    if at <= now:
        at += timedelta(days=1)
    return at


# ---------- the sum that stops a ringing alarm ----------
CHALLENGES = {}   # id -> (answer, expires)


def new_challenge():
    """Something like 23 × 7 + 48: easy awake, annoying half asleep."""
    rnd = secrets.SystemRandom()
    a, b, c = rnd.randint(12, 29), rnd.randint(3, 9), rnd.randint(11, 89)
    now = time.time()
    for k in [k for k, (_, exp) in CHALLENGES.items() if exp < now]:
        CHALLENGES.pop(k)
    cid = secrets.token_hex(6)
    CHALLENGES[cid] = (a * b + c, now + 15 * 60)
    return {"id": cid, "question": f"{a} × {b} + {c}"}


def check_challenge(cid, answer):
    entry = CHALLENGES.pop(str(cid or ""), None)   # one try per sum
    if not entry or entry[1] < time.time():
        return False
    try:
        return int(str(answer).strip()) == entry[0]
    except ValueError:
        return False


def last_ddc_result():
    """From alarm.log: how many monitors took the volume command at the last alarm, or None."""
    try:
        with open(os.path.join(HERE, "alarm.log")) as f:
            lines = f.read().splitlines()
    except OSError:
        return None
    for line in reversed(lines):
        m = re.search(r"(\d+) monitor\(s\) accepted DDC", line)
        if m:
            return int(m.group(1))
    return None


def clean_alarm(a):
    """One alarm from the page: {"time": "07:30"} or {"in_hours": 8}. None if invalid."""
    if not isinstance(a, dict):
        return None
    if a.get("in_hours") not in (None, ""):
        try:
            h = round(float(a["in_hours"]) * 4) / 4
        except (TypeError, ValueError):
            return None
        return {"in_hours": h} if 0.25 <= h <= 24 else None
    t = next_alarm(a.get("time"))
    return {"time": t.strftime("%H:%M")} if t else None


def clean_alarms(items):
    if not isinstance(items, list) or len(items) > MAX_ALARMS:
        return None
    out = [clean_alarm(a) for a in items]
    return None if any(a is None for a in out) else out


def alarm_when(a, now=None):
    now = now or datetime.now()
    if "in_hours" in a:
        return (now + timedelta(hours=a["in_hours"])).replace(second=0, microsecond=0)
    return next_alarm(a["time"], now)


def _public_state(st):
    out = {"alarms": []}
    if st.get("timer"):
        out["timer"] = {"ends": st["timer"]["ends"], "minutes": st["timer"].get("minutes")}
    now = time.time()
    for a in sorted(st.get("alarms", []), key=lambda a: a["at"]):
        out["alarms"].append({"id": a["id"], "at": a["at"], "time": a.get("time"), "ringing": now >= a["at"],
                              "wakes_mac": bool(a.get("wake"))})
    out["ringing"] = any(a["ringing"] for a in out["alarms"])
    return out


def _playlist_fields(s, data):
    """Validate playlist links in data into s (in place). Returns an error message or None."""
    for key in ("playlist", "wake_playlist"):
        if key in data:
            raw = str(data[key] or "").strip()
            if not raw:
                s[key], s[key + "_name"] = "", ""
                continue
            uri = spotify_uri(raw)
            if not uri:
                return "That doesn't look like a Spotify link. Copy it from Share > Copy link."
            if uri != s.get(key) or not s.get(key + "_name"):
                s[key + "_name"] = _oembed_title(uri)
            s[key] = uri
    return None


def _number_fields(s, data):
    if "minutes" in data:
        try:
            s["minutes"] = max(1, min(600, int(data["minutes"])))
        except (TypeError, ValueError):
            return "minutes must be a number"
    if "alarm_volume" in data:
        try:
            s["alarm_volume"] = max(0, min(100, int(data["alarm_volume"])))
        except (TypeError, ValueError):
            return "alarm_volume must be 0-100"
    if "alarms" in data:
        alarms = clean_alarms(data["alarms"])
        if alarms is None:
            return f"alarms must be up to {MAX_ALARMS} times like 07:30 or hours from now"
        s["alarms"] = alarms
    return None


# ---------- API ----------

def handle_api(method, path, body=b""):
    route = path[len(PREFIX):].strip("/")
    try:
        data = json.loads(body or b"{}") if method == "POST" else {}
    except ValueError:
        return 400, {"error": "bad JSON"}
    if not isinstance(data, dict):
        return 400, {"error": "bad JSON"}

    if method == "GET" and route == "log":
        try:
            with open(os.path.join(HERE, "alarm.log")) as f:
                lines = f.read().splitlines()[-80:]
        except OSError:
            lines = []
        return 200, {"lines": lines}

    if method == "GET" and route == "wake":
        return 200, {"ready": IS_MAC and wake.ready(), "setup": wake.SETUP}

    if method == "GET" and route == "monitor":
        out = ddc.probe() if IS_MAC else {"installed": False}
        # Some monitors take volume commands but can't report their volume back, so the
        # probe alone can't tell. The last alarm's log line says whether the command took.
        out["last_alarm_accepted"] = last_ddc_result()
        return 200, out

    if method == "GET" and route == "status":
        return 200, {"mac": IS_MAC, "settings": load_settings(), **_public_state(load_state())}

    if method != "POST":
        return 404, {"error": "not found"}

    if route == "settings":
        s = load_settings()
        err = _playlist_fields(s, data) or _number_fields(s, data)
        if err:
            return 400, {"error": err}
        if "alarm_time" in data:
            if not next_alarm(data["alarm_time"]):
                return 400, {"error": "alarm time must look like 07:30"}
            s["alarm_time"] = str(data["alarm_time"]).strip().zfill(5)
        for key in ("shuffle", "fade"):
            if key in data:
                s[key] = bool(data[key])
        _write(CONFIG, s)
        return 200, {"settings": s}

    if route == "presets":
        p = data.get("preset")
        if not isinstance(p, dict):
            return 400, {"error": "preset missing"}
        s = load_settings()
        name = str(p.get("name") or "").strip()[:40]
        if not name:
            return 400, {"error": "Give the preset a name."}
        old = next((x for x in s["presets"] if x.get("id") == p.get("id")), None)
        preset = dict(old or {"id": "p" + secrets.token_hex(4), "playlist": "", "playlist_name": "",
                               "wake_playlist": "", "wake_playlist_name": "", "minutes": s["minutes"],
                               "alarm_volume": s["alarm_volume"], "alarms": []})
        preset["name"] = name
        err = _playlist_fields(preset, p) or _number_fields(preset, p)
        if err:
            return 400, {"error": err}
        if old:
            s["presets"] = [preset if x is old else x for x in s["presets"]]
        else:
            if len(s["presets"]) >= 20:
                return 400, {"error": "That's a lot of presets. Delete one first."}
            s["presets"].append(preset)
        _write(CONFIG, s)
        return 200, {"settings": s, "id": preset["id"]}

    if route == "presets/delete":
        s = load_settings()
        s["presets"] = [x for x in s["presets"] if x.get("id") != data.get("id")]
        if s["preset"] == data.get("id"):
            s["preset"] = ""
        _write(CONFIG, s)
        return 200, {"settings": s}

    if route == "presets/apply":
        s = load_settings()
        p = next((x for x in s["presets"] if x.get("id") == data.get("id")), None)
        if not p:
            return 404, {"error": "That preset no longer exists."}
        for key in PRESET_KEYS:
            if key in p:
                s[key] = p[key]
        s["preset"] = p["id"]
        _write(CONFIG, s)
        return 200, {"settings": s}

    if route == "alarm/challenge":
        return 200, new_challenge()

    if not IS_MAC:
        return 501, {"error": "This part of sleep mode only works on the Mac."}

    if route == "music":
        s = load_settings()
        if not s["playlist"]:
            return 400, {"error": "Choose a sleep playlist first."}
        try:
            minutes = max(1, min(600, int(data.get("minutes") or s["minutes"])))
        except (TypeError, ValueError):
            return 400, {"error": "minutes must be a number"}
        r = osascript(PLAY_SCRIPT, s["playlist"], "1" if s["shuffle"] else "0")
        if r.returncode != 0:
            err = (r.stderr or "").strip()
            if "-1743" in err:
                err = "macOS blocked the dashboard from controlling Spotify. Allow it in System Settings > Privacy & Security > Automation."
            return 502, {"error": err or "Spotify didn't start"}
        st = load_state()
        _stop_job(st, "timer")
        ends = time.time() + minutes * 60
        pid, caff = _start_job("timer", [int(ends), "1" if s["fade"] else "0"])
        st["timer"] = {"pid": pid, "caff": caff, "ends": ends, "minutes": minutes}
        _write(STATE, st)
        if minutes != s["minutes"]:
            s["minutes"] = minutes
            _write(CONFIG, s)
        return 200, _public_state(st)

    if route == "music/stop":
        st = load_state()
        if _stop_job(st, "timer"):
            osascript('if application "Spotify" is running then tell application "Spotify" to pause')
        _write(STATE, st)
        return 200, _public_state(st)

    if route == "alarm":
        s = load_settings()
        items = data.get("alarms")
        if items is None:
            items = [{"time": data.get("time") or s["alarm_time"]}]
        alarms = clean_alarms(items)
        if alarms is None:
            return 400, {"error": f"Alarms must be up to {MAX_ALARMS} times like 07:30, or hours from now."}
        st = load_state()
        _stop_alarms(st)
        now = datetime.now()
        for i, a in enumerate(alarms):
            at = alarm_when(a, now)
            pid, caff = _start_job("alarm", [int(at.timestamp()), s["wake_playlist"] or "-", s["alarm_volume"]])
            st["alarms"].append({"id": "a" + secrets.token_hex(4), "pid": pid, "caff": caff,
                                 "at": at.timestamp(), "time": at.strftime("%H:%M"),
                                 "wake": wake.schedule(at.timestamp())})
        _write(STATE, st)
        s["alarms"] = alarms
        if alarms and "time" in alarms[0]:
            s["alarm_time"] = alarms[0]["time"]
        _write(CONFIG, s)
        return 200, _public_state(st)

    if route == "alarm/test":
        # rings in a minute for 45 seconds, once: time to let the display go to sleep first
        s = load_settings()
        st = load_state()
        at = time.time() + 60
        pid, caff = _start_job("alarm", [int(at), s["wake_playlist"] or "-", s["alarm_volume"], 45, 0])
        st["alarms"].append({"id": "a" + secrets.token_hex(4), "pid": pid, "caff": caff, "at": at,
                             "time": datetime.fromtimestamp(at).strftime("%H:%M"), "test": True})
        _write(STATE, st)
        return 200, _public_state(st)

    if route == "alarm/stop":
        # cancels alarms that haven't rung yet; a ringing one needs alarm/silence
        st = load_state()
        _stop_alarms(st, data.get("id"))
        _write(STATE, st)
        return 200, _public_state(st)

    if route == "alarm/silence":
        if not check_challenge(data.get("challenge"), data.get("answer")):
            return 403, {"error": "Not quite. Here's another one.", "challenge": new_challenge()}
        st = load_state()
        gone = _stop_alarms(st, ringing=True)
        if gone and load_settings()["wake_playlist"]:
            osascript('if application "Spotify" is running then tell application "Spotify" to pause')
        _write(STATE, st)
        return 200, _public_state(st)

    return 404, {"error": "not found"}
