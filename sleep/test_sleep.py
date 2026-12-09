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
        self.wakes, self.cancelled = [], []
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
            mock.patch.object(sleepsvc.wake, "schedule", side_effect=lambda at: self.wakes.append(at) or at - 60),
            mock.patch.object(sleepsvc.wake, "cancel", side_effect=lambda w: self.cancelled.append(w)),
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
        self.assertEqual(body["alarms"][0]["time"], "07:30")
        self.assertFalse(body["ringing"])
        runner, caff = self.spawned
        self.assertEqual(runner[2:3], ["alarm"])
        self.assertEqual(runner[4:], ["-", "100"])
        self.assertEqual(caff[:3], ["caffeinate", "-i", "-w"])
        st, body = sleepsvc.handle_api("GET", "/api/sleep/status")
        self.assertEqual(body["alarms"][0]["time"], "07:30")
        st, body = self.post("alarm/stop", {})
        self.assertEqual(body["alarms"], [])
        self.assertEqual(self.killed, [1001, 1002])

    def test_several_alarms_and_relative_times(self):
        st, body = self.post("alarm", {"alarms": [{"time": "07:30"}, {"time": "07:40"}, {"in_hours": 8}]})
        self.assertEqual(st, 200)
        self.assertEqual(len(body["alarms"]), 3)
        self.assertEqual(len(self.spawned), 6)
        rel = [a for a in body["alarms"] if a["at"] - time.time() > 7.9 * 3600 and a["at"] - time.time() < 8.01 * 3600]
        self.assertTrue(rel or any(abs(a["at"] - time.time() - 8 * 3600) < 90 for a in body["alarms"]))
        self.assertEqual(sleepsvc.load_settings()["alarms"], [{"time": "07:30"}, {"time": "07:40"}, {"in_hours": 8.0}])
        # cancel just one
        one = body["alarms"][0]["id"]
        st, body = self.post("alarm/stop", {"id": one})
        self.assertEqual(len(body["alarms"]), 2)
        self.assertEqual(len(self.killed), 2)
        # setting again replaces the rest
        self.post("alarm", {"alarms": [{"time": "06:00"}]})
        self.assertEqual(len(self.killed), 6)
        self.assertEqual(self.post("alarm", {"alarms": [{"time": "nope"}]})[0], 400)
        self.assertEqual(self.post("alarm", {"alarms": [{"in_hours": 30}]})[0], 400)
        self.assertEqual(self.post("alarm", {"alarms": [{"time": "07:00"}] * 9})[0], 400)

    def test_alarms_schedule_a_mac_wake_and_cancel_it(self):
        st, body = self.post("alarm", {"alarms": [{"time": "07:30"}, {"in_hours": 8}]})
        self.assertEqual(len(self.wakes), 2)
        self.assertTrue(all(a["wakes_mac"] for a in body["alarms"]))
        self.post("alarm/stop", {"id": body["alarms"][0]["id"]})
        self.assertEqual(self.cancelled, [body["alarms"][0]["at"] - 60])

    def test_ringing_alarm_needs_the_sum(self):
        st, body = self.post("alarm", {"alarms": [{"time": "07:30"}, {"time": "07:40"}]})
        ring_id, later_id = body["alarms"][0]["id"], body["alarms"][1]["id"]
        state = sleepsvc.load_state()
        state["alarms"][0]["at"] = time.time() - 5     # the first one is ringing now
        sleepsvc._write(sleepsvc.STATE, state)
        # neither Stop by id, nor re-setting alarms, silences it
        self.post("alarm/stop", {"id": ring_id})
        self.post("alarm/stop", {})
        self.assertEqual([a["id"] for a in sleepsvc.load_state()["alarms"]], [ring_id])
        later = self.post("alarm", {"alarms": [{"time": "08:00"}]})[1]
        self.assertTrue(any(a["id"] == ring_id and a["ringing"] for a in later["alarms"]))
        # a wrong answer gets a new sum
        st, c = self.post("alarm/challenge", {})
        a, rest = c["question"].split(" × ")
        b, c2 = rest.split(" + ")
        right = int(a) * int(b) + int(c2)
        st, body = self.post("alarm/silence", {"challenge": c["id"], "answer": right + 1})
        self.assertEqual(st, 403)
        self.assertIn("question", body["challenge"])
        # the old sum can't be retried
        self.assertEqual(self.post("alarm/silence", {"challenge": c["id"], "answer": right})[0], 403)
        nc = body["challenge"]
        a, rest = nc["question"].split(" × "); b, c2 = rest.split(" + ")
        st, body = self.post("alarm/silence", {"challenge": nc["id"], "answer": f" {int(a) * int(b) + int(c2)} "})
        self.assertEqual(st, 200)
        self.assertEqual([x["time"] for x in body["alarms"]], ["08:00"])   # later alarms stay

    def test_monitor_status_uses_the_last_alarm(self):
        log = os.path.join(self.dir, "alarm.log")
        with open(log, "w") as f:
            f.write("2026-12-08 09:00:09 [1] volume 100: Mac set, 1 monitor(s) accepted DDC\n")
        with mock.patch.object(sleepsvc, "HERE", self.dir):
            self.assertEqual(sleepsvc.last_ddc_result(), 1)
            st, body = sleepsvc.handle_api("GET", "/api/sleep/monitor")
            self.assertEqual(body["last_alarm_accepted"], 1)

    def test_test_alarm_rings_once_shortly(self):
        st, body = self.post("alarm/test", {})
        self.assertEqual(st, 200)
        runner_argv = self.spawned[0]
        self.assertAlmostEqual(int(runner_argv[3]), time.time() + 60, delta=3)
        self.assertEqual(runner_argv[6:], ["45", "0"])
        self.assertEqual(len(body["alarms"]), 1)

    def test_old_single_alarm_state_is_migrated(self):
        sleepsvc._write(sleepsvc.STATE, {"alarm": {"pid": 5, "caff": 6, "at": time.time() + 60, "time": "07:30"}})
        st, body = sleepsvc.handle_api("GET", "/api/sleep/status")
        self.assertEqual(body["alarms"][0]["time"], "07:30")

    def test_presets(self):
        st, body = self.post("presets", {"preset": {"name": ""}})
        self.assertEqual(st, 400)
        st, body = self.post("presets", {"preset": {"name": "Uni days", "playlist": "https://open.spotify.com/playlist/37i9dQZF1DWZd79rJ6a7lp",
                                                    "minutes": 45, "alarm_volume": 70, "alarms": [{"time": "07:00"}, {"time": "07:10"}]}})
        self.assertEqual(st, 200)
        pid = body["id"]
        self.post("presets", {"preset": {"name": "Weekend", "alarms": [{"in_hours": 10}]}})
        st, body = self.post("presets", {"preset": {"id": pid, "name": "Uni", "wake_playlist": "bad link"}})
        self.assertEqual(st, 400)
        st, body = self.post("presets", {"preset": {"id": pid, "name": "Uni"}})
        self.assertEqual([p["name"] for p in body["settings"]["presets"]], ["Uni", "Weekend"])
        st, body = self.post("presets/apply", {"id": pid})
        s = body["settings"]
        self.assertEqual((s["preset"], s["minutes"], s["alarm_volume"], s["playlist_name"]), (pid, 45, 70, "Night"))
        self.assertEqual(s["alarms"], [{"time": "07:00"}, {"time": "07:10"}])
        st, body = self.post("presets/delete", {"id": pid})
        self.assertEqual([p["name"] for p in body["settings"]["presets"]], ["Weekend"])
        self.assertEqual(body["settings"]["preset"], "")
        self.assertEqual(self.post("presets/apply", {"id": pid})[0], 404)

    def test_next_alarm_rolls_to_tomorrow(self):
        now = datetime(2026, 12, 6, 23, 0)
        self.assertEqual(sleepsvc.next_alarm("07:30", now), datetime(2026, 12, 7, 7, 30))
        self.assertEqual(sleepsvc.next_alarm("23:30", now), datetime(2026, 12, 6, 23, 30))
        self.assertIsNone(sleepsvc.next_alarm("7.30", now))

    def test_finished_jobs_drop_out_of_status(self):
        self.post("alarm", {"time": "07:30"})
        self.killed.append(1001)   # runner exited
        st, body = sleepsvc.handle_api("GET", "/api/sleep/status")
        self.assertEqual(body["alarms"], [])

    def test_not_mac(self):
        with mock.patch.object(sleepsvc, "IS_MAC", False):
            self.assertEqual(self.post("alarm", {"time": "07:30"})[0], 501)
            self.assertEqual(self.post("settings", {"minutes": 40})[0], 200)



class VolumeTest(unittest.TestCase):
    def test_wake_helper(self):
        import wake
        calls = []
        with mock.patch.object(wake, "_run", lambda argv: calls.append(argv) or 0):
            at = time.time() + 3600
            self.assertEqual(wake.schedule(at), at - 60)
            self.assertEqual(calls[-1][:5], ["sudo", "-n", "/usr/bin/pmset", "schedule", "wake"])
            self.assertIsNone(wake.schedule(time.time() + 30))   # too soon to bother
            wake.cancel(at - 60)
            self.assertEqual(calls[-1][3:6], ["schedule", "cancel", "wake"])
        with mock.patch.object(wake, "_run", lambda argv: 1):
            self.assertIsNone(wake.schedule(time.time() + 3600))
            self.assertFalse(wake.ready())

    def test_old_settings_move_to_full_volume_once(self):
        d = tempfile.mkdtemp()
        with mock.patch.object(sleepsvc, "CONFIG", os.path.join(d, "s.json")):
            sleepsvc._write(sleepsvc.CONFIG, {"alarm_volume": 50, "presets": [{"id": "p1", "name": "Uni", "alarm_volume": 40}]})
            s = sleepsvc.load_settings()
            self.assertEqual((s["alarm_volume"], s["presets"][0]["alarm_volume"], s["v"]), (100, 100, 2))
            # a later choice of a lower volume is kept
            sleepsvc._write(sleepsvc.CONFIG, dict(s, alarm_volume=60))
            self.assertEqual(sleepsvc.load_settings()["alarm_volume"], 60)

    def test_ddc_sets_each_monitor_and_skips_quietly(self):
        import ddc
        calls = []

        def run(tool, *args):
            calls.append(args)
            if args == ("display", "list"):
                return 0, "[1] DELL U2720Q (ABC-123)\n[2] LG HDR 4K (DEF-456)"
            return 0, ""
        with mock.patch.object(ddc, "find", return_value="/opt/homebrew/bin/m1ddc"), mock.patch.object(ddc, "_run", run):
            self.assertEqual(ddc.set_volume(100), 2)
        self.assertIn(("display", 1, "set", "volume", 100), calls)
        self.assertIn(("display", 2, "set", "mute", "off"), calls)
        with mock.patch.object(ddc, "find", return_value=None):
            self.assertEqual(ddc.set_volume(100), 0)
            self.assertEqual(ddc.probe(), {"installed": False})
        with mock.patch.object(ddc, "find", return_value="m1ddc"), \
             mock.patch.object(ddc, "_run", lambda t, *a: (0, "[1] DELL U2720Q (ABC)") if a == ("display", "list") else (0, "35")):
            self.assertEqual(ddc.probe(), {"installed": True, "displays": ["DELL U2720Q"], "volume": 35})


class RunnerTest(unittest.TestCase):
    def test_alarm_rings_again_every_5_minutes_for_an_hour(self):
        import runner
        clock = [1000.0]
        rings, louds, wakes, keepalives = [], [], [], []
        with mock.patch.object(runner.time, "time", lambda: clock[0]), \
             mock.patch.object(runner, "wait_until", lambda t: clock.__setitem__(0, max(clock[0], t))), \
             mock.patch.object(runner, "osa", lambda *a: ""), \
             mock.patch.object(runner.ddc, "set_volume", lambda v: louds.append(v) or 1), \
             mock.patch.object(runner, "wake_display", lambda: wakes.append(clock[0])), \
             mock.patch.object(runner, "keep_monitor_awake", lambda v, stop: keepalives.append(v)), \
             mock.patch.object(runner, "log", lambda m: None), \
             mock.patch.object(runner, "RING_LOCK", os.path.join(tempfile.mkdtemp(), "ringing.pid")):
            def ring():
                rings.append(clock[0])
                clock[0] += runner.RING_SECS
            runner.alarm(2000, "-", 50, ring=ring)
        self.assertEqual(rings[0], 2000)
        self.assertEqual(louds, [50] * len(rings))   # volume set again before every ring
        # the display is woken 45 s early (keep-alive starts), then again before every ring
        self.assertEqual(wakes, [2000 - runner.PREWAKE_SECS] + rings)
        self.assertEqual(keepalives, [50])
        gaps = {round(b - a) for a, b in zip(rings, rings[1:])}
        self.assertEqual(gaps, {runner.RING_SECS + runner.REPEAT_GAP})
        first_end = 2000 + runner.RING_SECS
        self.assertLessEqual(rings[-1], first_end + runner.REPEAT_FOR)
        self.assertGreater(rings[-1] + runner.RING_SECS + runner.REPEAT_GAP, first_end + runner.REPEAT_FOR)

    def test_only_one_alarm_rings_at_a_time(self):
        import runner
        lock = os.path.join(tempfile.mkdtemp(), "ringing.pid")
        with open(lock, "w") as f:
            f.write(str(os.getppid()))   # a live process that is "already ringing"
        rings = []
        with mock.patch.object(runner, "RING_LOCK", lock), mock.patch.object(runner, "wait_until", lambda t: None), \
             mock.patch.object(runner, "log", lambda m: None), mock.patch.object(runner, "wake_display", lambda: None), \
             mock.patch.object(runner, "loud", lambda v: None), \
             mock.patch.object(runner, "keep_monitor_awake", lambda v, stop: None):
            runner.alarm(time.time(), "-", 100, ring=lambda: rings.append(1))
            self.assertEqual(rings, [])
            os.remove(lock)
            runner.alarm(time.time(), "-", 100, ring=lambda: rings.append(1), repeat=False)
            self.assertEqual(rings, [1])
            self.assertFalse(os.path.exists(lock))   # released when done

    def test_spotify_alarm_goes_straight_to_full_volume(self):
        import runner
        scripts = []
        with mock.patch.object(runner, "osa", lambda sc, *a: scripts.append((sc, a)) or ("playing" if "&" not in sc else "playing | Greed | vol 100")), \
             mock.patch.object(runner, "RING_SECS", 0), \
             mock.patch.object(runner, "wait_until", lambda t: None), mock.patch.object(runner.time, "sleep", lambda s: None), \
             mock.patch.object(runner, "log", lambda m: None):
            runner.ring_spotify("spotify:playlist:x")
        first = scripts[0][0]
        self.assertIn("set sound volume to 100", first)
        self.assertNotIn("to 25", first)
        vols = [a[0] for sc, a in scripts if a and sc.startswith("on run argv") and "sound volume" in sc and a != ("spotify:playlist:x",)]
        self.assertTrue(vols and all(v == 100 for v in vols))

    def test_pausing_spotify_plays_the_alarm_sound(self):
        import runner
        clock = [0.0]
        states = iter(["playing", "paused", "paused", "", "playing"] + ["playing"] * 1000)
        sounds = []
        def osa(sc, *a):
            if "return player state as string" in sc and "&" not in sc:
                return next(states)
            return "playing | Greed | vol 100"
        with mock.patch.object(runner, "osa", osa), mock.patch.object(runner, "log", lambda m: None), \
             mock.patch.object(runner.time, "time", lambda: clock[0]), \
             mock.patch.object(runner.time, "sleep", lambda x: clock.__setitem__(0, clock[0] + x)), \
             mock.patch.object(runner, "wait_until", lambda t: None), \
             mock.patch.object(runner, "play_alarm_sound_once", lambda: (sounds.append(clock[0]), clock.__setitem__(0, clock[0] + 3))), \
             mock.patch.object(runner, "RING_SECS", 60):
            runner.ring_spotify("spotify:playlist:x")
        self.assertEqual(len(sounds), 3)   # paused, paused, closed; then back to playing


if __name__ == "__main__":
    unittest.main()
