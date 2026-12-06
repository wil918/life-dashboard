"""Tests for the assistant, with a scripted stand-in for the model.
Run: python3 -m unittest assistant/test_assistsvc.py"""
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import assistsvc  # noqa: E402

SNAP = {
    "settings": {"currency": "GBP"},
    "lists": [{"id": "L1", "name": "Personal"}, {"id": "L2", "name": "University"}],
    "todos": [{"id": "t1", "list": "L2", "text": "Essay draft", "due": "2026-12-10", "priority": 1, "done": False},
              {"id": "t2", "list": "L1", "text": "Old thing", "done": True}],
    "subs": [{"name": "Netflix", "cost": 10.99, "cycle": "monthly", "next": "2026-12-14", "active": True}],
    "series": [{"id": "s1", "title": "Chainsaw Man", "kind": "manga", "current": 150, "total": None, "status": "active"}],
    "sites": [{"id": "w1", "name": "Twitch", "url": "https://www.twitch.tv/"}],
}
CFG = dict(assistsvc.DEFAULTS)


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
        m = scripted(call("get_todos"), {"content": "Essay draft is due Wed 10 Dec."})
        out = assistsvc.chat([{"role": "user", "content": "what's due?"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(out["reply"], "Essay draft is due Wed 10 Dec.")
        self.assertEqual(out["looked_at"], ["to-dos"])
        tool_msg = json.loads(m.seen[1][-1]["content"])
        self.assertEqual([t["text"] for t in tool_msg["todos"]], ["Essay draft"])  # done items hidden
        self.assertEqual(tool_msg["todos"][0]["list"], "University")

    def test_action_becomes_proposal_not_done(self):
        m = scripted(call("add_task", text="Pay rent", due="2026-12-20", priority=1),
                     {"content": "I've suggested a to-do."})
        out = assistsvc.chat([{"role": "user", "content": "remind me to pay rent"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(len(out["proposals"]), 1)
        p = out["proposals"][0]
        self.assertEqual(p["tool"], "add_task")
        self.assertEqual(p["args"], {"text": "Pay rent", "due": "2026-12-20", "priority": 1, "list": ""})
        self.assertFalse(p["server"])
        self.assertIn("not done yet", m.seen[1][-1]["content"])

    def test_bad_actions_refused(self):
        m = scripted(call("open_app", app="Terminal"), call("complete_task", id="nope"),
                     call("delete_everything"), {"content": "ok"})
        out = assistsvc.chat([{"role": "user", "content": "x"}], SNAP, model=m, cfg=CFG)
        self.assertEqual(out["proposals"], [])
        self.assertIn("not in the allowed list", m.seen[1][-1]["content"])
        self.assertIn("no to-do", m.seen[2][-1]["content"])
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


class RunTests(unittest.TestCase):
    def test_open_app_allowlist_rechecked(self):
        opened = []
        st, res = assistsvc.run_action("open_app", {"app": "notes"}, CFG, opener=opened.append)
        self.assertEqual((st, opened), (200, ["Notes"]))
        st, res = assistsvc.run_action("open_app", {"app": "Terminal"}, CFG, opener=opened.append)
        self.assertEqual(st, 400)
        self.assertEqual(opened, ["Notes"])

    def test_page_actions_not_runnable_on_server(self):
        st, _ = assistsvc.run_action("add_task", {"text": "x"}, CFG)
        self.assertEqual(st, 400)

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
