"""Tests for the hi-fi's Spotify bridge (no Mac needed): python3 -m unittest hifi/test_hifisvc.py"""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hifisvc  # noqa: E402

SEP = hifisvc.SEP


class Fake:
    def __init__(self, result):
        self.result, self.scripts = result, []

    def __call__(self, script):
        self.scripts.append(script)
        return self.result


class HifiTest(unittest.TestCase):
    def setUp(self):
        self.orig = hifisvc.osascript
        hifisvc._cache.update(at=0.0, value=None)

    def tearDown(self):
        hifisvc.osascript = self.orig

    def get(self, route, query=None):
        status, ctype, body = hifisvc.handle("GET", hifisvc.PREFIX + route, query or {})
        return status, json.loads(body) if ctype == "application/json" else body

    def test_spotify_not_running(self):
        hifisvc.osascript = Fake((True, "off", ""))
        self.assertEqual(self.get("now"), (200, {"state": "off"}))

    def test_playing_track(self):
        out = SEP.join(["playing", "Song", "Artist", "Album", "https://i.scdn.co/image/abc", "215000", "42,5", "spotify:track:1"])
        hifisvc.osascript = Fake((True, out, ""))
        status, now = self.get("now")
        self.assertEqual(status, 200)
        self.assertEqual(now["state"], "playing")
        self.assertEqual(now["name"], "Song")
        self.assertAlmostEqual(now["duration"], 215.0)
        self.assertAlmostEqual(now["position"], 42.5)  # comma decimal from the Mac's locale

    def test_now_is_cached_for_a_second(self):
        fake = Fake((True, "stopped", ""))
        hifisvc.osascript = fake
        self.get("now"); self.get("now")
        self.assertEqual(len(fake.scripts), 1)

    def test_not_a_mac(self):
        hifisvc.osascript = Fake((False, "", "FileNotFoundError"))
        self.assertEqual(self.get("now")[1]["state"], "off")

    def test_automation_blocked(self):
        hifisvc.osascript = Fake((False, "", "execution error: Not authorized to send Apple events to Spotify. (-1743)"))
        self.assertIn("Automation", self.get("now")[1]["error"])

    def test_commands_never_launch_spotify(self):
        fake = Fake((True, "", ""))
        hifisvc.osascript = fake
        for c in ("playpause", "next", "previous"):
            status, _, _ = hifisvc.handle("POST", hifisvc.PREFIX + c, {})
            self.assertEqual(status, 200)
        for s in fake.scripts:
            self.assertTrue(s.startswith('if application "Spotify" is running'))
        self.assertEqual(hifisvc.handle("POST", hifisvc.PREFIX + "quit", {})[0], 404)

    def test_art_only_from_spotify(self):
        self.assertEqual(self.get("art", {"u": ["https://example.com/x.jpg"]})[0], 400)
        self.assertEqual(self.get("art", {"u": ["http://i.scdn.co/image/x"]})[0], 400)
        self.assertEqual(self.get("art", {"u": ["https://i.scdn.co.evil.com/x"]})[0], 400)

    def test_now_script_does_not_launch(self):
        self.assertTrue(hifisvc.NOW_SCRIPT.strip().startswith('if application "Spotify" is not running then return "off"'))


if __name__ == "__main__":
    unittest.main()
