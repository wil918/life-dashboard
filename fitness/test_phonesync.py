"""python3 -m unittest fitness/test_phonesync.py"""
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import unittest
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import foodlog  # noqa: E402
import phonesync  # noqa: E402


def payload(**kw):
    d = {"week": "2026-12-13", "from": "2026-12-13", "to": "2026-12-20", "listName": "Shopping", "calendarName": "Food & gym",
         "reminders": [{"name": "Lidl: 1 × 1 kg brown onions", "body": "Lidl · £0.89"}],
         "events": [{"title": "Gym: Upper A", "start": "2026-12-14T07:00", "end": "2026-12-14T08:20", "notes": "- Bench"},
                    {"title": "Meals: B: Oats", "start": "2026-12-14", "end": "2026-12-15", "allDay": True}]}
    d.update(kw)
    return d


class Send(unittest.TestCase):
    def test_clean_keeps_good_and_tags(self):
        d = phonesync.clean(payload())
        self.assertEqual(d["tag"], phonesync.TAG)
        self.assertEqual(len(d["reminders"]), 1)
        self.assertEqual(len(d["events"]), 2)
        self.assertTrue(d["events"][1]["allDay"])

    def test_clean_refuses_bad(self):
        with self.assertRaises(ValueError):
            phonesync.clean(payload(week="next week"))
        d = phonesync.clean(payload(events=[{"title": "x", "start": "soon", "end": "later"}]))
        self.assertEqual(d["events"], [])
        with self.assertRaises(ValueError):
            phonesync.clean(payload(reminders=[{"name": "x", "body": ""}] * 500))

    def test_left_out_parts_stay_out(self):
        d = phonesync.clean(payload(reminders=None))
        self.assertFalse(d.get("reminders"))

    def test_send_passes_data_as_argument(self):
        seen = {}

        def run(cmd, **kw):
            seen["cmd"] = cmd
            return SimpleNamespace(returncode=0, stdout='{"reminders":1,"events":2,"errors":[]}', stderr="")
        st, res = phonesync.send(payload(), run=run)
        self.assertEqual(st, 200)
        self.assertEqual(res["events"], 2)
        self.assertEqual(seen["cmd"][:4], ["osascript", "-l", "JavaScript", "-e"])
        self.assertEqual(seen["cmd"][4], phonesync.SCRIPT)  # the script never has data pasted in
        self.assertEqual(json.loads(seen["cmd"][5])["week"], "2026-12-13")

    def test_permission_error(self):
        run = lambda cmd, **kw: SimpleNamespace(returncode=1, stdout="", stderr="execution error: Not authorized (-1743)")
        st, res = phonesync.send(payload(), run=run)
        self.assertEqual(st, 502)
        self.assertIn("Automation", res["error"])

    def test_no_osascript(self):
        def run(cmd, **kw):
            raise FileNotFoundError
        self.assertEqual(phonesync.send(payload(), run=run)[0], 501)


SNAP = {"week": "2026-12-13", "preset": "Normal", "days": [], "shopping": [
    {"key": "brown onions|g", "store": "Lidl", "text": "1 × 1 kg brown onions", "price": 0.89, "have": False},
    {"key": "oats|g", "store": "Lidl", "text": "1 × 1 kg oats", "price": 0.75, "have": True}]}


class Snapshot(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(), "snap.json")

    def test_today_picks_its_week_and_ticks_lay_over(self):
        phonesync.save_snapshot(SNAP, self.path, today="2026-12-17")
        phonesync.save_snapshot({**SNAP, "week": "2026-12-20"}, self.path, today="2026-12-17")
        st, s = phonesync.get_snapshot(None, self.path, today="2026-12-17")
        self.assertEqual((st, s["week"]), (200, "2026-12-13"))
        self.assertEqual(s["weeks"], ["2026-12-13", "2026-12-20"])
        phonesync.set_tick({"week": "2026-12-13", "key": "brown onions|g", "have": True}, self.path)
        phonesync.set_tick({"week": "2026-12-13", "key": "oats|g", "have": False}, self.path)
        s = phonesync.get_snapshot(None, self.path, today="2026-12-17")[1]
        self.assertEqual([x["have"] for x in s["shopping"]], [True, False])
        # a resend from the Mac keeps the phone's ticks
        phonesync.save_snapshot(SNAP, self.path, today="2026-12-17")
        s = phonesync.get_snapshot("2026-12-13", self.path)[1]
        self.assertEqual([x["have"] for x in s["shopping"]], [True, False])
        self.assertEqual(phonesync.get_ticks("2026-12-13", self.path)[1]["ticks"], {"brown onions|g": True, "oats|g": False})
        self.assertEqual(phonesync.get_snapshot("2026-12-20", self.path)[1]["week"], "2026-12-20")

    def test_old_weeks_go(self):
        phonesync.save_snapshot({**SNAP, "week": "2026-11-29"}, self.path, today="2026-12-17")
        phonesync.save_snapshot(SNAP, self.path, today="2026-12-17")
        self.assertEqual(phonesync.get_snapshot(None, self.path, today="2026-12-17")[1]["weeks"], ["2026-12-13"])

    def test_nothing_yet(self):
        self.assertEqual(phonesync.get_snapshot(None, self.path)[0], 404)
        self.assertEqual(phonesync.save_snapshot({"week": "x"}, self.path)[0], 400)
        self.assertEqual(phonesync.set_tick({"week": "2026-12-13"}, self.path)[0], 400)


class PhoneGate(unittest.TestCase):
    """Requests that came through Tailscale reach only the phone page and its two routes."""

    @classmethod
    def setUpClass(cls):
        import server
        from http.server import ThreadingHTTPServer
        cls.tmp = os.path.join(tempfile.mkdtemp(), "snap.json")
        cls.old = phonesync.SNAP
        phonesync.SNAP = cls.tmp
        phonesync.save_snapshot({**SNAP, "week": "2026-12-13"})
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        phonesync.SNAP = cls.old

    def req(self, method, path, headers=None, body=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r.status, r.getheader("Location"), data

    TS = {"Host": "mac.tail1234.ts.net"}

    def test_phone_page_and_routes(self):
        self.assertEqual(self.req("GET", "/food/phone", self.TS)[:2], (302, "/food/phone.html"))
        st, _, body = self.req("GET", "/food/phone.html", self.TS)
        self.assertEqual(st, 200)
        self.assertIn(b"Food &amp; gym", body)
        st, _, body = self.req("GET", "/api/phone/snapshot", self.TS)
        self.assertEqual(st, 200, body)
        st, _, body = self.req("POST", "/api/phone/have", {**self.TS, "Origin": "https://mac.tail1234.ts.net", "Content-Type": "application/json"},
                               json.dumps({"week": "2026-12-13", "key": "oats|g", "have": False}))
        self.assertEqual(st, 200, body)

    def test_food_log(self):
        old, foodlog.STORE = foodlog.STORE, os.path.join(tempfile.mkdtemp(), "log.json")
        try:
            for f in ("log.js", "log-ui.js", "log.css"):
                self.assertEqual(self.req("GET", "/food/" + f, self.TS)[0], 200, f)
            doc = {"id": time.strftime("%Y-%m-%d") + ":lunch", "state": "missed", "at": 1}
            self.assertEqual(self.req("POST", "/api/phone/log", self.TS, json.dumps({"doc": doc}))[0], 200)
            self.assertIn(b"missed", self.req("GET", "/api/phone/log", self.TS)[2])
            self.assertEqual(self.req("GET", "/fitness/food-log.json")[0], 404)
        finally:
            foodlog.STORE = old

    def test_ideas(self):
        import exploresvc
        old, tmp = exploresvc.DATA_DIR, tempfile.mkdtemp()
        exploresvc.reset_for_tests(tmp)
        try:
            op = {"id": "0123456789ab", "new": True, "set": {"text": "Wet moulding", "body": "x" * 15000}}
            st, _, body = self.req("POST", "/api/phone/ideas", {**self.TS, "Origin": "https://mac.tail1234.ts.net"}, json.dumps({"op": op}))
            self.assertEqual(st, 200, body)
            self.assertIn(b"Wet moulding", self.req("GET", "/api/phone/ideas", self.TS)[2])
            self.assertIn(b"Wet moulding", self.req("GET", "/api/phone/ideas")[2])
            self.assertEqual(self.req("POST", "/api/phone/ideas", {**self.TS, "Origin": "https://evil.example"}, b"{}")[0], 403)
            self.assertEqual(self.req("GET", "/api/explore/state", self.TS)[0], 404)  # the rest of Explore stays on the Mac
        finally:
            exploresvc.reset_for_tests(old)

    def test_everything_the_page_needs_offline(self):
        import re
        import server
        files = server.Handler.PHONE_FILES
        for f in files:
            self.assertEqual(self.req("GET", f, self.TS)[0], 200, f)
        # every file the page and its scripts name is on the list, or it wouldn't open offline
        for f in files:
            if not f.startswith("/food/") or f.endswith(".png"):
                continue
            with open(os.path.join(server.ROOT, f[1:]), encoding="utf-8") as h:
                text = h.read()
            for ref in re.findall(r"""(?:from |import\(|new URL\()"(\.[^"]+)"|(?:href|src)=?:? ?"([\w.-]+)\"""", text):
                path = os.path.normpath(os.path.join("/food", ref[0] or ref[1]))
                self.assertIn(path, files, f"{f} uses it")
        st, _, js = self.req("GET", "/food/phone-sw.js", self.TS)
        self.assertEqual(st, 200)
        self.assertNotIn(b"__FILES__", js)
        self.assertRegex(js.decode(), r'food-phone-[0-9a-f]{16}"')
        self.assertIn(json.dumps(files).encode(), js)

    def test_rest_of_dashboard_is_closed(self):
        for method, path in [("GET", "/"), ("GET", "/index.html"), ("GET", "/food/"), ("GET", "/api/mail/digest"),
                             ("GET", "/api/phone/ticks?week=2026-12-13"), ("POST", "/api/phone/send"), ("POST", "/api/phone/snapshot"),
                             ("GET", "/food/../server.py"), ("GET", "/food/app.js"), ("GET", "/vendor/three/three.module.js"), ("HEAD", "/"), ("DELETE", "/api/fashion/tasks/1"), ("GET", "/api/gymgroup/status")]:
            st = self.req(method, path, self.TS, b"{}" if method == "POST" else None)[0]
            self.assertEqual(st, 404, f"{method} {path}")

    def test_forwarded_without_ts_host_is_still_the_phone(self):
        self.assertEqual(self.req("GET", "/", {"X-Forwarded-For": "100.101.102.103"})[0], 404)
        self.assertEqual(self.req("GET", "/", {"Tailscale-User-Login": "me@example.com"})[0], 404)

    def test_cross_origin_post_refused(self):
        st = self.req("POST", "/api/phone/have", {**self.TS, "Origin": "https://evil.example"}, b"{}")[0]
        self.assertEqual(st, 403)

    def test_mac_still_has_everything(self):
        self.assertEqual(self.req("GET", "/food/index.html")[0], 200)


if __name__ == "__main__":
    unittest.main()
