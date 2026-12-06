"""Tests for Mac mail alerts with a fake mail server and a fake notifier.
Run: python3 -m unittest mail/test_alerts.py"""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import alerts  # noqa: E402
import digest  # noqa: E402
import mailsvc  # noqa: E402
from test_mailsvc import FakeIMAP, raw  # noqa: E402

MARKED = datetime(2026, 12, 5, 8, 0, tzinfo=timezone.utc)
NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)


class AlertsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        mailsvc.DATA_DIR = self.tmp.name
        mailsvc.DB_PATH = os.path.join(self.tmp.name, "mail.db")
        mailsvc.ACCOUNTS_PATH = os.path.join(self.tmp.name, "accounts.json")
        digest.SETTINGS_PATH = os.path.join(self.tmp.name, "digest.json")
        self.acct = {"id": "me_gmail_com", "provider": "gmail", "address": "me@gmail.com", "label": "Uni Gmail"}
        mailsvc.save_accounts([self.acct])
        self.fake = FakeIMAP({
            1: raw('"Tutor" <t@uni.ac.uk>', "Before you marked me", "Sat, 05 Dec 2026 07:00:00 +0000"),
            2: raw('"Tutor" <t@uni.ac.uk>', "Crit moved to Friday", "Sat, 05 Dec 2026 09:00:00 +0000"),
            3: raw('"Registry" <reg@uni.ac.uk>', "Enrolment", "Sat, 05 Dec 2026 10:00:00 +0000"),
            4: raw("Shop <n@shop.com>", "50% off", "Sat, 05 Dec 2026 10:30:00 +0000", bulk=True),
        })
        self.sent = []

    def tearDown(self):
        self.tmp.cleanup()

    def send(self, title, text, subtitle="", url=None):
        self.sent.append({"title": title, "text": text, "subtitle": subtitle, "url": url})

    def sync(self):
        mailsvc.sync_account(self.acct, conn_factory=lambda a: self.fake, now=NOW)

    def test_patterns(self):
        self.assertEqual(alerts.normalise(" T@Uni.ac.uk "), "t@uni.ac.uk")
        self.assertEqual(alerts.normalise("@uni.ac.uk"), "@uni.ac.uk")
        for bad in ("", "tutor", "@uni", "a b@c.com", "me@"):
            self.assertIsNone(alerts.normalise(bad), bad)
        self.assertTrue(alerts.matches("reg@uni.ac.uk", ["@uni.ac.uk"]))
        self.assertFalse(alerts.matches("x@notuni.ac.uk.evil.com", ["@uni.ac.uk"]))

    def test_important_sender_alerts_once_and_only_for_new_mail(self):
        alerts.set_important("t@uni.ac.uk", True, now=MARKED)
        self.sync()
        self.assertEqual(alerts.check_live(now=NOW, send=self.send), 1)
        self.assertEqual(len(self.sent), 1)
        n = self.sent[0]
        self.assertEqual((n["title"], n["text"], n["subtitle"]), ("Tutor", "Crit moved to Friday", "Uni Gmail"))
        self.assertTrue(n["url"].endswith("/mail/?open=me_gmail_com:7:2"))
        # Next sync: nothing again.
        self.assertEqual(alerts.check_live(now=NOW, send=self.send), 0)
        self.assertEqual(len(self.sent), 1)

    def test_domain_and_unmark(self):
        alerts.set_important("@uni.ac.uk", True, now=MARKED)
        alerts.set_important("t@uni.ac.uk", True, now=MARKED)
        alerts.set_important("t@uni.ac.uk", False)
        self.assertEqual([i["pattern"] for i in alerts.list_important()], ["@uni.ac.uk"])
        self.sync()
        alerts.check_live(now=NOW, send=self.send)
        self.assertEqual(sorted(s["text"] for s in self.sent), ["Crit moved to Friday", "Enrolment"])

    def test_burst_collapses_into_one(self):
        alerts.MAX_LIVE_PER_RUN, old = 1, alerts.MAX_LIVE_PER_RUN
        try:
            alerts.set_important("@uni.ac.uk", True, now=MARKED)
            self.sync()
            alerts.check_live(now=NOW, send=self.send)
        finally:
            alerts.MAX_LIVE_PER_RUN = old
        self.assertEqual(len(self.sent), 1)
        self.assertEqual(self.sent[0]["title"], "2 emails from important senders")

    def test_turned_off_records_but_does_not_notify(self):
        with open(digest.SETTINGS_PATH, "w") as f:
            json.dump({"alerts": False}, f)
        alerts.set_important("t@uni.ac.uk", True, now=MARKED)
        self.sync()
        self.assertEqual(alerts.check_live(now=NOW, send=self.send), 1)
        self.assertEqual(self.sent, [])

    def test_due_slot(self):
        times = ["08:00", "13:00", "18:00"]
        d = lambda h, m=0: datetime(2026, 12, 5, h, m)
        self.assertIsNone(alerts.due_slot(d(7, 59), times, None))
        self.assertEqual(alerts.due_slot(d(8, 0), times, None), "2026-12-05 08:00")
        self.assertEqual(alerts.due_slot(d(8, 59), times, None), "2026-12-05 08:00")
        self.assertIsNone(alerts.due_slot(d(9, 1), times, None))           # over an hour late
        self.assertIsNone(alerts.due_slot(d(8, 30), times, "2026-12-05 08:00"))
        self.assertEqual(alerts.due_slot(d(13, 5), times, "2026-12-05 08:00"), "2026-12-05 13:00")
        # Just after midnight, yesterday's 18:00 is long past.
        self.assertIsNone(alerts.due_slot(datetime(2026, 12, 6, 0, 10), times, None))

    def test_digest_alert_sends_once_per_slot_and_skips_when_empty(self):
        items = {"reply": [{"from": "Tutor", "subject": "Crit"}], "dates": [{}, {}], "money": []}
        build = lambda: items
        at = datetime(2026, 12, 5, 13, 2)
        self.assertEqual(alerts.check_digest(at, send=self.send, refresh=lambda: None, build=build), "2026-12-05 13:00")
        self.assertEqual(self.sent[0]["text"], "1 needs a reply, 2 dates")
        self.assertEqual(self.sent[0]["subtitle"], "Tutor: Crit")
        self.assertIsNone(alerts.check_digest(at, send=self.send, refresh=lambda: None, build=build))
        empty = lambda: {"reply": [], "dates": [], "money": []}
        alerts.check_digest(datetime(2026, 12, 5, 18, 0), send=self.send, refresh=lambda: None, build=empty)
        self.assertEqual(len(self.sent), 1)

    def test_api(self):
        st, out = mailsvc.handle_api("POST", "/api/mail/alerts/important", {"sender": ["nope"], "on": ["1"]})
        self.assertEqual(st, 400)
        st, out = mailsvc.handle_api("POST", "/api/mail/alerts/important", {"sender": ["@Uni.ac.uk"], "on": ["1"]})
        self.assertEqual((st, out["pattern"]), (200, "@uni.ac.uk"))
        st, out = mailsvc.handle_api("GET", "/api/mail/alerts", {})
        self.assertEqual([i["pattern"] for i in out["important"]], ["@uni.ac.uk"])
        self.assertEqual(out["times"], ["08:00", "13:00", "18:00"])


if __name__ == "__main__":
    unittest.main()
