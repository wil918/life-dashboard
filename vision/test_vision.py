"""Tests for vision/visionsvc.py.  Run: python3 vision/test_vision.py"""
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import visionsvc as v  # noqa: E402


class VisionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.old = (v.DATA, v.CONTENT, v.ENTRIES, v.MEDIA, v.SETTINGS)
        v.DATA = os.path.join(self.tmp, "data")
        v.CONTENT = os.path.join(v.DATA, "vision.json")
        v.ENTRIES = os.path.join(v.DATA, "entries.json")
        v.SETTINGS = os.path.join(v.DATA, "settings.json")
        v.MEDIA = os.path.join(self.tmp, "media")

    def tearDown(self):
        v.DATA, v.CONTENT, v.ENTRIES, v.MEDIA, v.SETTINGS = self.old
        shutil.rmtree(self.tmp)

    def post(self, path, body):
        return v.handle_api("POST", v.PREFIX + path, json.dumps(body).encode())

    def test_defaults_are_present_tense_chapters_and_goals(self):
        s = v.state()
        self.assertGreater(len(s["chapters"]), 5)
        self.assertIn("I show up.", s["goals"])
        self.assertTrue(all(c["lines"] for c in s["chapters"]))
        self.assertEqual(s["streak"], 0)

    def test_save_and_reset_content(self):
        st, s = self.post("content", {"goals": ["I write every day.", "  ", "I train."]})
        self.assertEqual(st, 200)
        self.assertEqual(s["goals"], ["I write every day.", "I train."])
        self.assertTrue(s["chapters"])  # untouched
        st, s = self.post("content/reset", {})
        self.assertIn("I show up.", s["goals"])

    def test_bad_chapter_ids_refused(self):
        for bad in ("../x", "", "A B", "x" * 41):
            st, _ = self.post("content", {"chapters": [{"id": bad, "lines": ["a"]}]})
            self.assertEqual(st, 400, bad)
        st, _ = self.post("content", {"chapters": [{"id": "a"}, {"id": "a"}]})
        self.assertEqual(st, 400)

    def test_entries_and_streak(self):
        e = {"2026-12-13": {"text": "a"}, "2026-12-14": {"text": "b"}}
        self.assertEqual(v.streak(e, date(2026, 12, 15)), 2)   # today not written yet
        e["2026-12-15"] = {"text": "c"}
        self.assertEqual(v.streak(e, date(2026, 12, 15)), 3)
        self.assertEqual(v.streak(e, date(2026, 12, 17)), 0)
        st, s = self.post("entry", {"text": "I write every day."})
        self.assertEqual((st, s["entry"], s["streak"]), (200, "I write every day.", 1))
        st, s = self.post("entry", {"text": ""})
        self.assertEqual((s["entry"], s["streak"]), ("", 0))

    def test_upload_list_and_delete(self):
        data = b"\x89PNG fake"
        name = v.save_upload("sea", "dawn wave.png", io.BytesIO(data), len(data))
        self.assertEqual(name, "dawn wave.png")
        again = v.save_upload("sea", "dawn wave.png", io.BytesIO(data), len(data))
        self.assertEqual(again, "dawn wave 2.png")
        clip = v.save_upload("sea", "spray.MOV", io.BytesIO(data), len(data))
        media = v.state()["media"]["sea"]
        self.assertEqual([m["name"] for m in media], ["dawn wave 2.png", "dawn wave.png", "spray.mov"])
        self.assertEqual(media[2]["kind"], "video")
        self.assertEqual(clip, "spray.mov")
        st, s = self.post("media/delete", {"chapter": "sea", "name": "dawn wave.png"})
        self.assertEqual(len(s["media"]["sea"]), 2)

    def test_upload_refusals(self):
        d = b"x"
        for ch, nm, ln in (("nope", "a.png", 1), ("sea", "a.exe", 1), ("sea", "a.png", 0), ("../sea", "a.png", 1)):
            with self.assertRaises(ValueError):
                v.save_upload(ch, nm, io.BytesIO(d), ln)
        with self.assertRaises(ValueError):   # cut short
            v.save_upload("sea", "a.png", io.BytesIO(b"ab"), 10)
        self.assertFalse(os.listdir(os.path.join(v.MEDIA, "sea")))  # no .part left behind

    def test_play_switches(self):
        self.assertEqual(v.state()["settings"], {"play_bedtime": True, "play_alarm": True})
        st, s = self.post("settings", {"play_alarm": False})
        self.assertEqual((st, s["settings"]), (200, {"play_bedtime": True, "play_alarm": False}))
        st, s = self.post("content/reset", {})
        self.assertFalse(s["settings"]["play_alarm"])   # reset leaves the switches alone
        st, _ = self.post("settings", {"play_bedtime": "no"})
        self.assertEqual(st, 400)

    def test_media_path_traversal(self):
        self.assertIsNone(v.media_path("sea", "../../server.py"))
        self.assertIsNone(v.media_path("..", "a.png"))
        self.assertIsNone(v.media_path("sea", "a.py"))
        self.assertTrue(v.media_path("sea", "a.png").endswith(os.path.join("sea", "a.png")))


if __name__ == "__main__":
    unittest.main()
