"""The Gym Group: live headcount at your gym and your visits, for the food and gym planner.

The Gym Group has no public API. This uses the same endpoints as its phone app (served by
Netpulse), the way the open-source Home Assistant integration does
(github.com/codebeetl/ha-the-gym-group). It can stop working if they change the app.

  login         POST https://thegymgroup.netpulse.com/np/exerciser/login  (form: username, password)
                -> {"uuid": ...} and a session cookie
  busyness      GET  /np/thegymgroup/v1.0/exerciser/<uuid>/gym-busyness
                -> {gymLocationName, currentCapacity, currentPercentage, historical, status}
  check-ins     GET  /np/exercisers/<uuid>/check-ins/history?startDate=...&endDate=...
                -> {checkIns: [{checkInDate, timezone, gymLocationName, duration (ms)}]}

The email and password stay on this Mac (fitness/gymgroup.json, git-ignored) and go only
to the Netpulse host. While the dashboard runs, a sample of how full the gym is gets taken
every 15 minutes (fitness/gym-samples.json); a few weeks of them give your gym's own
busy-hours pattern, which the planner then uses instead of a typical gym's.
"""
import http.cookiejar
import json
import os
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "gymgroup.json")
SAMPLES = os.path.join(HERE, "gym-samples.json")
HOST = "thegymgroup.netpulse.com"
APP_VERSION, APP_CODE = "7.10", "130"  # what the Android app sent when the HA integration was written
HEADERS = {
    "accept": "application/json",
    "x-np-api-version": "1.5",
    "user-agent": "okhttp/4.12.0",
    "x-np-app-version": APP_VERSION,
    "x-np-user-agent": ("clientType=MOBILE_DEVICE; devicePlatform=ANDROID; deviceUid=; "
                        f"applicationName=The Gym Group; applicationVersion={APP_VERSION}; "
                        f"applicationVersionCode={APP_CODE}"),
}
SAMPLE_EVERY = 15 * 60
KEEP_DAYS = 120


class AuthError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: the login POST carries the password."""
    def redirect_request(self, *a, **k):
        return None


def _read(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f)
    os.replace(tmp, path)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


class Client:
    def __init__(self, opener=None):
        self.jar = http.cookiejar.CookieJar()
        self.opener = opener or urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar), NoRedirect)
        self.lock = threading.Lock()
        self.user_id = ""
        self.cache = {}  # path -> (time, data)

    # -- settings
    def config(self):
        return _read(CONFIG, {})

    def connected(self):
        c = self.config()
        return bool(c.get("email") and c.get("password"))

    def save_login(self, email, password):
        self.user_id = ""
        self.cache.clear()
        self.jar.clear()
        cfg = {"email": email, "password": password}
        self.login(cfg)  # raises if wrong
        _write(CONFIG, cfg)

    def forget(self):
        self.user_id = ""
        self.cache.clear()
        self.jar.clear()
        try:
            os.remove(CONFIG)
        except OSError:
            pass

    # -- HTTP
    def _open(self, req):
        return self.opener.open(req, timeout=30)

    def login(self, cfg=None):
        cfg = cfg or self.config()
        if not cfg.get("email"):
            raise AuthError("not connected")
        body = urllib.parse.urlencode({"username": cfg["email"], "password": cfg["password"]}).encode()
        req = urllib.request.Request(f"https://{HOST}/np/exerciser/login", data=body, method="POST",
                                     headers={**HEADERS, "content-type": "application/x-www-form-urlencoded"})
        try:
            with self._open(req) as r:
                data = json.loads(r.read().decode() or "{}")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403):
                raise AuthError("The Gym Group didn't accept that email and password.")
            raise
        uid = str((data or {}).get("uuid") or "")
        if not uid:
            raise AuthError("The Gym Group's login answered without a member id.")
        self.user_id = uid

    def _get(self, path, max_age=0):
        hit = self.cache.get(path)
        if hit and time.time() - hit[0] < max_age:
            return hit[1]
        with self.lock:
            if not self.user_id:
                self.login()
            for attempt in (0, 1):
                req = urllib.request.Request(f"https://{HOST}{path.format(uid=self.user_id)}", headers=HEADERS)
                try:
                    with self._open(req) as r:
                        data = json.loads(r.read().decode() or "null")
                    self.cache[path] = (time.time(), data)
                    return data
                except urllib.error.HTTPError as e:
                    if e.code in (401, 403) and attempt == 0:
                        self.login()  # session expired: once more with a fresh login
                        continue
                    raise

    def busyness(self, max_age=240):
        return self._get("/np/thegymgroup/v1.0/exerciser/{uid}/gym-busyness", max_age)

    def visits(self, days=90, max_age=1800):
        end = datetime.now()
        start = end - timedelta(days=days)
        q = urllib.parse.urlencode({"startDate": start.strftime("%Y-%m-%dT%H:%M:%S"), "endDate": end.strftime("%Y-%m-%dT%H:%M:%S")})
        data = self._get("/np/exercisers/{uid}/check-ins/history?" + q, max_age) or {}
        out = []
        for c in data.get("checkIns") or []:
            when = c.get("checkInDate")
            if not when:
                continue
            ms = c.get("duration") or 0
            out.append({"start": when[:19], "minutes": round(ms / 60000) if ms else None, "gym": c.get("gymLocationName")})
        out.sort(key=lambda v: v["start"])
        return out


# ---------- your gym's own pattern ----------
def add_sample(pct, when=None, path=SAMPLES):
    """Keep one reading (0-100) with its time; old ones drop off after KEEP_DAYS."""
    if pct is None:
        return
    when = when or datetime.now()
    s = _read(path, [])
    s.append([when.strftime("%Y-%m-%dT%H:%M"), round(float(pct), 1)])
    cut = (when - timedelta(days=KEEP_DAYS)).strftime("%Y-%m-%dT%H:%M")
    _write(path, [x for x in s if x[0] >= cut])


def historical_samples(payload):
    """Any readings in the API's `historical` list that carry a time and a percentage.
    Its exact shape isn't documented, so this takes what it recognises and skips the rest."""
    out = []
    for h in (payload or {}).get("historical") or []:
        if not isinstance(h, dict):
            continue
        pct = next((h[k] for k in ("percentage", "currentPercentage", "busyness", "value") if isinstance(h.get(k), (int, float))), None)
        t = next((h[k] for k in ("dateTime", "date", "time", "timestamp", "createdAt") if h.get(k) is not None), None)
        if pct is None or t is None:
            continue
        try:
            when = datetime.fromtimestamp(t / 1000 if t > 1e11 else t) if isinstance(t, (int, float)) else datetime.fromisoformat(str(t)[:19])
        except (ValueError, OSError, OverflowError):
            continue
        out.append((when, pct))
    return out


def curve(path=SAMPLES, min_n=3):
    """Average fullness for each day of the week (0 = Sunday, like JavaScript) and hour,
    or None where there are fewer than min_n readings."""
    sums = [[[0.0, 0] for _ in range(24)] for _ in range(7)]
    for t, pct in _read(path, []):
        try:
            d = datetime.fromisoformat(t)
        except ValueError:
            continue
        cell = sums[(d.weekday() + 1) % 7][d.hour]
        cell[0] += pct
        cell[1] += 1
    by_dow = [[round(s / n) if n >= min_n else None for s, n in row] for row in sums]
    count = sum(n for row in sums for _, n in row)
    return {"byDow": by_dow, "samples": count}


class Sampler(threading.Thread):
    """Every 15 minutes from 6:00 to 23:00, while connected: note how full the gym is."""
    daemon = True

    def __init__(self, client):
        super().__init__(name="gym-sampler")
        self.client = client
        self.last_error = None

    def run(self):
        while True:
            now = datetime.now()
            if 6 <= now.hour < 23 and self.client.connected():
                try:
                    b = self.client.busyness(max_age=60)
                    add_sample((b or {}).get("currentPercentage"))
                    self.last_error = None
                except Exception as e:  # network, login: try again next time
                    self.last_error = str(e)
            time.sleep(SAMPLE_EVERY)
