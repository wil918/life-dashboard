#!/usr/bin/env python3
"""Local server for the dashboard.

Run:  python3 server.py          then open http://localhost:8787
Serves this folder, plus one helper endpoint:
  GET /api/frame-check?url=https://example.com
    -> {"embeddable": true|false|null, "reason": "..."}
It reads the site's X-Frame-Options and CSP frame-ancestors headers, which a
browser page cannot see by itself, so the homepage knows which sites to open
in a new tab instead of in the embedded viewer.
Only listens on 127.0.0.1, so nothing outside this computer can reach it.
"""
import hashlib
import json
import os
import re
import signal
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "mail"))
import mailsvc  # noqa: E402  (email digest: /api/mail/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "trackers"))
import mal  # noqa: E402  (MyAnimeList import: /api/mal/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "assistant"))
import assistsvc  # noqa: E402  (local chat assistant: /api/assistant/*)
import fashion_launcher  # noqa: E402  (starts the fashion tool in its light mode)
import fashion_proxy  # noqa: E402  (shared tasks + timetable from the fashion tool: /api/fashion/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "stocks"))
import stocksvc  # noqa: E402  (Markets page prices and news: /api/stocks/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "forge"))
import forgesvc  # noqa: E402  (Forge game: weapon names from the local model, /api/forge/*)
import ibkr  # noqa: E402  (Interactive Brokers positions, read-only: /api/stocks/ibkr*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "sleep"))
import sleepsvc  # noqa: E402  (sleep mode: Spotify, sleep timer, caffeinate, alarm: /api/sleep/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "hifi"))
import hifisvc  # noqa: E402  (hi-fi wall: Spotify now playing and its buttons: /api/hifi/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "fitness"))
import fitnesssvc  # noqa: E402  (food planner: The Gym Group and Cronometer: /api/gymgroup/*, /api/health/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "weather"))
import weathersvc  # noqa: E402  (temperature, feels like and layers: /api/weather)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "explore"))
import exploresvc  # noqa: E402  (Explore: interests, ideas, projects, learning: /api/explore/*)
import phoneideas  # noqa: E402  (ideas noted on the phone: /api/phone/ideas)
import ideavideos  # noqa: E402  (what's in the videos ideas link to: /api/explore/videos/*)
import exploreai  # noqa: E402  (Explore's companion on the local model: /api/explore/ai/*)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "vision"))
import visionsvc  # noqa: E402  (Vision: the ideal-life reel and daily goals: /api/vision/*)

PORT = int(os.environ.get("DASH_PORT", "8787"))
ROOT = os.path.dirname(os.path.abspath(__file__))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36"


def frame_check(url: str) -> dict:
    parts = urllib.parse.urlparse(url)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return {"embeddable": None, "reason": "not an http(s) URL"}
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html"})
    try:
        resp = urllib.request.urlopen(req, timeout=6)
        headers = resp.headers
        resp.close()
    except urllib.error.HTTPError as e:  # error pages still carry the headers
        headers = e.headers
    except Exception as e:  # network error, DNS, timeout
        return {"embeddable": None, "reason": f"could not reach site ({type(e).__name__})"}

    xfo = (headers.get("X-Frame-Options") or "").strip().lower()
    if xfo in ("deny", "sameorigin") or xfo.startswith("allow-from"):
        return {"embeddable": False, "reason": f"X-Frame-Options: {xfo}"}

    for csp in headers.get_all("Content-Security-Policy") or []:
        m = re.search(r"frame-ancestors([^;]*)", csp, re.I)
        if not m:
            continue
        sources = m.group(1).split()
        if "*" in sources or any("localhost" in s or "127.0.0.1" in s for s in sources):
            continue
        listed = " ".join(sources) or "'none'"
        return {"embeddable": False, "reason": "CSP frame-ancestors " + listed}

    return {"embeddable": True, "reason": "no framing restrictions found"}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def _send_json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _mail(self, method):
        parsed = urllib.parse.urlparse(self.path)
        # Only same-origin pages may trigger a sync (blocks other sites' forms).
        if method == "POST" and self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self._send_json(403, {"error": "cross-origin request refused"})
            return True
        body = b""
        if method == "POST" and parsed.path.startswith("/api/mail/"):
            length = int(self.headers.get("Content-Length") or 0)
            if length > 200_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length) if length else b""
        res = mailsvc.handle_api(method, parsed.path, urllib.parse.parse_qs(parsed.query), body)
        if res is None:
            return False
        self._send_json(*res)
        return True

    def _assistant(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith("/api/assistant/"):
            return False
        body = b""
        if method == "POST":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > 4_000_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length)
        if method == "POST" and parsed.path == "/api/assistant/chat":
            # Streamed: one JSON event per line, so the reply appears as it is written.
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()
            self.close_connection = True

            def write(chunk):
                self.wfile.write(chunk)
                self.wfile.flush()
            try:
                assistsvc.chat_stream(body, write)
            except (BrokenPipeError, ConnectionResetError):
                pass   # the page was closed mid-reply
            return True
        self._send_json(*assistsvc.handle_api(method, parsed.path, body))
        return True

    def _forge(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(forgesvc.PREFIX):
            return False
        body = b""
        if method == "POST":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > 20_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length)
        self._send_json(*forgesvc.handle_api(method, parsed.path, body))
        return True

    def _fashion(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(fashion_proxy.PREFIX):
            return False
        if method != "GET" and self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self._send_json(403, {"error": "cross-origin request refused"})
            return True
        body = b""
        if method in ("POST", "PUT"):
            length = int(self.headers.get("Content-Length") or 0)
            if length > 5_000_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length) if length else b""
        status, ctype, data = fashion_proxy.forward(method, parsed.path, parsed.query, body,
                                                    self.headers.get("Content-Type"))
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        cache = "private, max-age=604800" if status == 200 and fashion_proxy.cacheable(parsed.path) else "no-store"
        self.send_header("Cache-Control", cache)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)
        return True

    def _explore(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(exploresvc.PREFIX):
            return False
        body = b""
        if method != "GET":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > 17_000_000:  # an image for a project journal, base64
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length) if length else b""
        if method == "POST" and parsed.path == exploresvc.PREFIX + "ai/chat":
            # Streamed like the assistant: one JSON event per line.
            self.send_response(200)
            self.send_header("Content-Type", "application/x-ndjson")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Accel-Buffering", "no")
            self.end_headers()
            self.close_connection = True

            def write(chunk):
                self.wfile.write(chunk)
                self.wfile.flush()
            try:
                exploreai.chat_stream(body, write)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return True
        status, payload = exploresvc.handle_api(method, parsed.path, body)
        if isinstance(payload, tuple) and payload[0] == "raw":
            self.send_response(status)
            self.send_header("Content-Type", payload[1])
            self.send_header("Content-Length", str(len(payload[2])))
            self.send_header("Cache-Control", "private, max-age=86400")
            self.end_headers()
            self.wfile.write(payload[2])
            return True
        self._send_json(status, payload)
        return True

    # ---------- the phone, through Tailscale ----------
    # `tailscale serve` hands requests from your own devices to this server with a *.ts.net
    # Host. Those reach only the phone page (food and ideas), its files and its routes; everything
    # else (mail, markets, the rest of the dashboard) answers 404 to them.
    # The phone keeps PHONE_FILES to open offline (food/phone-sw.js): a file the page needs goes here.
    PHONE_FILES = ("/food/phone.html", "/food/log.js", "/food/log-ui.js", "/food/log.css", "/food/diary.js", "/food/products.js", "/food/ideas.js", "/food/ideas-ui.js",
                   "/food/scan.js", "/food/phone.webmanifest", "/food/phone-icon-180.png", "/food/phone-icon-512.png",
                   "/vendor/zxing-wasm/es/reader/index.js", "/vendor/zxing-wasm/es/share.js",
                   "/vendor/zxing-wasm/reader/zxing_reader.wasm")
    PHONE_PATHS = {("GET", p) for p in PHONE_FILES} | {
        ("GET", "/food/phone-sw.js"), ("GET", "/api/phone/snapshot"), ("POST", "/api/phone/have"),
        ("GET", "/api/phone/log"), ("POST", "/api/phone/log"),
        ("GET", phoneideas.PATH), ("POST", phoneideas.PATH)}

    def _phone_worker(self):
        """food/phone-sw.js with the files it keeps, and a version that changes when any of them does."""
        h = hashlib.sha256()
        for p in self.PHONE_FILES:
            with open(os.path.join(ROOT, *p.split("/")), "rb") as f:
                h.update(hashlib.sha256(f.read()).digest())
        with open(os.path.join(ROOT, "food", "phone-sw.js"), encoding="utf-8") as f:
            js = f.read().replace("__FILES__", json.dumps(self.PHONE_FILES), 1).replace("__VERSION__", h.hexdigest()[:16], 1)
        body = js.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _phone_host(self):
        for h in ("Host", "X-Forwarded-Host"):
            v = (self.headers.get(h) or "").split(",")[0].strip().split(":")[0].lower()
            if v.endswith(".ts.net"):
                return v
        return ""

    def _from_phone(self):
        # anything Tailscale proxied in counts, whatever Host it kept; a browser on this Mac sends none of these
        return bool(self._phone_host() or self.headers.get("Tailscale-User-Login")
                    or self.headers.get("X-Forwarded-For") or self.headers.get("Forwarded"))

    def _phone_gate(self, method):
        """True when the request was answered here (refused)."""
        if not self._from_phone():
            return False
        path = urllib.parse.urlparse(self.path).path
        if path == "/food/phone" or path == "/food/phone/":
            self.send_response(302)
            self.send_header("Location", "/food/phone.html")
            self.end_headers()
            return True
        if (method, path) not in self.PHONE_PATHS:
            self.send_error(404)
            return True
        if method == "POST":
            host = self._phone_host()
            if self.headers.get("Origin") not in (None, f"https://{host}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > (100_000 if path == phoneideas.PATH else 10_000):  # an idea's write-up can be long
                self._send_json(413, {"error": "too big"})
                return True
            body = self.rfile.read(length) if length else b""
            self._send_json(*(phoneideas if path == phoneideas.PATH else fitnesssvc).handle(method, path, "", body))
            return True
        return False

    def do_HEAD(self):
        if self._phone_gate("HEAD"):
            return
        super().do_HEAD()

    def do_PUT(self):
        if self._phone_gate("PUT"):
            return
        if not (self._fashion("PUT") or self._explore("PUT")):
            self.send_error(404)

    def do_DELETE(self):
        if self._phone_gate("DELETE"):
            return
        if not (self._fashion("DELETE") or self._explore("DELETE")):
            self.send_error(404)

    def _ibkr(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith("/api/stocks/ibkr"):
            return False
        body = b""
        if method == "POST":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > 10_000_000:
                self._send_json(413, {"error": "file too large"})
                return True
            body = self.rfile.read(length) if length else b""
        self._send_json(*(ibkr.handle(method, parsed.path, body) or (404, {"error": "not found"})))
        return True

    def _vision(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(visionsvc.PREFIX):
            return False
        sub = parsed.path[len(visionsvc.PREFIX):]
        if method == "GET" and sub.startswith("media/"):
            parts = [urllib.parse.unquote(x) for x in sub.split("/")[1:]]
            path = visionsvc.media_path(*parts) if len(parts) == 2 else None
            if not path or not os.path.isfile(path):
                self.send_error(404)
                return True
            self._send_file_range(path, visionsvc.TYPES[os.path.splitext(path)[1].lower()])
            return True
        if method == "POST":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if sub == "media":
                q = urllib.parse.parse_qs(parsed.query)
                try:
                    name = visionsvc.save_upload(q.get("chapter", [""])[0], q.get("name", [""])[0], self.rfile, length)
                except ValueError as err:
                    self.close_connection = True  # the unread body would confuse a kept-alive connection
                    self._send_json(400, {"error": str(err)})
                    return True
                self._send_json(200, {"name": name, **visionsvc.state()})
                return True
            if length > 200_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length) if length else b""
            self._send_json(*visionsvc.handle_api(method, parsed.path, body))
            return True
        self._send_json(*visionsvc.handle_api(method, parsed.path))
        return True

    def _send_file_range(self, path, ctype):
        """Send a file, honouring a single "Range: bytes=a-b" (Safari needs it to play video)."""
        size = os.path.getsize(path)
        start, end = 0, size - 1
        m = re.match(r"bytes=(\d*)-(\d*)$", self.headers.get("Range") or "")
        if m and (m.group(1) or m.group(2)):
            if m.group(1):
                start = int(m.group(1))
                end = min(int(m.group(2)), size - 1) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = end - start + 1
                while left:
                    chunk = f.read(min(left, 1 << 20))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _sleep(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(sleepsvc.PREFIX):
            return False
        body = b""
        if method == "POST":
            if self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
                self._send_json(403, {"error": "cross-origin request refused"})
                return True
            length = int(self.headers.get("Content-Length") or 0)
            if length > 20_000:
                self._send_json(413, {"error": "request too large"})
                return True
            body = self.rfile.read(length) if length else b""
        self._send_json(*sleepsvc.handle_api(method, parsed.path, body))
        return True

    def _fitness(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(fitnesssvc.PREFIXES):
            return False
        if method == "POST" and self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self._send_json(403, {"error": "cross-origin request refused"})
            return True
        body = b""
        if method == "POST":
            length = int(self.headers.get("Content-Length") or 0)
            if length > 20_000_000:
                self._send_json(413, {"error": "too big"})
                return True
            body = self.rfile.read(length) if length else b""
        self._send_json(*(phoneideas if parsed.path == phoneideas.PATH else fitnesssvc).handle(method, parsed.path, parsed.query, body))
        return True

    def _hifi(self, method):
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith(hifisvc.PREFIX):
            return False
        if method == "POST" and self.headers.get("Origin") not in (None, f"http://localhost:{PORT}", f"http://127.0.0.1:{PORT}"):
            self._send_json(403, {"error": "cross-origin request refused"})
            return True
        status, ctype, data = hifisvc.handle(method, parsed.path, urllib.parse.parse_qs(parsed.query))
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=86400" if parsed.path.endswith("/art") and status == 200 else "no-store")
        self.end_headers()
        self.wfile.write(data)
        return True

    # The local models at work for you: the idea videos wait for these.
    MODEL_PATHS = ("/api/assistant/", "/api/explore/ai/", "/api/forge/name", "/api/mail/")

    def do_POST(self):
        if self._phone_gate("POST"):
            return
        if self.path.startswith(self.MODEL_PATHS):
            with ideavideos.in_use():
                self._post()
        else:
            self._post()

    def _post(self):
        if self._explore("POST"):
            return
        if self._hifi("POST") or self._fitness("POST"):
            return
        if self._sleep("POST") or self._vision("POST"):
            return
        if self._fashion("POST") or self._ibkr("POST"):
            return
        if self._assistant("POST") or self._forge("POST"):
            return
        if not self._mail("POST"):
            self.send_error(404)

    def do_GET(self):
        if self._phone_gate("GET"):
            return
        if urllib.parse.urlparse(self.path).path == "/food/phone-sw.js":
            self._phone_worker()
            return
        if self._explore("GET"):
            return
        if self._fashion("GET") or self._mail("GET") or self._assistant("GET") or self._forge("GET"):
            return
        parsed = urllib.parse.urlparse(self.path)
        if self._ibkr("GET") or self._sleep("GET") or self._hifi("GET") or self._vision("GET") or self._fitness("GET"):
            return
        if parsed.path.rstrip("/") == weathersvc.PREFIX:
            self._send_json(*weathersvc.handle(parsed.path, urllib.parse.parse_qs(parsed.query)))
            return
        if parsed.path.startswith(stocksvc.PREFIX):
            self._send_json(*stocksvc.handle(parsed.path, urllib.parse.parse_qs(parsed.query)))
            return
        if parsed.path.startswith("/api/mal/"):
            res = mal.handle(parsed.path, urllib.parse.parse_qs(parsed.query), self.headers)
            self._send_json(*(res or (404, {"error": "not found"})))
            return
        # The mail folder holds the cached headers and account list: serve only its page files.
        # Compared on the resolved, lower-cased path, because macOS file names ignore case.
        real = os.path.realpath(self.translate_path(self.path)).lower()
        mail_dir = os.path.realpath(os.path.join(ROOT, "mail")).lower()
        if real.startswith(mail_dir + os.sep) or real == mail_dir:
            allowed = {os.path.join(mail_dir, f) for f in ("index.html", "mail.css", "widget.js", "reader.js", "digest.js", "suggest.js")}
            if real not in allowed and real != mail_dir:
                self.send_error(404)
                return
        # Food planner's outside data (gym login, samples, what you ate): never served as files.
        fit_dir = os.path.realpath(os.path.join(ROOT, "fitness")).lower()
        if real.startswith(fit_dir + os.sep) or real == fit_dir:
            self.send_error(404)
            return
        # Assistant: settings stay private; serve only the page files.
        asst_dir = os.path.realpath(os.path.join(ROOT, "assistant")).lower()
        if real.startswith(asst_dir + os.sep):
            allowed = {os.path.join(asst_dir, f) for f in ("index.html", "panel.css", "panel.js")}
            if real not in allowed:
                self.send_error(404)
                return
        # Markets: the IBKR token and saved positions stay private; serve only the page files.
        stocks_dir = os.path.realpath(os.path.join(ROOT, "stocks")).lower()
        if real.startswith(stocks_dir + os.sep):
            allowed = {os.path.join(stocks_dir, f) for f in ("index.html", "stocks.css", "app.js", "dca.js")}
            if real not in allowed:
                self.send_error(404)
                return
        # Sleep mode: settings and running jobs stay private; serve only the page files.
        sleep_dir = os.path.realpath(os.path.join(ROOT, "sleep")).lower()
        if real.startswith(sleep_dir + os.sep):
            allowed = {os.path.join(sleep_dir, f) for f in ("panel.css", "panel.js")}
            if real not in allowed:
                self.send_error(404)
                return
        # Explore: the database and uploaded images stay private (images go through /api/explore/media).
        explore_data = os.path.realpath(os.path.join(ROOT, "explore", "data")).lower()
        explore_dir = os.path.realpath(os.path.join(ROOT, "explore")).lower()
        if real.startswith((explore_data, os.path.join(explore_dir, ".video-venv"))) or (real.startswith(explore_dir + os.sep) and real.endswith((".py", ".pyc", ".db"))):
            self.send_error(404)
            return
        # Vision: edits, daily entries and media stay private (media goes through /api/vision/media).
        vision_dir = os.path.realpath(os.path.join(ROOT, "vision")).lower()
        if real.startswith(vision_dir + os.sep) and (
                real.startswith(os.path.join(vision_dir, "data")) or real.startswith(os.path.join(vision_dir, "media"))
                or real.endswith((".py", ".pyc"))):
            self.send_error(404)
            return
        if parsed.path == "/api/frame-check":
            url = urllib.parse.parse_qs(parsed.query).get("url", [""])[0]
            body = json.dumps(frame_check(url)).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        if "--quiet" not in sys.argv:
            super().log_message(fmt, *args)


if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    mailsvc.start_background_sync()
    ideavideos.start()
    print(fashion_launcher.start())
    if fitnesssvc.client.connected():
        fitnesssvc.start()  # the gym sampler
    # Closing the Terminal window (SIGHUP) or a kill (SIGTERM) should stop the fashion
    # tool too, so turn both into a normal exit that runs the finally below.
    for sig in (signal.SIGTERM, getattr(signal, "SIGHUP", None)):
        if sig:
            signal.signal(sig, lambda *_: sys.exit(0))
    print(f"Dashboard running at http://localhost:{PORT}  (Ctrl+C to stop)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        fashion_launcher.stop()
