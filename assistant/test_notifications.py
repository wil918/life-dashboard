"""Tests for the read-only Notification Centre reader, on a small fake database.
Run: python3 -m unittest assistant/test_notifications.py"""
import os
import plistlib
import sqlite3
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import notifications  # noqa: E402

NOW = datetime(2026, 12, 6, 12, 0, tzinfo=timezone.utc)


def make_db(path):
    c = sqlite3.connect(path)
    c.executescript("""CREATE TABLE app (app_id INTEGER PRIMARY KEY, identifier TEXT);
                       CREATE TABLE record (rec_id INTEGER PRIMARY KEY, app_id INTEGER, data BLOB, delivered_date REAL);
                       INSERT INTO app VALUES (1, 'com.burbn.instagram'), (2, 'com.apple.mail');""")
    def add(app, title, body, hours):
        data = plistlib.dumps({"app": "x", "req": {"titl": title, "body": body}}, fmt=plistlib.FMT_BINARY)
        when = (NOW - timedelta(hours=hours) - notifications.APPLE_EPOCH).total_seconds()
        c.execute("INSERT INTO record (app_id, data, delivered_date) VALUES (?,?,?)", (app, data, when))
    add(1, "maya.studio", "sent you a message: are you at the show?", 1)
    add(1, "jules", "Reacted to your story", 3)
    add(2, "Sam", "Saturday?", 2)
    add(1, "old", "ancient", 24 * 5)
    c.execute("INSERT INTO record (app_id, data, delivered_date) VALUES (1, X'00', 0)")  # junk blob
    c.commit()
    c.close()


class NotificationTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = os.path.join(self.tmp.name, "db")
        make_db(self.db)

    def tearDown(self):
        self.tmp.cleanup()

    def test_instagram_only_newest_first(self):
        out = notifications.recent("instagram", paths=[self.db], now=NOW)
        self.assertEqual([n["from"] for n in out], ["maya.studio", "jules"])
        self.assertEqual(out[0]["preview"], "sent you a message: are you at the show?")

    def test_any_app(self):
        self.assertEqual(len(notifications.recent("", paths=[self.db], now=NOW)), 3)

    def test_access(self):
        a = notifications.access(paths=[self.db])
        self.assertTrue(a["ok"] and a["instagram"])
        a = notifications.access(paths=[os.path.join(self.tmp.name, "missing", "db2", "db")])
        self.assertFalse(a["ok"])

    def test_safari_web_app_recognised_by_name(self):
        import plistlib as pl
        apps = os.path.join(self.tmp.name, "Applications")
        for name, bid in (("Instagram", "com.apple.Safari.WebApp.66FC6A0D"), ("YouTube", "com.apple.Safari.WebApp.AAAA")):
            os.makedirs(os.path.join(apps, name + ".app", "Contents"))
            with open(os.path.join(apps, name + ".app", "Contents", "Info.plist"), "wb") as f:
                pl.dump({"CFBundleIdentifier": bid, "CFBundleName": name}, f)
        orig = notifications.web_app_names
        notifications.web_app_names = lambda app_dirs=None: orig([apps])
        notifications._web_apps = None
        try:
            self.assertTrue(notifications.is_instagram("com.apple.safari.webapp.66fc6a0d"))
            self.assertFalse(notifications.is_instagram("com.apple.safari.webapp.aaaa"))
            self.assertFalse(notifications.is_instagram("com.apple.mail"))
        finally:
            notifications.web_app_names = orig
            notifications._web_apps = None

    def test_read_only(self):
        conn = notifications._open([self.db])
        with self.assertRaises(sqlite3.OperationalError):
            conn.execute("DELETE FROM record")
        conn.close()


if __name__ == "__main__":
    unittest.main()
