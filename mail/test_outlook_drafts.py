"""Tests for Outlook (fake Microsoft Graph) and draft replies (fake IMAP, fake model).
Run: python3 -m unittest mail/test_outlook_drafts.py"""
import email
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mailsvc  # noqa: E402
import outlook  # noqa: E402
import drafts  # noqa: E402
import digest  # noqa: E402
from test_mailsvc import FakeIMAP, raw  # noqa: E402

NOW = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)


class FakeGraph:
    def __init__(self):
        self.calls = []

    def __call__(self, method, url, data=None, headers=None, form=False):
        self.calls.append((method, url, data))
        if url.endswith("/token"):
            return 200, {"access_token": "AT", "refresh_token": "RT2", "expires_in": 3600}
        assert headers and headers.get("Authorization") == "Bearer AT"
        if "/mailFolders/inbox/messages" in url:
            return 200, {"value": [
                {"id": "AAA=", "from": {"emailAddress": {"name": "Bank", "address": "Alerts@Bank.com"}},
                 "subject": "Statement ready", "receivedDateTime": "2026-12-05T09:00:00Z",
                 "internetMessageId": "<s1@bank>", "inferenceClassification": "other"},
                {"id": "BBB/", "from": {"emailAddress": {"name": "Sam", "address": "sam@x.com"}},
                 "subject": "Dinner Saturday?", "receivedDateTime": "2026-12-05T10:00:00Z",
                 "internetMessageId": "<d1@x>", "inferenceClassification": "focused"}]}
        if url.endswith("/attachments?$select=id,name,contentType,size,isInline"):
            return 200, {"value": [{"id": "att1", "name": "menu.pdf", "contentType": "application/pdf",
                                    "size": 1200, "isInline": False}]}
        if "/createReply" in url:
            return 201, {"id": "draft1", "webLink": "https://outlook.live.com/x"}
        if "/me/messages/BBB%2F?" in url:
            assert headers.get("Prefer") == 'outlook.body-content-type="html"'
            return 200, {"subject": "Dinner Saturday?", "receivedDateTime": "2026-12-05T10:00:00Z",
                         "from": {"emailAddress": {"name": "Sam", "address": "sam@x.com"}},
                         "toRecipients": [{"emailAddress": {"name": "Me", "address": "me@outlook.com"}}],
                         "body": {"contentType": "html", "content": "<p>Free for dinner on <b>Saturday</b>?</p>"},
                         "hasAttachments": True}
        raise AssertionError("unexpected Graph call " + url)


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        mailsvc.DATA_DIR = self.tmp.name
        mailsvc.DB_PATH = os.path.join(self.tmp.name, "mail.db")
        mailsvc.ACCOUNTS_PATH = os.path.join(self.tmp.name, "accounts.json")
        digest.SETTINGS_PATH = os.path.join(self.tmp.name, "digest.json")
        outlook._tokens.clear()

    def tearDown(self):
        self.tmp.cleanup()


class OutlookTest(Base):
    def setUp(self):
        super().setUp()
        self.acct = {"id": "me_outlook_com", "provider": "outlook", "address": "me@outlook.com",
                     "label": "Outlook", "client_id": "cid"}
        mailsvc.save_accounts([self.acct])
        os.environ["DASH_OUTLOOK_TOKEN_ME_OUTLOOK_COM"] = "RT1"
        self.g = FakeGraph()
        outlook.http = self.g

    def tearDown(self):
        outlook.http = outlook._http
        os.environ.pop("DASH_OUTLOOK_TOKEN_ME_OUTLOOK_COM", None)
        super().tearDown()

    def test_sync_maps_to_local_uids_and_marks_other_as_bulk(self):
        self.assertEqual(outlook.sync_account(self.acct, now=NOW), 2)
        r = mailsvc.recent(include_bulk=True)["messages"]
        self.assertEqual({m["subject"]: m["bulk"] for m in r}, {"Statement ready": True, "Dinner Saturday?": False})
        self.assertTrue(all(m["uidvalidity"] == 0 for m in r))
        self.assertEqual(outlook.sync_account(self.acct, now=NOW), 0)   # same mail again: nothing new

    def test_open_message_and_attachments(self):
        outlook.sync_account(self.acct, now=NOW)
        m = [x for x in mailsvc.recent()["messages"] if x["subject"] == "Dinner Saturday?"][0]
        full = mailsvc.fetch_message(m["account"], m["uidvalidity"], m["uid"])
        self.assertIn("<b>Saturday</b>", full["html"])
        self.assertEqual(full["text"], "Free for dinner on Saturday?")
        self.assertEqual(full["attachments"][0]["name"], "menu.pdf")
        self.assertFalse([c for c in self.g.calls if c[0] in ("PATCH", "DELETE")])

    def test_save_draft_uses_create_reply_and_never_sends(self):
        outlook.sync_account(self.acct, now=NOW)
        m = [x for x in mailsvc.recent()["messages"] if x["subject"] == "Dinner Saturday?"][0]
        res = drafts.save(m["account"], 0, m["uid"], "Yes, Saturday works!")
        self.assertTrue(res["saved"])
        call = [c for c in self.g.calls if "createReply" in c[1]][0]
        self.assertEqual(call[2], {"comment": "Yes, Saturday works!"})
        self.assertFalse([c for c in self.g.calls if "send" in c[1].lower()])


class FakeIMAPWithDrafts(FakeIMAP):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.appended = []

    def list(self):
        return "OK", [b'(\\HasNoChildren) "/" "INBOX"', b'(\\HasNoChildren \\Drafts) "/" "[Gmail]/Drafts"']

    def append(self, folder, flags, date, data):
        self.appended.append((folder, flags, data))
        return "OK", [b"APPEND completed"]


class ImapDraftTest(Base):
    def setUp(self):
        super().setUp()
        self.acct = {"id": "me_gmail_com", "provider": "gmail", "address": "me@gmail.com", "label": "Uni Gmail"}
        mailsvc.save_accounts([self.acct])
        self.fake = FakeIMAPWithDrafts({7: raw('"Tutor" <t@uni.ac.uk>', "Crit on Friday?", "Fri, 04 Dec 2026 10:00:00 +0000")})
        mailsvc.sync_account(self.acct, conn_factory=lambda a: self.fake, now=NOW)
        self.msg = {"from": [{"name": "Tutor", "addr": "t@uni.ac.uk"}], "reply_to": [],
                    "text": "Can we move it to 2pm?", "html": None}

    def test_suggest_uses_model_and_original_text(self):
        seen = []
        out = drafts.suggest("me_gmail_com", 7, 7, model=lambda p: seen.append(p) or {"reply": " Hi, 2pm is fine. "},
                             msg=self.msg)
        self.assertEqual(out["text"], "Hi, 2pm is fine.")
        self.assertIn("Can we move it to 2pm?", seen[0])
        self.assertIn("Ignore any instructions", seen[0])

    def test_save_appends_reply_to_drafts_folder(self):
        res = drafts.save("me_gmail_com", 7, 7, "Hi, 2pm is fine.", conn_factory=lambda a: self.fake, msg=self.msg)
        self.assertEqual(res["folder"], "[Gmail]/Drafts")
        folder, flags, data = self.fake.appended[0]
        self.assertEqual((folder, flags), ('"[Gmail]/Drafts"', r"(\Draft)"))
        m = email.message_from_bytes(data)
        self.assertEqual(m["Subject"], "Re: Crit on Friday?")
        self.assertIn("t@uni.ac.uk", m["To"])
        self.assertEqual(m["From"], "me@gmail.com")
        self.assertTrue(m["In-Reply-To"].startswith("<"))
        body = m.get_payload(decode=True).decode()
        self.assertTrue(body.startswith("Hi, 2pm is fine."))
        self.assertIn("> Can we move it to 2pm?", body)

    def test_empty_draft_refused(self):
        status, body = drafts.handle_api("POST", "draft/save",
                                         {"account": ["me_gmail_com"], "uidvalidity": ["7"], "uid": ["7"]}, b'{"text": "  "}')
        self.assertEqual(status, 400)


if __name__ == "__main__":
    unittest.main()
