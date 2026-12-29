"""Tests for the model's own sorting of the ideas, with the model mocked.
Run: python3 -m unittest explore/test_ideasort.py"""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exploresvc as svc  # noqa: E402
import ideasort  # noqa: E402
import ideavideos as iv  # noqa: E402

CFG = {"model": "text", "vision_model": "eyes", "num_ctx": 8192, "keep_alive": "30m", "ollama_url": "http://x"}


class SortTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        svc.reset_for_tests(self.tmp.name)
        self.prompts, self.quiet, self.answer = [], True, None
        for p in (mock.patch.object(iv, "config", lambda: dict(CFG)), mock.patch.object(iv, "ask", self.ask),
                  mock.patch.object(iv, "quiet", lambda: self.quiet), mock.patch.dict(iv._using, now=0, last=0.0)):
            p.start()
            self.addCleanup(p.stop)
        iv.beat(0)
        self.ids = [self.idea(t) for t in ("Wet moulding", "Vacuum forming", "Lithophane")][::-1]

    def tearDown(self):
        svc.reset_for_tests(self.tmp.name)
        self.tmp.cleanup()

    def api(self, method, path, body=None):
        st, d = svc.handle_api(method, "/api/explore/" + path, json.dumps(body or {}).encode())
        self.assertEqual(st, 200, d)
        return d

    def idea(self, text, **kw):
        return self.api("POST", "ideas", {"text": text, **kw})["id"]

    def ask(self, cfg, model, prompt, **kw):
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        if self.answer:
            return self.answer
        at = {line.split(". ", 1)[1]: int(line.split(".")[0]) for line in prompt.split("The ideas:\n")[1].splitlines()}
        return json.dumps({"categories": [{"name": "Shaped over a form", "why": "A sheet takes a shape.", "ideas": [at["Wet moulding"], at["Vacuum forming"], 99]},
                                          {"name": "#Light", "why": "Light comes through.", "ideas": [at["Lithophane"]]}, {"name": "Nothing", "why": "", "ideas": []}],
                           "links": [{"a": at["Wet moulding"], "b": at["Lithophane"], "why": "Form the shade."}, {"a": at["Lithophane"], "b": at["Wet moulding"], "why": "Again."},
                                     {"a": 1, "b": 1, "why": "Itself."}, {"a": 1, "b": 77, "why": "Made up."}]})

    def test_sorts_when_quiet_and_only_when_something_changed(self):
        leather = self.api("GET", "state")["interests"][2]["id"]
        self.api("PUT", f"ideas/{self.ids[0]}/links/interests", {"ids": [leather]})
        self.api("PUT", f"ideas/{self.ids[0]}/tags", {"tags": ["mytag"]})
        self.quiet = False
        self.assertFalse(ideasort.tick())
        self.quiet = True
        self.assertTrue(ideasort.tick())
        s = self.api("GET", "state")
        sort = s["idea_sort"]
        self.assertEqual([(c["name"], len(c["ideas"])) for c in sort["categories"]], [("Shaped over a form", 2), ("Light", 1)])
        self.assertEqual([x["why"] for x in sort["links"]], ["Form the shade."])
        self.assertEqual(sort["status"], "done")
        self.assertNotIn("mytag", self.prompts[0])  # it isn't shown how you sorted them
        self.assertNotIn("Leatherwork", self.prompts[0])
        self.assertEqual([t["tag"] for t in s["tags"]], ["mytag"])
        self.assertFalse(ideasort.tick())
        self.idea("Kumiko")
        self.assertEqual(self.api("GET", "sort")["sort"]["status"], "waiting")
        self.assertTrue(ideasort.tick())
        self.assertIn("- Shaped over a form: A sheet takes a shape.", self.prompts[-1])

    def test_asked_for(self):
        ideasort.tick()
        self.quiet = False
        self.assertTrue(self.api("POST", "sort", {"fresh": True})["sort"]["asked"])
        self.assertTrue(ideasort.tick())
        self.assertNotIn("Last time", self.prompts[-1])
        self.assertFalse(self.api("GET", "sort")["sort"]["asked"])

    def test_failure_keeps_the_last_one_and_rests(self):
        ideasort.tick()
        self.idea("Kumiko")
        self.answer = '{"categories": []}'
        self.assertTrue(ideasort.tick())
        s = self.api("GET", "sort")["sort"]
        self.assertTrue(s["problem"] and len(s["categories"]) == 2)
        self.assertFalse(ideasort.tick(), "not again straight away")
        self.answer = iv.NotReady("Ollama isn't running. Open the Ollama app.")
        self.api("POST", "sort")
        ideasort.tick()
        self.assertIn("Ollama", self.api("GET", "sort")["sort"]["problem"])

    def test_video_write_ups_count_and_bare_links_wait(self):
        i = self.idea("https://youtu.be/dQw4w9WgXcQ", url="https://youtu.be/dQw4w9WgXcQ")
        self.assertNotIn(i, dict(ideasort.material()))
        iv.line_up()
        iv._set(i, "https://youtu.be/dQw4w9WgXcQ", status="done", looked=3, made_at=svc.now(), stills=[],
                summary={"technique": "Edge burnishing", "about": "Rubs an edge smooth.", "steps": [], "needs": ["Beeswax"], "unclear": ""})
        self.assertIn("Beeswax", dict(ideasort.material())[i])

    def test_few_ideas(self):
        self.api("DELETE", "ideas/" + self.ids[0])
        self.assertFalse(ideasort.tick())
        self.assertEqual(self.api("GET", "sort")["sort"]["status"], "few")

    def test_many_ideas_fit(self):
        for n in range(300):
            svc.create("ideas", {"text": f"{n} " + "word " * 200})
        self.assertLess(sum(len(w) for _, w in ideasort.material()), 33000)


if __name__ == "__main__":
    unittest.main()
