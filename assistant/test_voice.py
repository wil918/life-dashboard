"""Tests for voice.py (the Whisper helper itself only runs on a Mac).
Run: python3 -m unittest assistant/test_voice.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import voice  # noqa: E402
import assistsvc  # noqa: E402


class VoiceTests(unittest.TestCase):
    def test_temp_file_written_then_deleted(self):
        seen = {}
        def runner(path):
            with open(path, "rb") as f:
                seen["bytes"] = f.read()
            seen["path"] = path
            return {"text": "what's due today"}
        pcm = b"\1\0" * 16000
        self.assertEqual(voice.transcribe(pcm, runner=runner), {"text": "what's due today"})
        self.assertEqual(seen["bytes"], pcm)
        self.assertFalse(os.path.exists(seen["path"]))

    def test_too_short_and_too_long(self):
        self.assertEqual(voice.transcribe(b"\0" * 100, runner=lambda p: 1 / 0), {"text": ""})
        with self.assertRaises(ValueError):
            voice.transcribe(b"\0" * (voice.MAX_SECONDS * 32000 + 2), runner=lambda p: {"text": ""})

    def test_routes(self):
        st, body = assistsvc.handle_api("GET", "/api/assistant/voice/status")
        self.assertEqual(st, 200)
        self.assertIn("ready", body)
        st, _ = assistsvc.handle_api("POST", "/api/assistant/voice/transcribe", b"\0" * 10)
        self.assertEqual(st, 200)       # too short: empty text, no model needed
        st, _ = assistsvc.handle_api("GET", "/api/assistant/voice/nope")
        self.assertEqual(st, 404)


if __name__ == "__main__":
    unittest.main()
