"""Notification previews from macOS Notification Centre, read-only, for the assistant.

Used for Instagram direct messages: when iPhone notifications are mirrored to this Mac
(iPhone Mirroring, or the app's own Mac notifications), their preview text lands in the
Notification Centre database. Only what the notification showed is there (sender and the
first line or so), not the conversation. Nothing is written, copied or kept.

Where the database lives:
  macOS 15 and later: ~/Library/Group Containers/group.com.apple.usernoted/db2/db
  older:              $(getconf DARWIN_USER_DIR)/com.apple.notificationcenter/db2/db
macOS protects it: the app running the dashboard server needs Full Disk Access, and some
macOS versions may refuse it even then. Check from the dashboard folder with:
  python3 assistant/notifications.py check
which prints whether it can be read and which apps have notifications (no message text).
"""
import os
import plistlib
import sqlite3
import subprocess
import sys
from datetime import datetime, timedelta, timezone

APPLE_EPOCH = datetime(2001, 1, 1, tzinfo=timezone.utc)
NEED_ACCESS = ("Notifications can't be read. Give Terminal Full Disk Access (System Settings > Privacy & Security > "
               "Full Disk Access), then restart the dashboard. Some macOS versions block this file even then.")
# Instagram's app ids: iOS app (mirrored from the iPhone) and anything else naming it. Guess, checked by `check`.
INSTAGRAM = ("com.burbn.instagram", "instagram")


class NoAccess(Exception):
    pass


def db_paths():
    paths = [os.path.expanduser("~/Library/Group Containers/group.com.apple.usernoted/db2/db")]
    try:
        d = subprocess.run(["getconf", "DARWIN_USER_DIR"], capture_output=True, text=True, timeout=3).stdout.strip()
        if d:
            paths.append(os.path.join(d, "com.apple.notificationcenter", "db2", "db"))
    except Exception:
        pass
    return paths


def _open(paths=None):
    denied = False
    for path in paths or db_paths():
        try:
            os.stat(path)
        except PermissionError:
            denied = True
            continue
        except FileNotFoundError:
            try:
                os.listdir(os.path.dirname(os.path.dirname(path)))
            except PermissionError:
                denied = True
            except OSError:
                pass
            continue
        try:
            conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
            conn.row_factory = sqlite3.Row
            conn.execute("SELECT 1 FROM record LIMIT 1").fetchone()
            return conn
        except sqlite3.Error as e:
            if "authoriz" in str(e) or "unable to open" in str(e):
                denied = True
                continue
            raise
    raise NoAccess(NEED_ACCESS if denied else "No Notification Centre database found on this Mac.")


def _parse(blob):
    """record.data is a binary plist: {"app": ..., "date": ..., "req": {"titl", "subt", "body"}}."""
    try:
        p = plistlib.loads(bytes(blob))
    except Exception:
        return None
    req = p.get("req") or {}
    return {"title": req.get("titl") or "", "subtitle": req.get("subt") or "", "body": req.get("body") or ""}


def _when(v):
    try:
        return APPLE_EPOCH + timedelta(seconds=float(v))
    except (TypeError, ValueError):
        return None


def is_instagram(identifier):
    ident = (identifier or "").lower()
    return any(k in ident for k in INSTAGRAM)


def recent(app="instagram", days=2, limit=40, paths=None, now=None):
    """Newest first. app: "instagram", "" for every app, or words in the app id."""
    now = now or datetime.now(timezone.utc)
    conn = _open(paths)
    try:
        since = (now - timedelta(days=max(1, min(14, days))) - APPLE_EPOCH).total_seconds()
        rows = conn.execute("""SELECT a.identifier, r.data, r.delivered_date FROM record r
                               JOIN app a ON a.app_id = r.app_id
                               WHERE r.delivered_date >= ? ORDER BY r.delivered_date DESC LIMIT 2000""",
                            (since,)).fetchall()
    finally:
        conn.close()
    out = []
    want = (app or "").lower()
    for r in rows:
        if want == "instagram" and not is_instagram(r["identifier"]):
            continue
        if want and want != "instagram" and want not in (r["identifier"] or "").lower():
            continue
        n = _parse(r["data"])
        if not n or not (n["title"] or n["body"]):
            continue
        when = _when(r["delivered_date"])
        out.append({"app": r["identifier"], "at": when.astimezone().strftime("%a %d %b %H:%M") if when else None,
                    "from": n["title"], "subtitle": n["subtitle"] or None, "preview": n["body"][:300]})
        if len(out) >= limit:
            break
    return out


def access(paths=None):
    """{"ok", "problem", "instagram"} without reading any notification text."""
    try:
        conn = _open(paths)
    except NoAccess as e:
        return {"ok": False, "problem": str(e), "instagram": False}
    except Exception as e:
        return {"ok": False, "problem": f"Notifications couldn't be read ({type(e).__name__})", "instagram": False}
    try:
        apps = [r[0] for r in conn.execute("SELECT identifier FROM app")]
    finally:
        conn.close()
    ig = any(is_instagram(a) for a in apps)
    return {"ok": True, "instagram": ig, "apps": len(apps),
            "problem": None if ig else "No Instagram notifications on this Mac yet. Turn on iPhone notifications "
                                       "on the Mac (iPhone Mirroring) and allow Instagram there."}


def check():
    a = access()
    print("Can read notifications:", "yes" if a["ok"] else "no")
    if a.get("problem"):
        print(a["problem"])
    if a["ok"]:
        conn = _open()
        try:
            rows = conn.execute("""SELECT a.identifier, COUNT(r.rec_id) n FROM app a LEFT JOIN record r USING (app_id)
                                   GROUP BY a.identifier ORDER BY n DESC""").fetchall()
        finally:
            conn.close()
        print("Apps with notifications (count, no message text shown):")
        for r in rows[:40]:
            print(f"  {r['n']:4}  {r['identifier']}{'   <- Instagram' if is_instagram(r['identifier']) else ''}")


if __name__ == "__main__":
    if sys.argv[1:] == ["check"]:
        check()
    else:
        print(__doc__)
