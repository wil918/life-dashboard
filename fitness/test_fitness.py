"""python3 -m unittest fitness/test_fitness.py"""
import io
import json
import os
import sys
import tempfile
import time
import unittest
import urllib.error
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fitnesssvc  # noqa: E402
import gymgroup  # noqa: E402
import health  # noqa: E402

HAE = {"data": {"metrics": [
    {"name": "dietary_energy", "units": "kJ", "data": [{"date": "2026-12-14 00:00:00 +0000", "qty": 8368}]},
    {"name": "protein", "units": "g", "data": [{"date": "2026-12-14 00:00:00 +0000", "qty": 120}, {"date": "2026-12-14 12:00:00 +0000", "qty": 50}]},
    {"name": "Total Fat", "units": "g", "data": [{"date": "2026-12-15 00:00:00 +0000", "qty": 70}]},
    {"name": "step_count", "units": "count", "data": [{"date": "2026-12-14 00:00:00 +0000", "qty": 9000}]},
]}}
CSV = '﻿Date,Energy (kcal),Alcohol (g),Protein (g),Carbs (g),Net Carbs (g),Fat (g),Fiber (g),Completed\n2026-12-13,2650.4,0,171.2,301,270,80.5,31.2,true\n2026-12-14,,0,10,,,,,false\n'


class Health(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.store = os.path.join(self.tmp, "n.json")

    def test_hae(self):
        d = health.parse_hae(HAE)
        self.assertEqual(d["2026-12-14"]["kcal"], 2000.0)  # kJ -> kcal
        self.assertEqual(d["2026-12-14"]["protein"], 170)  # samples in a day add up
        self.assertEqual(d["2026-12-15"]["fat"], 70)
        self.assertNotIn("steps", d["2026-12-14"])

    def test_csv(self):
        d = health.parse_cronometer_csv(CSV)
        self.assertEqual(d["2026-12-13"], {"kcal": 2650.4, "protein": 171.2, "carbs": 301.0, "fat": 80.5, "fiber": 31.2})
        self.assertEqual(d["2026-12-14"], {"protein": 10.0})

    def test_import_and_folder(self):
        n, kind = health.import_text(CSV, self.store)
        self.assertEqual((n, kind), (2, "Cronometer CSV"))
        folder = os.path.join(self.tmp, "HealthExport", "2026")
        os.makedirs(folder)
        with open(os.path.join(folder, "a.json"), "w") as f:
            json.dump(HAE, f)
        d = health.load(self.store)
        d["settings"]["folder"] = os.path.join(self.tmp, "HealthExport")
        health._write(self.store, d)
        self.assertEqual(health.scan_folder(self.store), 1)
        self.assertEqual(health.scan_folder(self.store), 0, "an unchanged file isn't read twice")
        days = health.load(self.store)["days"]
        self.assertEqual(days["2026-12-14"]["source"], "health")
        self.assertEqual(days["2026-12-13"]["source"], "cronometer")


class FakeResp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class FakeOpener:
    """Answers like Netpulse: login gives a uuid; the first busyness call says the session expired."""
    def __init__(self):
        self.calls = []
        self.expire_once = True

    def open(self, req, timeout=None):
        url = req.full_url
        self.calls.append((req.get_method(), url))
        if url.endswith("/np/exerciser/login"):
            if b"wrong" in req.data:
                raise urllib.error.HTTPError(url, 401, "no", {}, None)
            return FakeResp(json.dumps({"uuid": "u-1"}).encode())
        if "gym-busyness" in url:
            if self.expire_once:
                self.expire_once = False
                raise urllib.error.HTTPError(url, 403, "expired", {}, None)
            return FakeResp(json.dumps({"gymLocationName": "London Wembley", "currentCapacity": 40, "currentPercentage": 31, "historical": [], "status": "open"}).encode())
        if "check-ins/history" in url:
            return FakeResp(json.dumps({"checkIns": [{"checkInDate": "2026-12-14T19:02:00", "gymLocationName": "London Wembley", "duration": 3900000}]}).encode())
        raise AssertionError(url)


class GymGroup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        gymgroup.CONFIG = os.path.join(self.tmp, "g.json")
        gymgroup.SAMPLES = os.path.join(self.tmp, "s.json")

    def test_login_retry_and_visits(self):
        op = FakeOpener()
        c = gymgroup.Client(opener=op)
        with self.assertRaises(gymgroup.AuthError):
            c.save_login("me@example.com", "wrong")
        self.assertFalse(os.path.exists(gymgroup.CONFIG), "a rejected login isn't kept")
        c.save_login("me@example.com", "right")
        self.assertTrue(c.connected())
        self.assertEqual(oct(os.stat(gymgroup.CONFIG).st_mode & 0o777), "0o600")
        b = c.busyness()
        self.assertEqual(b["currentPercentage"], 31)
        self.assertEqual(sum(1 for m, u in op.calls if u.endswith("/login")), 3, "logged in again after the 403")
        self.assertTrue(all(u.startswith("https://thegymgroup.netpulse.com/") for _, u in op.calls))
        v = c.visits()
        self.assertEqual(v, [{"start": "2026-12-14T19:02:00", "minutes": 65, "gym": "London Wembley"}])

    def test_curve(self):
        for day in (7, 14, 21):  # Mondays in Dec 2026
            gymgroup.add_sample(80, datetime(2026, 12, day, 18, 10), gymgroup.SAMPLES)
        gymgroup.add_sample(20, datetime(2026, 12, 7, 13, 0), gymgroup.SAMPLES)
        c = gymgroup.curve(gymgroup.SAMPLES)
        self.assertEqual(c["byDow"][1][18], 80)  # Monday is 1, like JavaScript
        self.assertIsNone(c["byDow"][1][13], "too few readings yet")
        self.assertEqual(c["samples"], 4)

    def test_historical_shapes(self):
        got = gymgroup.historical_samples({"historical": [{"percentage": 40, "dateTime": 1765900000000}, {"x": 1}, {"value": 10, "date": "2026-12-15T07:00:00"}]})
        self.assertEqual([p for _, p in got], [40, 10])


class Routes(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        gymgroup.CONFIG = os.path.join(self.tmp, "g.json")
        gymgroup.SAMPLES = os.path.join(self.tmp, "s.json")
        health.STORE = os.path.join(self.tmp, "n.json")

    def test_routes(self):
        st, out = fitnesssvc.handle("GET", "/api/gymgroup/status", "")
        self.assertEqual(st, 200)
        self.assertFalse(out["connected"])
        st, out = fitnesssvc.handle("POST", "/api/health/import", "", CSV.encode())
        self.assertEqual((st, out["days"]), (200, 2))
        st, out = fitnesssvc.handle("POST", "/api/health/import", "", b"nothing here")
        self.assertEqual(st, 400)
        st, out = fitnesssvc.handle("GET", "/api/health/days", "")
        self.assertEqual(out["days"]["2026-12-13"]["kcal"], 2650.4)
        st, out = fitnesssvc.handle("POST", "/api/gymgroup/login", "", b'{"email": ""}')
        self.assertEqual(st, 400)


if __name__ == "__main__":
    unittest.main()
