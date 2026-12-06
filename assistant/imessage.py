"""Apple Messages (iMessage and SMS), read-only, for the assistant.

Reads ~/Library/Messages/chat.db on this Mac with SQLite in read-only mode. Nothing is
written, copied or kept: each question reads what it needs, and the text goes only to
the model running on this Mac. There is no way to send a message from here.

macOS protects that file. The app that runs the dashboard server (Terminal, if you use
start.command) needs Full Disk Access: System Settings > Privacy & Security >
Full Disk Access, switch on Terminal, then restart the dashboard.

Contact names come from the Contacts database next to it (same permission), if readable.
"""
import glob
import os
import re
import sqlite3
from datetime import datetime, timedelta, timezone

CHAT_DB = os.path.expanduser("~/Library/Messages/chat.db")
CONTACTS_GLOB = os.path.expanduser("~/Library/Application Support/AddressBook/Sources/*/AddressBook-v22.abcddb")
APPLE_EPOCH = datetime(2001, 1, 1, tzinfo=timezone.utc)
NEED_ACCESS = ("Messages can't be read yet. Give Terminal Full Disk Access (System Settings > Privacy & Security > "
               "Full Disk Access), then restart the dashboard.")


class NoAccess(Exception):
    pass


def _open(path):
    try:
        os.stat(path)
    except PermissionError:
        raise NoAccess(NEED_ACCESS)          # macOS hides the file without Full Disk Access
    except FileNotFoundError:
        try:
            os.listdir(os.path.dirname(path))
        except PermissionError:
            raise NoAccess(NEED_ACCESS)
        except FileNotFoundError:
            pass
        raise NoAccess("Messages isn't set up on this Mac." if path == CHAT_DB else "not found")
    try:
        conn = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
        conn.row_factory = sqlite3.Row
        conn.execute("SELECT 1 FROM sqlite_master LIMIT 1").fetchone()
        return conn
    except sqlite3.Error as e:
        if "authoriz" in str(e) or "unable to open" in str(e):
            raise NoAccess(NEED_ACCESS)
        raise


def apple_time(v):
    """message.date: nanoseconds since 2001 on current macOS (seconds on very old ones)."""
    if not v:
        return None
    secs = v / 1e9 if v > 1e11 else v
    return APPLE_EPOCH + timedelta(seconds=secs)


def to_apple(dt):
    return int((dt - APPLE_EPOCH).total_seconds() * 1e9)


def decode_attributed(blob):
    """Text from message.attributedBody (an NSAttributedString in Apple's typedstream format).
    Recent macOS often leaves message.text empty and keeps the words only here."""
    if not blob:
        return None
    blob = bytes(blob)
    i = blob.find(b"NSString")
    if i < 0:
        return None
    rest = blob[i + len(b"NSString") + 5:]
    if not rest:
        return None
    if rest[0] == 0x81:
        n, start = int.from_bytes(rest[1:3], "little"), 3
    elif rest[0] == 0x82:
        n, start = int.from_bytes(rest[1:4], "little"), 4
    else:
        n, start = rest[0], 1
    return rest[start:start + n].decode("utf-8", "replace") or None


def _digits(s):
    d = re.sub(r"\D", "", s or "")
    return d[-9:] if len(d) >= 9 else d


def contact_names(paths=None):
    """{normalised phone or lower-case email: name}. Empty if Contacts can't be read."""
    names = {}
    for path in paths if paths is not None else glob.glob(CONTACTS_GLOB):
        try:
            c = _open(path)
        except Exception:
            continue
        try:
            people = {r["Z_PK"]: " ".join(x for x in (r["ZFIRSTNAME"], r["ZLASTNAME"]) if x) or r["ZORGANIZATION"]
                      for r in c.execute("SELECT Z_PK, ZFIRSTNAME, ZLASTNAME, ZORGANIZATION FROM ZABCDRECORD")}
            for r in c.execute("SELECT ZOWNER, ZFULLNUMBER FROM ZABCDPHONENUMBER"):
                if people.get(r["ZOWNER"]) and _digits(r["ZFULLNUMBER"]):
                    names[_digits(r["ZFULLNUMBER"])] = people[r["ZOWNER"]]
            for r in c.execute("SELECT ZOWNER, ZADDRESS FROM ZABCDEMAILADDRESS"):
                if people.get(r["ZOWNER"]) and r["ZADDRESS"]:
                    names[r["ZADDRESS"].lower()] = people[r["ZOWNER"]]
        except sqlite3.Error:
            pass
        finally:
            c.close()
    return names


def _who(handle, names):
    if not handle:
        return "unknown"
    return names.get(handle.lower()) or names.get(_digits(handle)) or handle


def conversations(days=2, query="", person="", per_chat=8, limit=15, db_path=None, names=None, now=None):
    """Recent conversations, newest first, each with its last few messages."""
    now = now or datetime.now(timezone.utc)
    names = contact_names() if names is None else names
    conn = _open(db_path or CHAT_DB)
    try:
        since = to_apple(now - timedelta(days=max(1, min(30, days))))
        rows = conn.execute("""
            SELECT m.ROWID id, m.text, m.attributedBody, m.date, m.is_from_me, h.id handle,
                   c.ROWID chat_id, c.display_name, c.chat_identifier
            FROM message m
            JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
            JOIN chat c ON c.ROWID = cmj.chat_id
            LEFT JOIN handle h ON h.ROWID = m.handle_id
            WHERE m.date >= ? AND (m.associated_message_type IS NULL OR m.associated_message_type = 0)
            ORDER BY m.date DESC LIMIT 3000""", (since,)).fetchall()
        members = {}
        for r in conn.execute("SELECT chj.chat_id, h.id FROM chat_handle_join chj JOIN handle h ON h.ROWID = chj.handle_id"):
            members.setdefault(r[0], []).append(r[1])
    finally:
        conn.close()

    chats = {}
    for r in rows:
        text = r["text"] or decode_attributed(r["attributedBody"])
        if not text or text == "￼":       # attachment only
            text = "[attachment]"
        c = chats.setdefault(r["chat_id"], {"r": r, "msgs": []})
        c["msgs"].append({"from": "me" if r["is_from_me"] else _who(r["handle"], names),
                          "at": apple_time(r["date"]).astimezone().strftime("%a %d %b %H:%M"),
                          "text": text.strip()[:500]})
    q, p = query.lower().split(), person.lower().strip()
    out = []
    for cid, c in chats.items():
        r = c["r"]
        people = [_who(h, names) for h in members.get(cid, [])] or [_who(r["chat_identifier"], names)]
        title = r["display_name"] or ", ".join(people)
        if p and p not in title.lower() and not any(p in x.lower() for x in people):
            continue
        if q and not any(all(w in m["text"].lower() for w in q) for m in c["msgs"]):
            continue
        msgs = list(reversed(c["msgs"][:per_chat]))
        out.append({"chat": title, "group": len(people) > 1,
                    "waiting_for_my_reply": c["msgs"][0]["from"] != "me",
                    "messages": msgs})
        if len(out) >= limit:
            break
    return out


def access(db_path=None):
    """{"ok": bool, "problem": str|None, "chats": int} without reading any message text."""
    try:
        conn = _open(db_path or CHAT_DB)
    except NoAccess as e:
        return {"ok": False, "problem": str(e)}
    except Exception as e:
        return {"ok": False, "problem": f"Messages couldn't be read ({type(e).__name__})"}
    try:
        n = conn.execute("SELECT COUNT(*) FROM chat").fetchone()[0]
        return {"ok": True, "problem": None, "chats": n}
    except sqlite3.Error as e:
        return {"ok": False, "problem": f"Messages couldn't be read ({e})"}
    finally:
        conn.close()
