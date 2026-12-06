"""Tests for mailsvc with a fake IMAP server. Run: python3 -m unittest mail/test_mailsvc.py"""
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mailsvc  # noqa: E402

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)


def raw(frm, subject, date, bulk=False):
    h = "From: %s\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%s@x>\r\n" % (frm, subject, date, abs(hash(subject)))
    if bulk:
        h += "List-Unsubscribe: <mailto:u@x>\r\n"
    return (h + "\r\n").encode()


class FakeIMAP:
    def __init__(self, messages, uidvalidity=7):
        self.messages = messages  # {uid: raw bytes}
        self.uidvalidity = uidvalidity
        self.calls = []

    def select(self, box, readonly=False):
        self.calls.append(("select", box, readonly))
        return "OK", [b"3"]

    def response(self, code):
        return code, [str(self.uidvalidity).encode()]

    def uid(self, cmd, *args):
        self.calls.append((cmd,) + args)
        if cmd == "SEARCH":
            crit = args[1]
            if crit.startswith("UID "):
                lo = int(crit[4:].split(":")[0])
                uids = [u for u in self.messages if u >= lo] or [max(self.messages)]
            else:
                uids = list(self.messages)
            return "OK", [" ".join(map(str, sorted(uids))).encode()]
        if cmd == "FETCH":
            assert "BODY.PEEK" in args[1], "must not mark messages as read"
            out = []
            for u in map(int, args[0].split(",")):
                out.append((b"%d (UID %d BODY[HEADER.FIELDS (...)] {1}" % (u, u), self.messages[u]))
                out.append(b")")
            return "OK", out
        raise AssertionError("unexpected command " + cmd)

    def logout(self):
        pass


class MailSvcTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        mailsvc.DATA_DIR = self.tmp.name
        mailsvc.DB_PATH = os.path.join(self.tmp.name, "mail.db")
        mailsvc.ACCOUNTS_PATH = os.path.join(self.tmp.name, "accounts.json")
        self.acct = {"id": "me_gmail_com", "provider": "gmail", "address": "me@gmail.com", "label": "Uni Gmail"}
        mailsvc.save_accounts([self.acct])
        self.fake = FakeIMAP({
            101: raw('"Tutor" <tutor@uni.ac.uk>', "Friday's crit", "Fri, 04 Dec 2026 10:00:00 +0000"),
            102: raw("News <news@shop.com>", "=?utf-8?q?50=25_off_=E2=80=94_today?=", "Fri, 04 Dec 2026 11:00:00 +0000", bulk=True),
        })

    def tearDown(self):
        self.tmp.cleanup()

    def sync(self):
        return mailsvc.sync_account(self.acct, conn_factory=lambda a: self.fake, now=NOW)

    def test_first_sync_is_readonly_and_stores_headers(self):
        self.assertEqual(self.sync(), 2)
        self.assertIn(("select", "INBOX", True), self.fake.calls)
        r = mailsvc.recent(include_bulk=True)
        subjects = [m["subject"] for m in r["messages"]]
        self.assertIn("Friday's crit", subjects)
        self.assertIn("50% off — today", subjects)
        self.assertEqual(r["messages"][0]["account_label"], "Uni Gmail")

    def test_bulk_hidden_by_default(self):
        self.sync()
        r = mailsvc.recent()
        self.assertEqual([m["subject"] for m in r["messages"]], ["Friday's crit"])

    def test_second_sync_only_fetches_new(self):
        self.sync()
        self.fake.messages[103] = raw("Landlord <l@x.com>", "Boiler", "Sat, 05 Dec 2026 09:00:00 +0000")
        self.fake.calls.clear()
        self.assertEqual(self.sync(), 1)
        fetch = [c for c in self.fake.calls if c[0] == "FETCH"][0]
        self.assertEqual(fetch[1], "103")

    def test_no_new_mail_fetches_nothing(self):
        self.sync()
        self.fake.calls.clear()
        self.assertEqual(self.sync(), 0)
        self.assertFalse([c for c in self.fake.calls if c[0] == "FETCH"])

    def test_uidvalidity_change_resyncs(self):
        self.sync()
        self.fake.uidvalidity = 8
        self.assertEqual(self.sync(), 2)

    def test_error_is_recorded(self):
        def boom(a):
            raise mailsvc.imaplib.IMAP4.error("AUTHENTICATIONFAILED Invalid credentials")
        with self.assertRaises(Exception):
            mailsvc.sync_account(self.acct, conn_factory=boom, now=NOW)
        status = mailsvc.accounts_status()[0]
        self.assertEqual(status["error"], "Sign-in failed: check the app password")

    def test_api_routes(self):
        self.sync()
        status, body = mailsvc.handle_api("GET", "/api/mail/recent", {"limit": ["5"]})
        self.assertEqual(status, 200)
        self.assertEqual(len(body["messages"]), 1)
        self.assertIsNone(mailsvc.handle_api("GET", "/api/frame-check", {}))


    def test_open_full_message_live_and_unread(self):
        from email.mime.multipart import MIMEMultipart
        from email.mime.text import MIMEText
        from email.mime.application import MIMEApplication
        m = MIMEMultipart("mixed")
        alt = MIMEMultipart("alternative")
        alt.attach(MIMEText("Hi, can we move the crit?", "plain"))
        alt.attach(MIMEText("<p>Hi, can we <b>move</b> the crit?</p>", "html"))
        m.attach(alt)
        att = MIMEApplication(b"%PDF-1.4 x", Name="brief.pdf")
        att["Content-Disposition"] = 'attachment; filename="brief.pdf"'
        m.attach(att)
        m["From"] = '"Tutor" <tutor@uni.ac.uk>'
        m["To"] = "me@gmail.com"
        m["Subject"] = "Crit"
        m["Date"] = "Fri, 04 Dec 2026 10:00:00 +0000"
        self.fake.messages[101] = m.as_bytes()
        msg = mailsvc.fetch_message("me_gmail_com", 7, 101, conn_factory=lambda a: self.fake)
        self.assertEqual(msg["text"].strip(), "Hi, can we move the crit?")
        self.assertIn("<b>move</b>", msg["html"])
        self.assertEqual(msg["attachments"][0]["name"], "brief.pdf")
        self.assertEqual(msg["from"][0]["addr"], "tutor@uni.ac.uk")
        self.assertIn(("select", "INBOX", True), self.fake.calls)
        self.assertFalse(os.path.exists(os.path.join(self.tmp.name, "mail.db")) and
                         b"can we move" in open(os.path.join(self.tmp.name, "mail.db"), "rb").read())

    def test_open_message_after_uidvalidity_change_fails_cleanly(self):
        with self.assertRaises(LookupError):
            mailsvc.fetch_message("me_gmail_com", 6, 101, conn_factory=lambda a: self.fake)

    def test_recent_includes_keys_to_open(self):
        self.sync()
        m = mailsvc.recent()["messages"][0]
        self.assertEqual((m["uidvalidity"], m["uid"]), (7, 101))


    def test_html_body_with_a_name_is_still_the_body(self):
        raw_msg = (b'From: a@b.com\r\nSubject: x\r\nMIME-Version: 1.0\r\n'
                   b'Content-Type: multipart/alternative; boundary="B"\r\n\r\n'
                   b'--B\r\nContent-Type: text/plain; charset=utf-8; name="body.txt"\r\n\r\nhello\r\n'
                   b'--B\r\nContent-Type: text/html; charset=utf-8; name="body.html"\r\n'
                   b'Content-Disposition: inline; filename="body.html"\r\n\r\n<p><b>hello</b></p>\r\n--B--\r\n')
        m = mailsvc.parse_full(raw_msg)
        self.assertIn("<b>hello</b>", m["html"])
        self.assertEqual(m["attachments"], [])
        self.assertFalse(m["html_from_plain"])

    def test_html_sent_as_text_plain(self):
        raw_msg = (b"From: a@b.com\r\nSubject: x\r\nContent-Type: text/plain\r\n\r\n"
                   b"<html><body><table><tr><td>Hi</td></tr></table></body></html>")
        m = mailsvc.parse_full(raw_msg)
        self.assertIn("<table>", m["html"])

    def test_plain_only_mail_gets_laid_out(self):
        raw_msg = (b"From: a@b.com\r\nSubject: x\r\nContent-Type: text/plain\r\n\r\n"
                   b"Hi <you>,\r\n\r\nSee https://example.com/a?b=1&c=2.\r\n\r\n> earlier reply")
        m = mailsvc.parse_full(raw_msg)
        self.assertTrue(m["html_from_plain"])
        self.assertIn('<a href="https://example.com/a?b=1&amp;c=2">', m["html"])
        self.assertIn("&lt;you&gt;", m["html"])
        self.assertIn("border-left", m["html"])
        self.assertTrue(m["text"].startswith("Hi"))


    def test_mail_forwarded_from_outlook_gets_its_own_tag(self):
        fwd = raw("Bank <b@bank.com>", "Statement", "Fri, 04 Dec 2026 12:00:00 +0000").replace(
            b"From:", b"To: Me <Me@Outlook.com>\r\nFrom:", 1)
        self.fake.messages[103] = fwd
        self.sync()
        labels = {m["subject"]: m["account_label"] for m in mailsvc.recent(include_bulk=True)["messages"]}
        self.assertEqual(labels["Statement"], "Outlook")
        self.assertEqual(labels["Friday's crit"], "Uni Gmail")
        acct = dict(self.acct, aliases={"me@outlook.com": "Hotmail"})
        self.assertEqual(mailsvc.label_for(acct, "me@outlook.com"), "Hotmail")


if __name__ == "__main__":
    unittest.main()
