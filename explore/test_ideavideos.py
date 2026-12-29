"""Tests for the write-ups of videos ideas link to, with the models and the network mocked.
Run: python3 -m unittest explore/test_ideavideos.py"""
import json
import os
import sys
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exploresvc as svc  # noqa: E402
import ideavideos as iv  # noqa: E402
import phoneideas  # noqa: E402
import video_fetch as vf  # noqa: E402

URL = "https://youtu.be/dQw4w9WgXcQ"
CFG = {"model": "text", "vision_model": "eyes", "num_ctx": 8192, "keep_alive": "30m", "ollama_url": "http://x"}
GOOD = json.dumps({"technique": "Edge burnishing", "about": "Rubs a leather edge smooth. See https://made.up/link", "steps": [
    {"at": "0:20", "text": "Wet the edge."}, {"at": "9:99", "text": "Rub it."}], "needs": ["Wooden slicker", "Beeswax"], "unclear": ""})


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        svc.reset_for_tests(self.tmp.name)
        self.asked, self.answers = [], {"text": [GOOD]}
        self.fetches = []
        for p in (mock.patch.object(iv, "config", lambda: dict(CFG)), mock.patch.object(iv, "problem", lambda cfg=None: None),
                  mock.patch.object(iv, "fetch", self.fetch), mock.patch.object(iv, "ask", self.ask), mock.patch.object(iv, "unload", self.unload),
                  mock.patch.object(iv, "mac_idle", lambda: self.idle), mock.patch.object(iv, "watching", lambda: False),
                  mock.patch.dict(iv._using, now=0, last=0.0), mock.patch.dict(iv._state, problem=None, idea=None)):
            p.start()
            self.addCleanup(p.stop)
        self.idle = 999
        self.on_look = lambda: None
        iv.beat(0)

    def tearDown(self):
        svc.reset_for_tests(self.tmp.name)
        self.tmp.cleanup()

    def fetch(self, url, folder):
        self.fetches.append(url)
        os.makedirs(folder, exist_ok=True)
        pics = []
        for n in range(3):
            pics.append([n * 20 + 5, f"s{n}.jpg"])
            with open(os.path.join(folder, f"s{n}.jpg"), "wb") as f:
                f.write(b"jpg")
        return {"title": "Edges", "author": "A maker", "about": "", "seconds": 60, "language": "en", "sound": False, "stills": pics,
                "words": [[0, "Today we finish an edge with a slicker"], [20, "First wet the edge, then rub it with the wooden slicker"]]}

    def ask(self, cfg, model, prompt, images=(), **kw):
        self.asked.append(model)
        if images:
            self.on_look()
            return "Hands rub a leather edge."
        self.prompt = prompt
        return self.answers["text"].pop(0) if len(self.answers["text"]) > 1 else self.answers["text"][0]

    def unload(self, cfg, model):
        self.asked.append("-" + model)

    def idea(self, **kw):
        return svc.handle_api("POST", "/api/explore/ideas", json.dumps({"text": "For the cardholder", "url": URL, **kw}).encode())[1]["id"]

    def video(self, iid):
        return iv.handle_api("GET", [iid])[1]["video"]


class QueueTest(Base):
    def test_written_up_when_quiet(self):
        i = self.idea()
        self.assertEqual(self.video(i)["status"], "waiting")
        self.assertTrue(iv.tick())
        v = self.video(i)
        self.assertEqual((v["status"], v["spoken"], v["stills"]), ("done", "captions", 3))
        self.assertEqual(v["summary"]["steps"], [{"at": 20, "text": "Wet the edge."}, {"at": None, "text": "Rub it."}])
        self.assertEqual(v["summary"]["needs"], ["Wooden slicker"], "beeswax was never said or seen")
        self.assertNotIn("made.up", v["summary"]["about"])
        self.assertEqual(self.asked, ["-text", "eyes", "eyes", "eyes", "-eyes", "text"], "the models take turns")
        self.assertIn("For the cardholder", self.prompt)
        self.assertIn("[0:20] Said: First wet", self.prompt)
        self.assertFalse(os.path.exists(iv._folder(i)), "the stills are gone")
        self.assertFalse(iv.tick(), "once is enough")
        phone = phoneideas.handle("GET", phoneideas.PATH)[1]["ideas"][0]["video"]
        self.assertEqual(phone["summary"]["technique"], "Edge burnishing")
        self.assertNotIn("words", json.dumps(phone))
        import exploreai
        self.assertEqual(exploreai.context_for("idea", "idea", i)["idea"]["linked_video"]["technique"], "Edge burnishing")

    def test_not_while_someone_is_there(self):
        self.idea()
        for change in ({"idle": 5}, {"closed": True}, {"chat": True}, {"film": True}):
            self.idle = change.get("idle", 999)
            iv.beat(0)
            if change.get("closed"):
                iv._beat["at"] = time.time() - 600
            with mock.patch.dict(iv._using, now=1 if change.get("chat") else 0), mock.patch.object(iv, "watching", lambda: bool(change.get("film"))):
                self.assertFalse(iv.tick(), change)
        self.assertEqual(self.fetches, [])

    def test_stops_when_you_return_and_carries_on(self):
        i = self.idea()

        def back():
            self.idle = 0
        self.on_look = back
        iv.tick()
        v = self.video(i)
        self.assertEqual((v["status"], v["looked"]), ("waiting", [1, 3]))
        self.assertEqual(self.asked[-1], "-eyes", "the memory is given back")
        self.idle, self.on_look = 999, lambda: None
        iv.tick()
        self.assertEqual(self.video(i)["status"], "done")
        self.assertEqual((len(self.fetches), self.asked.count("eyes")), (1, 3), "nothing done twice")

    def test_asked_for_runs_now_and_first(self):
        self.idle = 0
        first, second = self.idea(), self.idea(text="Another")
        self.assertFalse(iv.tick())
        self.assertEqual(iv.handle_api("POST", [first])[0], 200)
        self.assertTrue(iv.tick())
        self.assertEqual([self.video(x)["status"] for x in (first, second)], ["done", "waiting"])

    def test_link_changed_or_archived(self):
        i = self.idea()
        self.on_look = lambda: svc.handle_api("PUT", "/api/explore/ideas/" + i, json.dumps({"url": "https://vimeo.com/123456789"}).encode())
        iv.tick()
        self.assertEqual(self.video(i)["status"], "waiting")
        self.on_look = lambda: None
        iv.tick()
        self.assertEqual(self.fetches[-1], "https://vimeo.com/123456789")
        self.assertEqual(self.video(i)["status"], "done")
        svc.handle_api("PUT", "/api/explore/ideas/" + i, json.dumps({"url": ""}).encode())
        self.assertIsNone(self.video(i))
        j = self.idea(text="Gone")
        svc.handle_api("DELETE", "/api/explore/ideas/" + j)
        self.assertFalse(iv.tick())

    def test_failures(self):
        i = self.idea()
        with mock.patch.object(iv, "fetch", side_effect=iv.Failed("Refused.")):
            iv.tick()
            self.assertEqual((self.video(i)["status"], self.video(i)["problem"]), ("waiting", "Refused."))
            self.assertFalse(iv.tick(), "not again straight away")
            for _ in range(2):
                svc.db().execute("UPDATE idea_videos SET retry_at = '2020-01-01T00:00:00Z'")
                iv.tick()
        self.assertEqual(self.video(i)["status"], "failed")
        iv.handle_api("POST", [i])
        iv.tick()
        self.assertEqual(self.video(i)["status"], "done")
        j = self.idea(text="Signed in only")
        with mock.patch.object(iv, "fetch", side_effect=iv.Failed("Signed in only.", True)):
            iv.tick()
        self.assertEqual(self.video(j)["status"], "failed")
        k = self.idea(text="Ollama off")
        with mock.patch.object(iv, "ask", side_effect=iv.NotReady("Ollama isn't running.")):
            iv.tick()
        self.assertEqual(svc.row("SELECT tries FROM idea_videos WHERE idea_id = ?", (k,))["tries"], 0)

    def test_only_a_link_gets_a_title_and_description(self):
        get = lambda i: tuple(svc.get("ideas", i)[k] for k in ("title", "text"))
        i, mine, named = self.idea(text=URL), self.idea(), self.idea(text="youtu.be/dQw4w9WgXcQ", title="My name")
        for _ in range(3):
            iv.tick()
        about = "Rubs a leather edge smooth. See"
        self.assertEqual(get(i), ("Edge burnishing", about))
        self.assertEqual(get(mine), ("", "For the cardholder"))
        self.assertEqual(get(named), ("My name", about))
        # again: its own words are replaced and not taken for yours; what you changed stays
        svc.update("ideas", i, {"title": "Shiny edges"})
        self.answers["text"] = [GOOD.replace("Rubs", "Polishes")]
        iv.handle_api("POST", [i])
        iv.tick()
        self.assertNotIn(about, self.prompt)
        self.assertEqual(get(i), ("Shiny edges", about.replace("Rubs", "Polishes")))
        # written up before this was added
        svc.db().execute("UPDATE ideas SET title = '', text = url WHERE id = ?", (i,))
        iv.line_up()
        self.assertEqual(get(i)[0], "Edge burnishing")
        # another link: the words about the old video go
        svc.update("ideas", named, {"url": "https://vimeo.com/123456789"})
        iv.line_up()
        self.assertEqual(get(named), ("My name", "https://vimeo.com/123456789"))

    def test_analyse_everything_new(self):
        import ideasort
        self.idle = 0
        iv._beat["at"] = 0  # asked for from the phone, with no page open
        ids = [self.idea(text=f"Idea {n}") for n in range(3)]
        self.assertEqual(iv.handle_api("POST", [])[1]["asked"], 3)
        for _ in ids:
            self.assertTrue(iv.tick())
        self.assertEqual(iv.handle_api("GET", [])[1]["waiting"], 0)
        self.assertFalse(iv.tick())
        self.answers["text"] = [json.dumps({"categories": [{"name": "Edges", "why": "x", "ideas": [1, 2, 3]}], "links": []})]
        self.assertTrue(ideasort.tick())
        self.assertEqual(ideasort.view()["status"], "done")

    def test_asked_from_the_phone(self):
        self.idle = 0
        i = self.idea()
        st, res = phoneideas.handle("POST", phoneideas.PATH, "", json.dumps({"op": {"id": i, "analyse": True}}).encode())
        self.assertEqual((st, self.video(i)["asked"]), (200, True), res)
        self.assertTrue(iv.tick())
        self.assertEqual(self.video(i)["status"], "done")

    def test_blank_answer_is_asked_again(self):
        i = self.idea()
        self.answers["text"] = ["", GOOD]
        iv.tick()
        self.assertEqual(self.video(i)["status"], "done")

    def test_pictures_only_on_request(self):
        i = self.idea(url="https://pin.it/abc")
        self.assertEqual(self.video(i)["status"], "offer")
        self.assertFalse(iv.tick())
        iv.handle_api("POST", [i])
        self.assertTrue(iv.tick())
        self.assertIsNone(self.video(self.idea(url="")))


class PartsTest(unittest.TestCase):
    def test_links(self):
        for u in (URL, "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ", "https://vm.tiktok.com/ZM/",
                  "https://www.instagram.com/reel/Abc_1/", "https://vimeo.com/123456789"):
            self.assertTrue(iv.is_video(u), u)
        for u in ("", "https://youtube.com/@someone", "https://www.youtube.com/playlist?list=x", "https://instagram.com/someone", "https://a.com/page",
                  "file:///etc/x.mp4", "https://notyoutube.com/watch?v=x"):
            self.assertFalse(iv.is_video(u), u)

    def test_mac_readings(self):
        self.assertEqual(iv.mac_idle(lambda *a: '  "HIDIdleTime" = 125000000000\n'), 125)
        self.assertIsNone(iv.mac_idle(lambda *a: ""))
        self.assertTrue(iv.watching(lambda *a: "   PreventUserIdleDisplaySleep    1\n   PreventUserIdleSystemSleep     1\n"))
        self.assertFalse(iv.watching(lambda *a: "   PreventUserIdleDisplaySleep    0\n   PreventUserIdleSystemSleep     1\n"))

    def test_captions(self):
        self.assertEqual(vf.read_json3(json.dumps({"events": [{"tStartMs": 1500, "segs": [{"utf8": "cut "}, {"utf8": "it"}]}, {"tStartMs": 9, "segs": [{"utf8": "[Music]"}]}, {}]})), [[1.5, "cut it"]])
        vtt = "WEBVTT\n\n00:01.000 --> 00:03.000\nfirst line\n\n00:03.000 --> 00:05.000 align:start\nfirst line\n<c>second</c> &amp; last\n"
        self.assertEqual(vf.read_vtt(vtt), [[1, "first line"], [3, "second & last"]])
        f = [{"ext": "json3"}]
        self.assertEqual(vf.pick_captions({"language": "ja", "subtitles": {}, "automatic_captions": {"en": f, "fr": f, "ja-orig": f}})[0], "ja")
        self.assertEqual(vf.pick_captions({"language": "en-US", "subtitles": {"live_chat": f, "de": f, "en-GB": f}})[0], "en-GB")
        self.assertEqual(vf.pick_captions({"automatic_captions": {"en": f, "fr": f}})[0], None)  # which was spoken? listen instead

    def test_still_times(self):
        a, b, blank = bytes(range(0, 256)) * 4, bytes(reversed(range(256))) * 4, bytes(1024)
        self.assertEqual(vf.choose_times(60, lambda t: blank), [])
        self.assertEqual(len(vf.choose_times(60, lambda t: a)), 1)
        times = vf.choose_times(90, lambda t: a if int(t / 15) % 2 else b)
        self.assertEqual(len(times), 6)
        self.assertLessEqual(len(vf.choose_times(5000, lambda t: a if int(t * 7) % 2 else b)), 16)

    def test_long_ones_are_shortened_first(self):
        lines = [f"[{iv.clock(n * 20)}] Said: " + "words and more words " * 20 for n in range(150)]
        self.assertGreater(len(iv.parts_of(lines)), 2)
        self.assertEqual(sum(iv.parts_of(lines), []), lines)
        self.assertGreater(iv.size("皮革" * 100), 190)

    def test_listen(self):
        calls = []

        def part(path, start, seconds, lang):
            calls.append((start, lang))
            return {"lines": [[start + 1, "hello"]], "language": "ja"}
        self.assertEqual(len(iv.listen("x", 700, part)), 3)
        self.assertEqual(calls, [(0, ""), (300, "ja"), (600, "ja")])
        self.assertIsNone(iv.listen("x", 10, mock.Mock(side_effect=RuntimeError)))


if __name__ == "__main__":
    unittest.main()
