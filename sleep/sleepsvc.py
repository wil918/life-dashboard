"""Sleep mode, the Mac side: Spotify, the sleep timer, caffeinate and the alarm.

Routes (hooked into server.py, prefix /api/sleep/):
  GET  status         settings, the running timer and alarm, whether this is a Mac
  POST settings       {playlist, wake_playlist, minutes, alarm_time, alarm_volume, shuffle, fade}
  POST music          {minutes}  open Spotify, play the sleep playlist, start the timer
  POST music/stop     stop the timer now (pauses Spotify, ends caffeinate)
  POST alarm          {time: "07:30"}  set the alarm for the next time it is that time
  POST alarm/stop     cancel the alarm, or silence it if it is ringing

The timer and the alarm each run as a small detached process (runner.py), watched by
`caffeinate -i -w <pid>`, so the Mac does not idle-sleep until they finish. They keep
running if the dashboard server is closed. Settings live in sleep/sleep.json (git-ignored).
"""
import json
import os
import re
import signal
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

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
    "alarm_volume": 50,      # Mac output volume while the alarm rings, 0-100
    "shuffle": True,
    "fade": True,            # lower Spotify's volume over the last minute
}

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
    s = dict(DEFAULTS)
    s.update({k: v for k, v in _read(CONFIG, {}).items() if k in DEFAULTS})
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
    for key in ("timer", "alarm"):
        job = st.get(key)
        if job and not _alive(job.get("pid")):
            st.pop(key)
            changed = True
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


def next_alarm(hhmm, now=None):
    m = re.fullmatch(r"([01]?\d|2[0-3]):([0-5]\d)", str(hhmm or "").strip())
    if not m:
        return None
    now = now or datetime.now()
    at = now.replace(hour=int(m.group(1)), minute=int(m.group(2)), second=0, microsecond=0)
    if at <= now:
        at += timedelta(days=1)
    return at


def _public_state(st):
    out = {}
    if st.get("timer"):
        out["timer"] = {"ends": st["timer"]["ends"], "minutes": st["timer"].get("minutes")}
    if st.get("alarm"):
        a = st["alarm"]
        out["alarm"] = {"at": a["at"], "time": a.get("time"), "ringing": time.time() >= a["at"]}
    return out


# ---------- API ----------

def handle_api(method, path, body=b""):
    route = path[len(PREFIX):].strip("/")
    try:
        data = json.loads(body or b"{}") if method == "POST" else {}
    except ValueError:
        return 400, {"error": "bad JSON"}
    if not isinstance(data, dict):
        return 400, {"error": "bad JSON"}

    if method == "GET" and route == "status":
        return 200, {"mac": IS_MAC, "settings": load_settings(), **_public_state(load_state())}

    if method != "POST":
        return 404, {"error": "not found"}

    if route == "settings":
        s = load_settings()
        for key in ("playlist", "wake_playlist"):
            if key in data:
                raw = str(data[key] or "").strip()
                if not raw:
                    s[key], s[key + "_name"] = "", ""
                    continue
                uri = spotify_uri(raw)
                if not uri:
                    return 400, {"error": "That doesn't look like a Spotify link. Copy it from Share > Copy link."}
                if uri != s[key] or not s[key + "_name"]:
                    s[key + "_name"] = _oembed_title(uri)
                s[key] = uri
        if "minutes" in data:
            try:
                s["minutes"] = max(1, min(600, int(data["minutes"])))
            except (TypeError, ValueError):
                return 400, {"error": "minutes must be a number"}
        if "alarm_time" in data:
            if not next_alarm(data["alarm_time"]):
                return 400, {"error": "alarm time must look like 07:30"}
            s["alarm_time"] = str(data["alarm_time"]).strip().zfill(5)
        if "alarm_volume" in data:
            try:
                s["alarm_volume"] = max(0, min(100, int(data["alarm_volume"])))
            except (TypeError, ValueError):
                return 400, {"error": "alarm_volume must be 0-100"}
        for key in ("shuffle", "fade"):
            if key in data:
                s[key] = bool(data[key])
        _write(CONFIG, s)
        return 200, {"settings": s}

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
        hhmm = str(data.get("time") or s["alarm_time"]).strip()
        at = next_alarm(hhmm)
        if not at:
            return 400, {"error": "alarm time must look like 07:30"}
        st = load_state()
        _stop_job(st, "alarm")
        hhmm = at.strftime("%H:%M")
        pid, caff = _start_job("alarm", [int(at.timestamp()), s["wake_playlist"] or "-", s["alarm_volume"]])
        st["alarm"] = {"pid": pid, "caff": caff, "at": at.timestamp(), "time": hhmm}
        _write(STATE, st)
        if hhmm != s["alarm_time"]:
            s["alarm_time"] = hhmm
            _write(CONFIG, s)
        return 200, _public_state(st)

    if route == "alarm/stop":
        st = load_state()
        job = _stop_job(st, "alarm")
        if job and time.time() >= job["at"] and load_settings()["wake_playlist"]:
            osascript('if application "Spotify" is running then tell application "Spotify" to pause')
        _write(STATE, st)
        return 200, _public_state(st)

    return 404, {"error": "not found"}
