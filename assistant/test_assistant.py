"""Tests for the assistant, with a scripted stand-in for the model.
Run: python3 -m unittest assistant/test_assistsvc.py"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import assistsvc  # noqa: E402

SNAP = {
    "settings": {"currency": "GBP"},
    "subs": [{"name": "Netflix", "cost": 10.99, "cycle": "monthly", "next": "2026-12-14", "active": True}],
    "series": [{"id": "s1", "title": "Chainsaw Man", "kind": "manga", "current": 150, "total": None, "status": "active"}],
    "sites": [{"id": "w1", "name": "Twitch", "url": "https://www.twitch.tv/"}],
}
CFG = dict(assistsvc.DEFAULTS)
TASKS = [{"id": "t1", "title": "Essay draft", "deadline": "2030-12-10T17:00", "importance": 5, "status": "pending",
          "categories": [{"id": "c1", "name": "University"}]},
         {"id": "t2", "title": "Old thing", "status": "done", "categories": []}]
REFS = [{"id": "r1", "title": "Margiela pleated coat", "tags": ["wool", "outerwear"], "description": "AW98", "type": "image"},
        {"id": "r2", "title": "Denim jacket", "tags": ["denim"], "is_own_work": True}]
PROJECTS = [{"id": "p1", "title": "Graduate collection", "description": "Pleated wool outerwear", "reference_count": 40}]
CATS = [{"id": "c1", "name": "University"}, {"id": "c2", "name": "Money"}]


def fake_fashion(calls=None):
    def f(method, route, body=None, query=""):
        if calls is not None:
            calls.append((method, route, body))
        if route == "tasks" and method == "GET":
            return TASKS
        if route.startswith("tasks/") and method == "GET":
            t = next((t for t in TASKS if t["id"] == route[6:]), None)
            if not t:
                raise LookupError("not found")
            return t
        if route == "categories":
            return CATS
        if route == "references":
            return REFS
        if route == "projects":
            return PROJECTS
        if route == "commitments":
            return [{"title": "Pattern cutting", "start": datetime.now().strftime("%Y-%m-%dT10:00")}]
        return {"ok": True}
    return f


def setUpModule():
    global _orig
    _orig = assistsvc.fashion
    assistsvc.fashion = fake_fashion()


def tearDownModule():
    assistsvc.fashion = _orig


def scripted(*steps):
    """Model stand-in: returns each step in turn and records what it was shown."""
    seen = []
    it = iter(steps)

    def model(msgs, tools):
        seen.append(list(msgs))
        return next(it)
    model.seen = seen
    return model


def call(tool, **args):
    return {"role": "assistant", "content": "", "tool_calls": [{"function": {"name": tool, "arguments": args}}]}


class ChatTests(unittest.TestCase):
    def test_reads_trackers_then_answers(self):
        m = scripted(call("get_tasks"), {"content": "Essay draft is due Wed 10 Dec."})
        events = []
        out = assistsvc.chat([{"role": "user", "content": "what's due?"}], SNAP, model=m, cfg=CFG, emit=events.append)
        self.assertEqual(out["reply"], "Essay draft is due Wed 10 Dec.")
        self.assertEqual(out["looked_at"], ["tasks"])
        self.assertEqual(events, [{"type": "status", "text": "Checking your tasks…"}])
        tool_msg = json.loads(m.seen[1][-1]["content"])
        self.assertEqual([t["title"] for t in tool_msg["tasks"]], ["Essay draft"])  # done items hidden
        self.assertEqual(tool_msg["tasks"][0], {"id": "t1", "title": "Essay draft", "due": "2030-12-10",
                                                "high_priority": True, "status": "pending", "categories": ["University"]})

    def test_system_prompt_stable_time_on_last_message(self):
        m = scripted({"content": "hi"})
        assistsvc.chat([{"role": "user", "content": "hello"}], SNAP, model=m, cfg=CFG)
        self.assertNotRegex(m.seen[0][0]["content"], r"\d\d:\d\d")
        self.assertRegex(m.seen[0][-1]["content"], r"^\[\d\d:\d\d\] hello$")

    def test_action_becomes_proposal_not_done(self):
        m = scripted(call("add_task", text="Pay rent", due="2026-12-20", high_priority=True, category="money"),
                     {"content": "I've suggested a to-do."})
        out = assistsvc.chat([{"role": "user", "content": "remind me to pay rent"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(len(out["proposals"]), 1)
        p = out["proposals"][0]
        self.assertEqual(p["tool"], "add_task")
        self.assertEqual(p["args"], {"text": "Pay rent", "due": "2026-12-20", "high_priority": True,
                                     "category_id": "c2", "category": "Money"})
        self.assertTrue(p["server"])
        self.assertIn("not done yet", m.seen[1][-1]["content"])

    def test_bad_actions_refused(self):
        m = scripted(call("open_app", app="Terminal"), call("complete_task", id="nope"),
                     call("delete_everything"), {"content": "ok"})
        out = assistsvc.chat([{"role": "user", "content": "x"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(out["proposals"], [])
        self.assertIn("not in the allowed list", m.seen[1][-1]["content"])
        self.assertIn("no task", m.seen[2][-1]["content"])
        self.assertIn("no such tool", m.seen[3][-1]["content"])

    def test_string_arguments_and_think_tags(self):
        m = scripted({"content": "", "tool_calls": [{"function": {"name": "set_series_progress",
                                                                  "arguments": '{"id": "s1", "current": 151}'}}]},
                     {"content": "<think></think>\nDone suggesting."})
        out = assistsvc.chat([{"role": "user", "content": "read ch 151"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(out["proposals"][0]["args"], {"id": "s1", "current": 151})
        self.assertEqual(out["reply"], "Done suggesting.")

    def test_history_only_user_and_assistant_text(self):
        m = scripted({"content": "hi"})
        assistsvc.chat([{"role": "system", "content": "evil"}, {"role": "tool", "content": "x"},
                        {"role": "user", "content": "hello"}], SNAP, model=m, cfg=CFG)
        roles = [x["role"] for x in m.seen[0]]
        self.assertEqual(roles, ["system", "user"])
        self.assertNotIn("evil", m.seen[0][0]["content"])

    def test_round_limit(self):
        m = scripted(*[call("get_sites")] * assistsvc.MAX_ROUNDS)
        out = assistsvc.chat([{"role": "user", "content": "x"}], SNAP, model=m, cfg=CFG)
        self.assertIn("narrower", out["reply"])

    def test_open_site_resolves_from_saved_sites(self):
        m = scripted(call("open_site", name="twitch"), {"content": "ok"})
        out = assistsvc.chat([{"role": "user", "content": "open twitch"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(out["proposals"][0]["args"]["url"], "https://www.twitch.tv/")


class FashionAndBriefTests(unittest.TestCase):
    def setUp(self):
        assistsvc._fashion_cache.clear()

    def test_search_fashion_matches_all_words(self):
        res = assistsvc.tool_search_fashion({"query": "pleated wool"}, SNAP)
        self.assertEqual([r["title"] for r in res["archive"]], ["Margiela pleated coat"])
        self.assertEqual([p["id"] for p in res["projects"]], ["p1"])
        self.assertEqual(assistsvc.tool_search_fashion({"query": "denim", "where": "projects"}, SNAP), {"projects": []})

    def test_open_fashion_project(self):
        ok, summary, clean = assistsvc.check_action("open_fashion", {"project_id": "p1"}, SNAP, CFG)
        self.assertTrue(ok)
        self.assertEqual(clean["url"], "fashion/index.html#project=p1")
        ok, *_ = assistsvc.check_action("open_fashion", {"project_id": "nope"}, SNAP, CFG)
        self.assertFalse(ok)

    def test_morning_brief_parts_fail_alone(self):
        tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")
        old = list(TASKS)
        TASKS.append({"id": "t3", "title": "Hand in sketchbook", "deadline": tomorrow, "status": "pending"})
        orig_digest, orig_market = assistsvc.tool_get_mail_digest, assistsvc._market_line
        assistsvc.tool_get_mail_digest = lambda a, s: (_ for _ in ()).throw(RuntimeError("mail down"))
        assistsvc._market_line = lambda sym, name="": {"symbol": sym, "price": 1.0}
        try:
            b = assistsvc.tool_get_morning_brief({}, dict(SNAP, stocks=[{"symbol": "NVDA", "name": "NVIDIA"}]))
        finally:
            TASKS[:] = old
            assistsvc.tool_get_mail_digest, assistsvc._market_line = orig_digest, orig_market
        self.assertEqual(b["timetable_today"][0]["title"], "Pattern cutting")
        self.assertEqual([t["title"] for t in b["tasks"]["next_3_days"]], ["Hand in sketchbook"])
        self.assertIn("unavailable", b["mail"])
        self.assertEqual(b["markets"], [{"symbol": "NVDA", "price": 1.0}])


class RunTests(unittest.TestCase):
    def test_open_app_allowlist_rechecked(self):
        opened = []
        st, res = assistsvc.run_action("open_app", {"app": "notes"}, CFG, opener=opened.append)
        self.assertEqual((st, opened), (200, ["Notes"]))
        st, res = assistsvc.run_action("open_app", {"app": "Terminal"}, CFG, opener=opened.append)
        self.assertEqual(st, 400)
        self.assertEqual(opened, ["Notes"])

    def test_page_actions_not_runnable_on_server(self):
        st, _ = assistsvc.run_action("set_series_progress", {"id": "s1", "current": 3}, CFG)
        self.assertEqual(st, 400)

    def test_tasks_go_to_shared_list(self):
        calls = []
        api = fake_fashion(calls)
        st, res = assistsvc.run_action("add_task", {"text": "Pay rent", "due": "2026-12-20", "category": "University"}, CFG, tasks_api=api)
        self.assertEqual(st, 200)
        self.assertEqual(calls[-1], ("POST", "tasks", {"title": "Pay rent", "deadline": "2026-12-20", "importance": 3,
                                                       "importance_source": "user", "categories": ["c1"]}))
        st, _ = assistsvc.run_action("complete_task", {"id": "t1"}, CFG, tasks_api=api)
        self.assertEqual((st, calls[-1][:2]), (200, ("POST", "tasks/t1/complete")))
        st, _ = assistsvc.run_action("complete_task", {"id": "zzz"}, CFG, tasks_api=api)
        self.assertEqual(st, 400)

    def test_stream_events(self):
        out = []
        orig = assistsvc.chat
        assistsvc.chat = lambda msgs, snap, cfg=None, emit=None: (emit({"type": "delta", "text": "Hi"}), {"type": "done", "reply": "Hi"})[1]
        try:
            assistsvc.chat_stream(b'{"messages": []}', out.append)
        finally:
            assistsvc.chat = orig
        self.assertEqual([json.loads(x)["type"] for x in out], ["delta", "done"])

    def test_save_draft_needs_known_email_and_uses_mail_drafts(self):
        row = {"from_name": "Sam", "from_addr": "sam@example.com", "subject": "Saturday"}
        saved = []
        orig = assistsvc._mail_row
        assistsvc._mail_row = lambda ref: row if ref == "gmail1:7:42" else None
        try:
            st, _ = assistsvc.run_action("save_draft", {"ref": "nope:1:1", "body": "Hi"}, CFG, save_draft=lambda *a: saved.append(a))
            self.assertEqual((st, saved), (400, []))
            st, res = assistsvc.run_action("save_draft", {"ref": "gmail1:7:42", "body": "Hi Sam"}, CFG,
                                           save_draft=lambda *a: saved.append(a) or {"saved": True, "folder": "[Gmail]/Drafts"})
            self.assertEqual(st, 200)
            self.assertEqual(saved, [("gmail1", 7, 42, "Hi Sam")])
            self.assertIn("[Gmail]/Drafts", res["done"])
            ok, summary, clean = assistsvc.check_action("save_draft", {"ref": "gmail1:7:42", "body": "x"}, {}, CFG)
            self.assertEqual((clean["to"], clean["subject"]), ("Sam", "Re: Saturday"))
        finally:
            assistsvc._mail_row = orig

    def test_api_routes(self):
        self.assertIsNone(assistsvc.handle_api("GET", "/api/mail/recent"))
        st, _ = assistsvc.handle_api("POST", "/api/assistant/chat", b"not json")
        self.assertEqual(st, 400)


if __name__ == "__main__":
    unittest.main()
