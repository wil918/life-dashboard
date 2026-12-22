"""Tests for subscriptions found in email, with a fake mail server and model. Run: python3 -m unittest mail/test_subscriptions.py"""
import os
import re
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import digest  # noqa: E402
import mailsvc  # noqa: E402
import subscriptions as subs  # noqa: E402

NOW = datetime(2026, 12, 22, 12, 0, tzinfo=timezone.utc)


def mail(frm, subject, days_ago, body="", bulk=False, mid=None):
    sent = NOW - timedelta(days=days_ago)
    h = "From: %s\r\nTo: me@gmail.com\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%s>\r\n" % (
        frm, subject, format_datetime(sent), mid or "%s-%s@x" % (abs(hash((frm, subject))), days_ago))
    if bulk:
        h += "List-Unsubscribe: <mailto:u@x>\r\n"
    return (h + "\r\n" + body).encode()


class FakeIMAP:
    """Folders of {uid: raw}. Answers SEARCH ... SUBJECT the way a server does (any part of the subject)."""

    def __init__(self, folders, flags=None):
        self.folders, self.flags, self.box, self.fetches = folders, flags or {}, None, 0

    def list(self):
        return "OK", [('(%s) "/" "%s"' % (self.flags.get(n, ""), n)).encode() for n in self.folders]

    def select(self, box, readonly=False):
        assert readonly, "mailboxes must be opened read-only"
        self.box = box.strip('"')
        return ("OK" if self.box in self.folders else "NO"), [b""]

    def response(self, code):
        return code, [b"7"]

    def uid(self, cmd, *args):
        box = self.folders[self.box]
        if cmd == "SEARCH":
            m = re.search(r'SUBJECT "([^"]+)"', args[1])
            hits = [u for u, raw in box.items()
                    if not m or m.group(1).lower() in mailsvc.parse_headers(raw)["subject"].lower()]
            return "OK", [" ".join(map(str, hits)).encode()]
        assert cmd == "FETCH" and "BODY.PEEK" in args[1], "must not mark messages as read"
        self.fetches += "BODY.PEEK[]" in args[1]
        return "OK", [(b"1 (UID %d {1}" % u, box[u]) for u in map(int, args[0].split(","))]

    def logout(self):
        pass


def sub(name, kind="receipt", amount=None, currency="GBP", cycle=None, next_date=None):
    return {"name": name, "kind": kind, "amount": amount, "currency": currency, "cycle": cycle, "next_date": next_date}


class SubscriptionsTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        mailsvc.DATA_DIR = self.tmp.name
        mailsvc.DB_PATH = os.path.join(self.tmp.name, "mail.db")
        mailsvc.ACCOUNTS_PATH = os.path.join(self.tmp.name, "accounts.json")
        digest.SETTINGS_PATH = os.path.join(self.tmp.name, "digest.json")
        self.acct = {"id": "me_gmail_com", "provider": "gmail", "address": "me@gmail.com", "label": "Uni Gmail"}
        mailsvc.save_accounts([self.acct])
        self.answers, self.prompts = {}, []

    def tearDown(self):
        self.tmp.cleanup()

    def model(self, prompt):
        self.prompts.append(prompt)
        for part, found in self.answers.items():
            if part in prompt:
                if isinstance(found, Exception):
                    raise found
                return {"subscriptions": found}
        return {"subscriptions": []}

    def scan(self, folders, flags=None):
        self.imap = FakeIMAP(folders, flags)
        subs.scan(conn_factory=lambda a: self.imap, model=self.model, now=NOW)

    def names(self, tracked=()):
        return [s["name"] for s in subs.suggestions(tracked, now=NOW)["suggestions"]]

    # ---- new mail

    def test_new_mail_reads_only_receipts_and_renewals_and_keeps_no_text(self):
        inbox = {1: mail("Lumen <a@lumen.example>", "Your receipt", 2, "Secret body, £8.99", bulk=True),
                 2: mail("Tutor <t@uni.example>", "Friday's crit", 1),
                 3: mail("Peak <p@peak.example>", "See you soon", 1, "It renews at £20")}
        fake = FakeIMAP({"INBOX": inbox})
        mailsvc.sync_account(self.acct, conn_factory=lambda a: fake, now=NOW)
        store = digest.db()      # the digest spotted a renewal behind a subject that doesn't show it
        store.execute("INSERT INTO digest_items (account_id, uidvalidity, uid, category, is_renewal, source, created_at) "
                      "VALUES ('me_gmail_com', 7, 3, 'money', 1, 'm', '')")
        store.commit()
        store.close()
        self.answers = {"Your receipt": [sub("Lumen", amount=8.99, cycle="monthly")], "See you soon": [sub("Peak Gym", "renewal", 20)]}
        run = lambda: subs.process_new(fetch=lambda r: mailsvc.parse_full(inbox[r["uid"]]), model=self.model, now=NOW)
        self.assertEqual(run(), 2)
        self.assertEqual(self.names(), ["Lumen", "Peak Gym"])
        self.assertFalse(any("crit" in p for p in self.prompts))
        self.assertEqual(run(), 0)      # nothing is read twice
        with open(mailsvc.DB_PATH, "rb") as f:
            self.assertNotIn(b"Secret body", f.read())

    def test_model_stopping_leaves_the_email_for_next_time(self):
        inbox = {1: mail("Lumen <a@lumen.example>", "Your receipt", 2, "£8.99")}
        mailsvc.sync_account(self.acct, conn_factory=lambda a: FakeIMAP({"INBOX": inbox}), now=NOW)
        run = lambda: subs.process_new(fetch=lambda r: mailsvc.parse_full(inbox[r["uid"]]), model=self.model, now=NOW)
        self.answers = {"Your receipt": OSError("Ollama closed")}
        self.assertEqual(run(), 0)
        self.answers = {"Your receipt": [sub("Lumen", amount=8.99)]}
        self.assertEqual(run(), 1)

    # ---- look-back

    def test_look_back_uses_all_mail_once_and_finds_yearly(self):
        yearly = mail("Fernhill <b@fern.example>", "Your invoice", 300, "Total £48.00")
        self.answers = {"Your invoice": [sub("Fernhill Notes", amount=48, cycle="yearly")]}
        folders = {"INBOX": {5: yearly}, "[Google Mail]/All Mail": {9: yearly, 10: mail("Ann <a@b.example>", "Holiday plan", 3)}}
        self.scan(folders, {"[Google Mail]/All Mail": "\\HasNoChildren \\All"})
        self.assertEqual(len(self.prompts), 1)      # one copy of the invoice, and "Holiday plan" isn't a receipt
        s = subs.suggestions(now=NOW)
        self.assertEqual((s["suggestions"][0]["name"], s["suggestions"][0]["cycle"], s["suggestions"][0]["account_label"]),
                         ("Fernhill Notes", "yearly", "Uni Gmail"))
        self.assertEqual(s["scan"]["last"], NOW.isoformat(timespec="seconds"))
        self.scan(folders, {"[Google Mail]/All Mail": "\\All"})
        self.assertEqual(self.imap.fetches, 0)      # a second look reads nothing again

    def test_look_back_reads_only_the_newest_of_a_repeating_email(self):
        box = {i: mail("Lumen <a@lumen.example>", "Receipt %d for you" % (9000 + i), 30 * i) for i in range(1, 11)}
        box.update({50 + i: mail("Apple <no_reply@email.apple.com>", "Your receipt from Apple.", 20 * i) for i in range(1, 11)})
        self.scan({"INBOX": box})
        self.assertEqual(sum("lumen" in p for p in self.prompts), 3)
        self.assertEqual(sum("apple" in p for p in self.prompts), 10)

    def test_one_broken_account_does_not_stop_the_other(self):
        other = dict(self.acct, id="b_gmail_com", address="b@gmail.com", label="Second")
        mailsvc.save_accounts([other, self.acct])
        good = FakeIMAP({"INBOX": {1: mail("Lumen <a@lumen.example>", "Your receipt", 2, "£8.99")}})

        def connect(a):
            if a["id"] == "b_gmail_com":
                raise OSError("no route")
            return good
        self.answers = {"Your receipt": [sub("Lumen", amount=8.99)]}
        subs.scan(conn_factory=connect, model=self.model, now=NOW)
        self.assertEqual(self.names(), ["Lumen"])
        self.assertIn("Second", subs.suggestions(now=NOW)["scan"]["errors"][0])
        self.assertFalse(subs._scan["running"])

    # ---- what the model says is checked

    def test_clean(self):
        text = "Total £10.99, then EUR 1.299,00 and £48"
        out = subs.clean({"subscriptions": [
            sub("Spotify Premium", amount=10.99, next_date="2027-01-09"),
            sub("Spotify AB", amount=48),                       # the same service twice
            sub("Lumen", "renewal", amount=11.99, currency="pounds", cycle="other", next_date="2019-01-01"),
            sub("Big", amount=1299), sub("Bad", kind="advert"), "junk",
            sub("Free Weekly Letter"), sub("Offer", "trial", 48)]}, text, "2026-12-09T09:00:00+00:00")
        self.assertEqual([(o["key"], o["amount"], o["currency"], o["cycle"], o["next_date"]) for o in out],
                         [("spotify", 10.99, "GBP", None, "2027-01-09"), ("lumen", None, None, None, None), ("big", 1299.0, "GBP", None, None)])
        self.assertEqual(subs.clean("nonsense", text, "2026-12-09T09:00:00+00:00"), [])

    def test_price_change_day_is_not_a_payment_day(self):
        one = lambda cycle: subs.clean({"subscriptions": [sub("Peak", "price_change", 5, cycle=cycle, next_date="2027-02-01")]},
                                       "£5", "2026-12-09T09:00:00+00:00")[0]["next_date"]
        self.assertEqual((one("monthly"), one("yearly")), (None, "2027-02-01"))

    def test_name_key(self):
        self.assertEqual(subs.name_key("Disney+"), subs.name_key("Disney Plus"))
        self.assertEqual(subs.name_key("iCloud+ with 200 GB"), "icloud")
        self.assertNotEqual(subs.name_key("Apple Music"), subs.name_key("Apple TV+"))
        self.assertEqual(subs.name_key("Premium"), "premium")

    # ---- turning emails into suggestions

    def test_emails_from_one_service_combine(self):
        self.scan({"INBOX": {1: mail("Spotify <n@spotify.com>", "Your receipt", 70, "£11.99"),
                             2: mail("Spotify <n@spotify.com>", "Your receipt", 40, "£11.99"),
                             3: mail("Spotify <n@spotify.com>", "Your latest receipt", 10, "£12.99")}})
        self.assertEqual(self.names(), [])      # the model found nothing
        store = subs.db()
        store.execute("DELETE FROM sub_seen")
        store.commit()
        store.close()
        self.answers = {"£12.99": [sub("Spotify Premium", amount=12.99)], "£11.99": [sub("Spotify", amount=11.99)]}
        self.scan(self.imap.folders)
        s, = subs.suggestions(now=NOW)["suggestions"]
        self.assertEqual((s["amount"], s["cycle"], s["last_paid"], s["emails"]), (12.99, "monthly", "2026-12-12", 3))

    def test_cancelled_and_stopped_ones_are_left_out(self):
        self.answers = {"Quill receipt": [sub("Quill", amount=5, cycle="monthly")], "Quill has": [sub("Quill Plus", "cancelled")],
                        "Old receipt": [sub("Old", amount=5, cycle="monthly")], "Live receipt": [sub("Live", amount=5, cycle="monthly")]}
        self.scan({"INBOX": {1: mail("Q <q@q.example>", "Quill receipt", 20, "£5"), 2: mail("Q <q@q.example>", "Quill has ended: billing", 5),
                             3: mail("O <o@o.example>", "Old receipt", 200, "£5"), 4: mail("L <l@l.example>", "Live receipt", 20, "£5")}})
        self.assertEqual(self.names(), ["Live"])

    def test_already_tracked_names(self):
        self.answers = {"receipt": [sub("Apple Music", amount=5), sub("Netflix Premium", amount=5)]}
        self.scan({"INBOX": {1: mail("A <a@a.example>", "receipt", 5, "£5")}})
        s, = subs.suggestions(["netflix", "Apple"], now=NOW)["suggestions"]
        self.assertEqual((s["name"], s["similar_to"]), ("Apple Music", "Apple"))

    def test_decisions(self):
        self.answers = {"receipt": [sub("Lumen", amount=5), sub("Peak", amount=5)]}
        self.scan({"INBOX": {1: mail("A <a@a.example>", "receipt", 5, "£5")}})
        call = lambda key, d: mailsvc.handle_api("POST", "/api/mail/subscriptions/decide", {"key": [key], "decision": [d]})[0]
        self.assertEqual((call("lumen", "dismissed"), call("peak", "added"), call("peak", "nope")), (200, 200, 400))
        s = subs.suggestions(now=NOW)
        self.assertEqual(([x["name"] for x in s["suggestions"]], [x["name"] for x in s["dismissed"]]), ([], ["Lumen"]))
        call("lumen", "")
        self.assertEqual(self.names(), ["Lumen"])


if __name__ == "__main__":
    unittest.main()
