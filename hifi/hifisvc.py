"""The hi-fi on the homepage's right wall: what Spotify is playing, and its buttons.

Mac only, through AppleScript. It never starts Spotify: when the app isn't running the
answer is just {"state": "off"}.

  GET  /api/hifi/now                 {state: off|stopped|playing|paused, name, artist, album,
                                      art, duration, position, id}
  POST /api/hifi/playpause|next|previous
  GET  /api/hifi/art?u=<https://i.scdn.co/...>   the cover image, from Spotify's image
                                      host only, so the page can read its colours
"""
import json
import subprocess
import threading
import time
import urllib.parse
import urllib.request

PREFIX = "/api/hifi/"
ART_HOSTS = {"i.scdn.co", "mosaic.scdn.co"}
SEP = "\x1f"  # unit separator: never in a track name

NOW_SCRIPT = f'''
if application "Spotify" is not running then return "off"
tell application "Spotify"
  set pstate to player state as string
  if pstate is "stopped" then return "stopped"
  set t to current track
  set sep to (ASCII character 31)
  return pstate & sep & (name of t) & sep & (artist of t) & sep & (album of t) & sep & (artwork url of t) & sep & ((duration of t) as string) & sep & ((player position) as string) & sep & (id of t)
end tell
'''
COMMANDS = {
    "playpause": 'if application "Spotify" is running then tell application "Spotify" to playpause',
    "next": 'if application "Spotify" is running then tell application "Spotify" to next track',
    "previous": 'if application "Spotify" is running then tell application "Spotify" to previous track',
}


def osascript(script):
    """Run AppleScript; returns (ok, stdout, stderr). Overridden in tests."""
    try:
        r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=6)
    except (FileNotFoundError, subprocess.TimeoutExpired) as e:  # not a Mac, or Spotify hung
        return False, "", type(e).__name__
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()


def _num(s):
    try:
        return float(s.replace(",", "."))  # AppleScript writes decimals in the Mac's locale
    except ValueError:
        return 0.0


def parse_now(out):
    if out in ("off", ""):
        return {"state": "off"}
    if out == "stopped":
        return {"state": "stopped"}
    parts = out.split(SEP)
    if len(parts) < 8:
        return {"state": "off"}
    state, name, artist, album, art, duration, position, tid = parts[:8]
    return {"state": state, "name": name, "artist": artist, "album": album, "art": art,
            "duration": _num(duration) / 1000.0, "position": _num(position), "id": tid}


_cache = {"at": 0.0, "value": None}
_lock = threading.Lock()


def now():
    """The current track, cached for a second so several open pages don't each ask."""
    with _lock:
        if _cache["value"] is not None and time.time() - _cache["at"] < 1.0:
            return _cache["value"]
        ok, out, err = osascript(NOW_SCRIPT)
        if ok:
            value = parse_now(out)
        elif "-1743" in err or "Not authorized" in err:
            value = {"state": "off", "error": "macOS blocked the dashboard from reading Spotify. Allow it in System Settings > Privacy & Security > Automation."}
        else:
            value = {"state": "off", "error": (err or "osascript failed").strip()[:300]}
        _cache.update(at=time.time(), value=value)
        return value


def command(name):
    ok, _, err = osascript(COMMANDS[name])
    with _lock:
        _cache["value"] = None  # read the new state on the next poll
    return (200, {"ok": True}) if ok else (502, {"error": err or "Spotify didn't respond"})


def art(url):
    """Fetch a cover image from Spotify's image host. Returns (status, content_type, bytes)."""
    parts = urllib.parse.urlparse(url or "")
    if parts.scheme != "https" or parts.hostname not in ART_HOSTS:
        return 400, "application/json", b'{"error": "not a Spotify image"}'
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "dashboard"}), timeout=8) as r:
            data = r.read(3_000_000)
            ctype = r.headers.get("Content-Type", "image/jpeg")
    except Exception as e:  # network error
        return 502, "application/json", json.dumps({"error": type(e).__name__}).encode()
    if not ctype.startswith("image/"):
        return 502, "application/json", b'{"error": "not an image"}'
    return 200, ctype, data


def handle(method, path, query):
    """Returns (status, content_type, bytes), or None if the path isn't ours."""
    if not path.startswith(PREFIX):
        return None
    route = path[len(PREFIX):].strip("/")
    if method == "GET" and route == "now":
        return 200, "application/json", json.dumps(now()).encode()
    if method == "GET" and route == "art":
        return art((query.get("u") or [""])[0])
    if method == "POST" and route in COMMANDS:
        status, obj = command(route)
        return status, "application/json", json.dumps(obj).encode()
    return 404, "application/json", b'{"error": "not found"}'
