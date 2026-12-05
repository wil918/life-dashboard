"""Tests for the digest with a fake mail server and a fake model. Run: python3 -m unittest mail/test_digest.py"""
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mailsvc  # noqa: E402
import digest  # noqa: E402
from test_mailsvc import FakeIMAP, raw  # noqa: E402

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)
D = "Sat, 05 Dec 2026 09:00:00 +0000"


class DigestTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        mailsvc.DATA_DIR = self.tmp.name
        mailsvc.DB_PATH = os.path.join(self.tmp.name, "mail.db")
        mailsvc.ACCOUNTS_PATH = os.path.join(self.tmp.name, "accounts.json")
        digest.SETTINGS_PATH = os.path.join(self.tmp.name, "digest.json")
        self.acct = {"id": "me_gmail_com", "provider": "gmail", "address": "me@gmail.com", "label": "Uni Gmail"}
        mailsvc.save_accounts([self.acct])
        self.fake = FakeIMAP({
            1: raw('"Tutor" <t@uni.ac.uk>', "Crit on Friday?", D),
            2: raw("Shop <n@shop.com>", "50% off everything", D, bulk=True),
            3: raw("Netflix <info@netflix.com>", "Your membership renews soon", D, bulk=True),
            4: raw("Dentist <d@dent.co.uk>", "Appointment reminder", D),
        })
        mailsvc.sync_account(self.acct, conn_factory=lambda a: self.fake, now=NOW)
        self.prompts = []

    def tearDown(self):
        self.tmp.cleanup()

    def model(self, prompt):
        self.prompts.append(prompt)
        if "Crit" in prompt:
            return {"category": "reply", "summary": "Tutor asks to move Friday's crit to 2pm.", "needs_reply": True,
                    "due_date": "2026-12-11", "amount": None, "is_renewal": False}
        if "renews" in prompt:
            return {"category": "money", "summary": "Netflix renews on 9 Dec for £10.99.", "needs_reply": False,
                    "due_date": "2026-12-09", "due_what": "Netflix renewal", "amount": 10.99, "currency": "gbp",
                    "merchant": "Netflix", "is_renewal": True}
        return {"category": "date", "summary": "Dentist appointment on Tuesday at 9:30.", "needs_reply": False,
                "due_date": "2026-12-08", "due_time": "09:30", "due_what": "Dentist", "amount": None,
                "is_renewal": False}

    def run_digest(self):
        return digest.process_new(fetch=lambda r: {"text": "Hello\n\nBody of " + r["subject"]},
                                  model=self.model, now=NOW)

    def test_rules_skip_newsletters_and_model_sorts_the_rest(self):
        self.assertEqual(self.run_digest(), 4)
        self.assertEqual(len(self.prompts), 3)  # the 50% off newsletter never reaches the model
        self.assertTrue(any("Today is" in p and "Body of Crit" in p for p in self.prompts))
        d = digest.digest(now=NOW)
        self.assertEqual([i["from"] for i in d["reply"]], ["Tutor"])
        self.assertEqual([i["due_what"] for i in d["dates"]], ["Dentist", "Netflix renewal"])
        self.assertEqual(d["dates"][1]["currency"], "GBP")
        self.assertEqual(d["unsorted"], 0)

    def test_email_text_is_not_stored(self):
        self.run_digest()
        with open(mailsvc.DB_PATH, "rb") as f:
            data = f.read()
        self.assertNotIn(b"Body of", data)

    def test_second_run_sorts_nothing_new(self):
        self.run_digest()
        self.prompts.clear()
        self.assertEqual(self.run_digest(), 0)
        self.assertEqual(self.prompts, [])

    def test_without_model_only_rules_apply_and_rest_waits(self):
        n = digest.process_new(fetch=lambda r: {"text": "x"}, model=lambda p: (_ for _ in ()).throw(OSError("down")), now=NOW)
        self.assertEqual(n, 1)  # only the newsletter (rules); the rest stay unsorted for next time
        self.assertEqual(digest.digest(now=NOW)["unsorted"], 3)

    def test_dismiss(self):
        self.run_digest()
        item = digest.digest(now=NOW)["reply"][0]
        status, _ = mailsvc.handle_api("POST", "/api/mail/digest/dismiss",
                                       {"account": [item["account"]], "uidvalidity": [str(item["uidvalidity"])],
                                        "uid": [str(item["uid"])]})
        self.assertEqual(status, 200)
        self.assertEqual(digest.digest(now=NOW)["reply"], [])

    def test_bad_model_output_is_cleaned(self):
        r = digest.clean({"category": "weird", "summary": "x" * 500, "needs_reply": False,
                          "due_date": "next Friday", "amount": "abc", "is_renewal": False})
        self.assertEqual((r["category"], r["due_date"], r["amount"], len(r["summary"])), ("info", None, None, 200))

    def test_html_body_becomes_text(self):
        t = digest.body_text({"html": "<style>p{}</style><p>Hi&nbsp;there</p><p>Second</p>"})
        self.assertEqual(t, "Hi there\nSecond")


if __name__ == "__main__":
    unittest.main()
