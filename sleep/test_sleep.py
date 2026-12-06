"""Tests for sleep mode's server side, with the Mac (osascript, caffeinate) mocked."""
import json
import os
import sys
import tempfile
import time
import unittest
from datetime import datetime
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sleepsvc  # noqa: E402


class SleepTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.calls, self.spawned, self.killed = [], [], []
        ok = mock.Mock(returncode=0, stdout="ok", stderr="")
        patches = [
            mock.patch.object(sleepsvc, "CONFIG", os.path.join(self.dir, "sleep.json")),
            mock.patch.object(sleepsvc, "STATE", os.path.join(self.dir, "state.json")),
            mock.patch.object(sleepsvc, "IS_MAC", True),
            mock.patch.object(sleepsvc, "osascript", side_effect=lambda *a: self.calls.append(a) or ok),
            mock.patch.object(sleepsvc, "spawn", side_effect=self._spawn),
            mock.patch.object(sleepsvc, "_alive", side_effect=lambda pid: pid not in self.killed),
            mock.patch.object(sleepsvc, "_kill", side_effect=lambda pid: self.killed.append(pid)),
            mock.patch.object(sleepsvc, "_oembed_title", return_value="Night"),
        ]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def _spawn(self, argv):
        self.spawned.append(argv)
        return 1000 + len(self.spawned)

    def post(self, route, data):
        return sleepsvc.handle_api("POST", "/api/sleep/" + route, json.dumps(data).encode())

    def test_spotify_links(self):
        u = sleepsvc.spotify_uri
        self.assertEqual(u("https://open.spotify.com/playlist/37i9dQZF1DWZd79rJ6a7lp?si=abc"), "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp")
        self.assertEqual(u("https://open.spotify.com/intl-de/album/4aawyAB9vmqN3uQ7FjRGTy"), "spotify:album:4aawyAB9vmqN3uQ7FjRGTy")
        self.assertEqual(u("spotify:playlist:37i9dQZF1DWZd79rJ6a7lp"), "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp")
        self.assertIsNone(u("https://example.com/playlist/x\"; do shell script \"rm"))

    def test_settings_validate_and_save(self):
        st, body = self.post("settings", {"playlist": "nope"})
        self.assertEqual(st, 400)
        st, body = self.post("settings", {"playlist": "https://open.spotify.com/playlist/37i9dQZF1DWZd79rJ6a7lp", "minutes": 45, "alarm_time": "6:45"})
        self.assertEqual(st, 200)
        s = sleepsvc.load_settings()
        self.assertEqual((s["playlist"], s["playlist_name"], s["minutes"], s["alarm_time"]), ("spotify:playlist:37i9dQZF1DWZd79rJ6a7lp", "Night", 45, "06:45"))
        self.assertEqual(self.post("settings", {"alarm_time": "25:00"})[0], 400)

    def test_music_needs_playlist(self):
        self.assertEqual(self.post("music", {"minutes": 30})[0], 400)

    def test_music_plays_and_starts_timer_with_caffeinate(self):
        self.post("settings", {"playlist": "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp"})
        st, body = self.post("music", {"minutes": 20})
        self.assertEqual(st, 200)
        script, uri, shuffle = self.calls[0]
        self.assertIn("play track uri", script)
        self.assertEqual(uri, "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp")
        runner, caff = self.spawned
        self.assertEqual(runner[1:3], [sleepsvc.RUNNER, "timer"])
        self.assertAlmostEqual(int(runner[3]), time.time() + 1200, delta=3)
        self.assertEqual(caff, ["caffeinate", "-i", "-w", "1001"])
        self.assertAlmostEqual(body["timer"]["ends"], time.time() + 1200, delta=3)
        self.assertEqual(sleepsvc.load_settings()["minutes"], 20)
        # a second start replaces the first timer
        self.post("music", {"minutes": 10})
        self.assertEqual(self.killed, [1001, 1002])
        # stop pauses Spotify and ends both processes
        st, body = self.post("music/stop", {})
        self.assertNotIn("timer", body)
        self.assertIn("pause", self.calls[-1][0])
        self.assertEqual(self.killed[-2:], [1003, 1004])

    def test_automation_denied_message(self):
        self.post("settings", {"playlist": "spotify:playlist:37i9dQZF1DWZd79rJ6a7lp"})
        with mock.patch.object(sleepsvc, "osascript", return_value=mock.Mock(returncode=1, stderr="Not authorized (-1743)")):
            st, body = self.post("music", {})
        self.assertEqual(st, 502)
        self.assertIn("Automation", body["error"])
        self.assertEqual(self.spawned, [])

    def test_alarm(self):
        st, body = self.post("alarm", {"time": "07:30"})
        self.assertEqual(st, 200)
        self.assertEqual(body["alarm"]["time"], "07:30")
        self.assertFalse(body["alarm"]["ringing"])
        runner, caff = self.spawned
        self.assertEqual(runner[2:3], ["alarm"])
        self.assertEqual(runner[4:], ["-", "50"])
        self.assertEqual(caff[:3], ["caffeinate", "-i", "-w"])
        st, body = sleepsvc.handle_api("GET", "/api/sleep/status")
        self.assertEqual(body["alarm"]["time"], "07:30")
        st, body = self.post("alarm/stop", {})
        self.assertNotIn("alarm", body)
        self.assertEqual(self.killed, [1001, 1002])

    def test_next_alarm_rolls_to_tomorrow(self):
        now = datetime(2026, 12, 6, 23, 0)
        self.assertEqual(sleepsvc.next_alarm("07:30", now), datetime(2026, 12, 7, 7, 30))
        self.assertEqual(sleepsvc.next_alarm("23:30", now), datetime(2026, 12, 6, 23, 30))
        self.assertIsNone(sleepsvc.next_alarm("7.30", now))

    def test_finished_jobs_drop_out_of_status(self):
        self.post("alarm", {"time": "07:30"})
        self.killed.append(1001)   # runner exited
        st, body = sleepsvc.handle_api("GET", "/api/sleep/status")
        self.assertNotIn("alarm", body)

    def test_not_mac(self):
        with mock.patch.object(sleepsvc, "IS_MAC", False):
            self.assertEqual(self.post("alarm", {"time": "07:30"})[0], 501)
            self.assertEqual(self.post("settings", {"minutes": 40})[0], 200)


if __name__ == "__main__":
    unittest.main()
