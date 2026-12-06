"""Tests for the read-only Messages reader, on a small fake chat.db.
Run: python3 -m unittest assistant/test_imessage.py"""
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import imessage  # noqa: E402

NOW = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc)


def typedstream(text):
    b = text.encode()
    n = bytes([len(b)]) if len(b) < 0x80 else b"\x81" + len(b).to_bytes(2, "little")
    return b"\x04\x0bstreamtyped\x81\xe8\x03\x84\x01@\x84\x84\x84\x12NSAttributedString\x00\x84\x84\x08NSObject\x00\x85\x92\x84\x84\x84\x08NSString\x01\x94\x84\x01+" + n + b + b"\x86\x84"


def make_db(path):
    c = sqlite3.connect(path)
    c.executescript("""
    CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);
    CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, display_name TEXT, chat_identifier TEXT);
    CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, attributedBody BLOB, date INTEGER,
                          is_from_me INTEGER, handle_id INTEGER, associated_message_type INTEGER DEFAULT 0);
    CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);
    CREATE TABLE chat_handle_join (chat_id INTEGER, handle_id INTEGER);
    INSERT INTO handle VALUES (1, '+447700900123'), (2, 'sam@example.com');
    INSERT INTO chat VALUES (1, NULL, '+447700900123'), (2, 'Studio crew', 'chat99');
    INSERT INTO chat_handle_join VALUES (1, 1), (2, 1), (2, 2);
    """)
    t = lambda h: imessage.to_apple(NOW - timedelta(hours=h))
    rows = [(1, "Are you coming tonight?", None, t(3), 0, 1, 0, 1),
            (2, None, typedstream("Yes! What time?" + " long" * 40), t(2), 1, 0, 0, 1),
            (3, "Liked “Yes!”", None, t(1.5), 0, 1, 2000, 1),       # a tapback: left out
            (4, "Crit moved to Tuesday", None, t(5), 0, 2, 0, 2),
            (5, "Old news", None, t(24 * 10), 0, 1, 0, 1)]
    for mid, text, body, date, me, h, assoc, chat in rows:
        c.execute("INSERT INTO message VALUES (?,?,?,?,?,?,?)", (mid, text, body, date, me, h, assoc))
        c.execute("INSERT INTO chat_message_join VALUES (?,?)", (chat, mid))
    c.commit()
    c.close()


class MessagesTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = os.path.join(self.tmp.name, "chat.db")
        make_db(self.db)

    def tearDown(self):
        self.tmp.cleanup()

    def convos(self, **kw):
        return imessage.conversations(db_path=self.db, names={"700900123": "Alex"}, now=NOW, **kw)

    def test_recent_conversations(self):
        out = self.convos()
        self.assertEqual([c["chat"] for c in out], ["Alex", "Studio crew"])
        alex = out[0]
        self.assertFalse(alex["waiting_for_my_reply"])
        self.assertEqual([m["from"] for m in alex["messages"]], ["Alex", "me"])
        self.assertTrue(alex["messages"][1]["text"].startswith("Yes! What time? long"))  # from attributedBody, >127 bytes
        self.assertTrue(out[1]["waiting_for_my_reply"] and out[1]["group"])
        self.assertEqual(out[1]["messages"][0]["from"], "sam@example.com")

    def test_filters(self):
        self.assertEqual([c["chat"] for c in self.convos(person="studio")], ["Studio crew"])
        self.assertEqual([c["chat"] for c in self.convos(query="tuesday")], ["Studio crew"])
        self.assertEqual([c["chat"] for c in self.convos(days=30, query="old news")], ["Alex"])

    def test_read_only(self):
        conn = imessage._open(self.db)
        with self.assertRaises(sqlite3.OperationalError):
            conn.execute("DELETE FROM message")
        conn.close()

    def test_missing_db(self):
        with self.assertRaises(imessage.NoAccess):
            imessage.conversations(db_path=os.path.join(self.tmp.name, "nope.db"), names={})

    def test_access(self):
        self.assertEqual(imessage.access(self.db), {"ok": True, "problem": None, "chats": 2})
        self.assertFalse(imessage.access(os.path.join(self.tmp.name, "nope.db"))["ok"])

    def test_short_typedstream(self):
        self.assertEqual(imessage.decode_attributed(typedstream("hi")), "hi")
        self.assertIsNone(imessage.decode_attributed(b"junk"))


if __name__ == "__main__":
    unittest.main()
