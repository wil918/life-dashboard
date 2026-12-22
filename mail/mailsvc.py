#!/usr/bin/env python3
"""Mail service for the dashboard: reads Gmail and iCloud inboxes over IMAP.

Step 1 of the email digest plan. Read-only: every mailbox is opened with
readonly=True and messages are fetched with BODY.PEEK, so nothing is marked
as read, moved, sent or deleted. Sync caches headers only; a full message is
fetched live when you open it and is never written to disk.

Setup (once per address):
    python3 mail/mailsvc.py add            # asks for provider, address, app password
    python3 mail/mailsvc.py list           # shows configured accounts
    python3 mail/mailsvc.py sync           # fetches new headers into mail/data/mail.db
    python3 mail/mailsvc.py remove ADDRESS

Account details live in mail/accounts.json (no secrets). App passwords live in
the macOS Keychain under the service name "life-dashboard-mail". For tests or
non-Mac machines, a password can come from an environment variable instead:
DASH_MAIL_PW_<ACCOUNT_ID> (account id upper-cased).

The dashboard server calls handle_api() for /api/mail/* routes. Uses only the
Python standard library.
"""
import base64
import email.header
import email.utils
import getpass
import imaplib
import json
import os
import re
import sqlite3
import subprocess
import sys
import threading
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ACCOUNTS_PATH = os.path.join(HERE, "accounts.json")
DATA_DIR = os.path.join(HERE, "data")
DB_PATH = os.path.join(DATA_DIR, "mail.db")
KEYCHAIN_SERVICE = "life-dashboard-mail"

PROVIDERS = {
    "gmail": {"host": "imap.gmail.com", "port": 993, "label": "Gmail"},
    "icloud": {"host": "imap.mail.me.com", "port": 993, "label": "iCloud"},
    "outlook": {"host": None, "port": None, "label": "Outlook"},   # Microsoft Graph, see outlook.py
}

FIRST_SYNC_DAYS = 14      # how far back the first sync of an account looks
MAX_PER_SYNC = 200        # newest N messages per sync, so a first run stays quick
KEEP_DAYS = 30            # cached headers older than this are pruned

_sync_lock = threading.Lock()

SCHEMA = """
CREATE TABLE IF NOT EXISTS messages (
    account_id   TEXT NOT NULL,
    uidvalidity  INTEGER NOT NULL,
    uid          INTEGER NOT NULL,
    message_id   TEXT,
    from_name    TEXT,
    from_addr    TEXT,
    subject      TEXT,
    sent_at      TEXT,          -- ISO 8601, UTC
    is_bulk      INTEGER NOT NULL DEFAULT 0,  -- has List-Unsubscribe / List-Id / Precedence: bulk
    PRIMARY KEY (account_id, uidvalidity, uid)
);
CREATE INDEX IF NOT EXISTS messages_sent_at ON messages(sent_at);
CREATE TABLE IF NOT EXISTS sync_state (
    account_id   TEXT PRIMARY KEY,
    uidvalidity  INTEGER,
    last_uid     INTEGER NOT NULL DEFAULT 0,
    last_sync    TEXT,
    last_error   TEXT
);
"""


# ---------------------------------------------------------------- accounts

def load_accounts():
    if not os.path.exists(ACCOUNTS_PATH):
        return []
    with open(ACCOUNTS_PATH) as f:
        return json.load(f).get("accounts", [])


def save_accounts(accounts):
    tmp = ACCOUNTS_PATH + ".tmp"
    with open(tmp, "w") as f:
        json.dump({"accounts": accounts}, f, indent=2)
    os.replace(tmp, ACCOUNTS_PATH)


def account_id_for(address):
    return re.sub(r"[^a-z0-9]+", "_", address.lower()).strip("_")


def get_password(account):
    env = os.environ.get("DASH_MAIL_PW_" + account["id"].upper())
    if env:
        return env
    try:
        out = subprocess.run(
            ["security", "find-generic-password", "-s", KEYCHAIN_SERVICE,
             "-a", account["address"], "-w"],
            capture_output=True, text=True, timeout=10)
    except FileNotFoundError:
        raise RuntimeError("No Keychain on this machine; set DASH_MAIL_PW_" + account["id"].upper())
    if out.returncode != 0:
        raise RuntimeError("No app password in Keychain for " + account["address"])
    return out.stdout.strip()


def store_password(address, password):
    # -U updates an existing item. The password is passed as an argument, which is
    # briefly visible to other processes of the same user; acceptable for a
    # single-user Mac, and it never touches disk.
    subprocess.run(["security", "add-generic-password", "-U", "-s", KEYCHAIN_SERVICE,
                    "-a", address, "-l", "Life dashboard mail (" + address + ")",
                    "-w", password], check=True, timeout=10)


def delete_password(address):
    subprocess.run(["security", "delete-generic-password", "-s", KEYCHAIN_SERVICE,
                    "-a", address], capture_output=True, timeout=10)


# ---------------------------------------------------------------- database

def db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.executescript(SCHEMA)
    try:
        conn.execute("ALTER TABLE messages ADD COLUMN to_addrs TEXT")   # added for forwarded-mail labels
    except sqlite3.OperationalError:
        pass
    return conn


# Mail forwarded from Outlook.com into a Gmail or iCloud inbox keeps its original
# To address, so it can be shown with its own "Outlook" tag. An account can also
# name its own aliases: "aliases": {"me@work.com": "Work"} in accounts.json.
MS_CONSUMER = re.compile(r"@(outlook|hotmail|live|msn)\.[a-z.]+$")


def label_for(account, to_addrs):
    if not account:
        return None
    base = account.get("label") or account.get("address")
    addrs = [a for a in (to_addrs or "").split(",") if a]
    for a in addrs:
        alias = (account.get("aliases") or {}).get(a)
        if alias:
            return alias
    if account.get("provider") != "outlook" and any(
            MS_CONSUMER.search(a) and a != account.get("address", "").lower() for a in addrs):
        return "Outlook"
    return base


# ---------------------------------------------------------------- parsing

def decode_header(value):
    if not value:
        return ""
    parts = []
    for text, charset in email.header.decode_header(value):
        if isinstance(text, bytes):
            try:
                text = text.decode(charset or "utf-8", errors="replace")
            except LookupError:
                text = text.decode("utf-8", errors="replace")
        parts.append(text)
    return re.sub(r"\s+", " ", "".join(parts)).strip()


def parse_headers(raw):
    msg = email.message_from_bytes(raw)
    name, addr = email.utils.parseaddr(decode_header(msg.get("From")))
    sent_at = None
    if msg.get("Date"):
        try:
            dt = email.utils.parsedate_to_datetime(msg.get("Date"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            sent_at = dt.astimezone(timezone.utc).isoformat(timespec="seconds")
        except (TypeError, ValueError):
            pass
    precedence = (msg.get("Precedence") or "").lower()
    is_bulk = bool(msg.get("List-Unsubscribe") or msg.get("List-Id")
                   or precedence in ("bulk", "list", "junk"))
    return {
        "message_id": (msg.get("Message-ID") or "").strip(),
        "from_name": name or addr,
        "from_addr": addr.lower(),
        "to_addrs": ",".join(a.lower() for _, a in email.utils.getaddresses(
            [decode_header(v) for v in (msg.get_all("To", []) + msg.get_all("Cc", []))]) if a),
        "subject": decode_header(msg.get("Subject")) or "(no subject)",
        "sent_at": sent_at,
        "is_bulk": int(is_bulk),
    }


# ---------------------------------------------------------------- IMAP sync

HEADER_FIELDS = "FROM TO CC SUBJECT DATE MESSAGE-ID LIST-UNSUBSCRIBE LIST-ID PRECEDENCE"


def _connect(account):
    p = PROVIDERS[account["provider"]]
    conn = imaplib.IMAP4_SSL(p["host"], p["port"], timeout=30)
    conn.login(account["address"], get_password(account))
    return conn


def sync_account(account, conn_factory=_connect, now=None):
    """Fetch new message headers for one account. Returns the number stored."""
    now = now or datetime.now(timezone.utc)
    store = db()
    try:
        state = store.execute("SELECT * FROM sync_state WHERE account_id=?",
                              (account["id"],)).fetchone()
        imap = conn_factory(account)
        try:
            typ, _ = imap.select("INBOX", readonly=True)
            if typ != "OK":
                raise RuntimeError("could not open INBOX")
            uidvalidity = int(imap.response("UIDVALIDITY")[1][0])
            last_uid = 0
            if state and state["uidvalidity"] == uidvalidity:
                last_uid = state["last_uid"]
            if last_uid:
                typ, data = imap.uid("SEARCH", None, "UID %d:*" % (last_uid + 1))
            else:
                since = (now - timedelta(days=FIRST_SYNC_DAYS)).strftime("%d-%b-%Y")
                typ, data = imap.uid("SEARCH", None, "SINCE " + since)
            uids = sorted(int(u) for u in (data[0] or b"").split() if int(u) > last_uid)
            uids = uids[-MAX_PER_SYNC:]
            stored = 0
            if uids:
                typ, data = imap.uid("FETCH", ",".join(map(str, uids)),
                                     "(UID BODY.PEEK[HEADER.FIELDS (%s)])" % HEADER_FIELDS)
                for item in data:
                    if not isinstance(item, tuple):
                        continue
                    m = re.search(rb"UID (\d+)", item[0])
                    if not m:
                        continue
                    h = parse_headers(item[1])
                    store.execute(
                        "INSERT OR REPLACE INTO messages (account_id, uidvalidity, uid, message_id, from_name, "
                        "from_addr, subject, sent_at, is_bulk, to_addrs) VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (account["id"], uidvalidity, int(m.group(1)), h["message_id"],
                         h["from_name"], h["from_addr"], h["subject"], h["sent_at"],
                         h["is_bulk"], h["to_addrs"]))
                    stored += 1
            new_last = max(uids) if uids else last_uid
            store.execute(
                "INSERT OR REPLACE INTO sync_state VALUES (?,?,?,?,NULL)",
                (account["id"], uidvalidity, new_last, now.isoformat(timespec="seconds")))
            cutoff = (now - timedelta(days=KEEP_DAYS)).isoformat(timespec="seconds")
            store.execute("DELETE FROM messages WHERE account_id=? AND sent_at < ?",
                          (account["id"], cutoff))
            store.commit()
            return stored
        finally:
            try:
                imap.logout()
            except Exception:
                pass
    except Exception as e:
        store.execute(
            "INSERT INTO sync_state(account_id, last_error, last_sync) VALUES (?,?,?) "
            "ON CONFLICT(account_id) DO UPDATE SET last_error=excluded.last_error, "
            "last_sync=excluded.last_sync",
            (account["id"], friendly_error(e), now.isoformat(timespec="seconds")))
        store.commit()
        raise
    finally:
        store.close()


def friendly_error(e):
    text = str(e)
    if isinstance(e, imaplib.IMAP4.error) and re.search(r"auth|login|credential|password", text, re.I):
        return "Sign-in failed: check the app password"
    if isinstance(e, OSError):
        return "Could not reach the mail server (offline?)"
    return text[:200] or type(e).__name__


def sync_all(conn_factory=_connect):
    results = {}
    with _sync_lock:
        for acct in load_accounts():
            try:
                if acct["provider"] == "outlook":
                    import outlook
                    results[acct["id"]] = {"ok": True, "new": outlook.sync_account(acct)}
                    continue
                results[acct["id"]] = {"ok": True, "new": sync_account(acct, conn_factory)}
            except Exception as e:
                results[acct["id"]] = {"ok": False, "error": friendly_error(e)}
    return results


# ---------------------------------------------------------------- full message

MAX_TEXT_CHARS = 1_000_000  # cap a single body so a huge mail can't stall the page
LOOKS_LIKE_HTML = re.compile(r"^\s*(<!doctype html|<html[\s>])|</(div|table|p|body)>", re.I)
URL_RE = re.compile(r"(https?://[^\s<>\"']+[^\s<>\"'.,;:!?)\]])")


def plain_to_html(text):
    """Lay out a plain-text email as simple HTML: paragraphs, line breaks, clickable links,
    and quoted replies (lines starting with >) set off in grey."""
    import html as html_mod
    blocks = []
    for para in re.split(r"\n\s*\n", text.replace("\r\n", "\n").strip()):
        lines = para.split("\n")
        quoted = all(l.lstrip().startswith(">") for l in lines if l.strip())
        if quoted:
            lines = [re.sub(r"^\s*>\s?", "", l) for l in lines]
        body = "<br>".join(URL_RE.sub(r'<a href="\1">\1</a>', html_mod.escape(l, quote=False)) for l in lines)
        style = ' style="color:#666;border-left:3px solid #ddd;padding-left:10px;margin-left:0"' if quoted else ""
        blocks.append("<p%s>%s</p>" % (style, body))
    return ('<div style="font-size:15px;line-height:1.55;max-width:46em">%s</div>' % "".join(blocks))


def _part_text(part):
    payload = part.get_payload(decode=True) or b""
    charset = part.get_content_charset() or "utf-8"
    try:
        return payload.decode(charset, errors="replace")
    except LookupError:
        return payload.decode("utf-8", errors="replace")


def parse_full(raw):
    """Split a full RFC 822 message into display fields, text, HTML and attachment list."""
    msg = email.message_from_bytes(raw)
    text = html = None
    attachments, inline_images = [], {}
    for part in msg.walk():
        if part.is_multipart():
            continue
        ctype = part.get_content_type()
        disp = (part.get("Content-Disposition") or "").lower()
        filename = decode_header(part.get_filename()) if part.get_filename() else None
        if ctype.startswith("image/") and part.get("Content-ID") and "attachment" not in disp:
            # cid: images referenced by the HTML; inlined as data: URLs (they are already local)
            data = part.get_payload(decode=True) or b""
            if len(data) <= 2_000_000:
                cid = part.get("Content-ID").strip("<> ")
                inline_images[cid] = "data:%s;base64,%s" % (ctype, base64.b64encode(data).decode())
            continue
        # Only an explicit "attachment" makes a body part an attachment. Some senders put a
        # name= on their HTML or text body; treating that as an attachment hid the formatted
        # version and left only plain text.
        is_body_type = ctype in ("text/plain", "text/html")
        if "attachment" in disp or (filename and not is_body_type):
            data = part.get_payload(decode=True) or b""
            attachments.append({"name": filename or "(unnamed)", "type": ctype, "size": len(data)})
            continue
        if ctype == "text/plain" and text is None:
            text = _part_text(part)[:MAX_TEXT_CHARS]
        elif ctype == "text/html" and html is None:
            html = _part_text(part)[:MAX_TEXT_CHARS]
    if html is None and text and LOOKS_LIKE_HTML.search(text[:2000]):
        # mislabelled: an HTML body sent as text/plain
        html, text = text, None
    if html is None and text:
        html = plain_to_html(text)
        formatted_from_plain = True
    else:
        formatted_from_plain = False
    if html:
        for cid, url in inline_images.items():
            html = html.replace("cid:" + cid, url)

    def addrs(field):
        return [{"name": n or a, "addr": a} for n, a in
                email.utils.getaddresses([decode_header(v) for v in msg.get_all(field, [])]) if a]

    h = parse_headers(raw)
    return {
        "subject": h["subject"], "sent_at": h["sent_at"],
        "from": addrs("From"), "to": addrs("To"), "cc": addrs("Cc"), "reply_to": addrs("Reply-To"),
        "text": text, "html": html, "attachments": attachments,
        "html_from_plain": formatted_from_plain,
    }


def fetch_message(account_id, uidvalidity, uid, conn_factory=None):
    """Fetch one full message live from the server. BODY.PEEK keeps it unread; nothing is stored."""
    conn_factory = conn_factory or _connect
    acct = next((a for a in load_accounts() if a["id"] == account_id), None)
    if not acct:
        raise LookupError("unknown account")
    if acct["provider"] == "outlook":
        import outlook
        return outlook.fetch_message(acct, uid)
    imap = conn_factory(acct)
    try:
        typ, _ = imap.select("INBOX", readonly=True)
        if typ != "OK":
            raise RuntimeError("could not open INBOX")
        if int(imap.response("UIDVALIDITY")[1][0]) != int(uidvalidity):
            raise LookupError("this inbox changed since the last sync; sync and try again")
        typ, data = imap.uid("FETCH", str(int(uid)), "(UID BODY.PEEK[])")
        for item in data or []:
            if isinstance(item, tuple):
                return parse_full(item[1])
        raise LookupError("message no longer in the inbox")
    finally:
        try:
            imap.logout()
        except Exception:
            pass


# ---------------------------------------------------------------- API

def accounts_status():
    store = db()
    try:
        out = []
        for a in load_accounts():
            s = store.execute("SELECT last_sync, last_error FROM sync_state WHERE account_id=?",
                              (a["id"],)).fetchone()
            out.append({
                "id": a["id"], "address": a["address"], "provider": a["provider"],
                "label": a.get("label") or a["address"],
                "last_sync": s["last_sync"] if s else None,
                "error": s["last_error"] if s else None,
            })
        return out
    finally:
        store.close()


def recent(limit=30, include_bulk=False):
    accts = {a["id"]: a for a in load_accounts()}
    store = db()
    try:
        q = "SELECT * FROM messages"
        if not include_bulk:
            q += " WHERE is_bulk=0"
        q += " ORDER BY sent_at DESC LIMIT ?"
        rows = store.execute(q, (limit,)).fetchall()
        counts = store.execute(
            "SELECT account_id, SUM(is_bulk=0) AS people, SUM(is_bulk) AS bulk "
            "FROM messages WHERE sent_at >= ? GROUP BY account_id",
            ((datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds"),)
        ).fetchall()
        return {
            "messages": [{
                "account": r["account_id"], "uidvalidity": r["uidvalidity"], "uid": r["uid"],
                "account_label": label_for(accts.get(r["account_id"]), r["to_addrs"]) or r["account_id"],
                "from": r["from_name"], "from_addr": r["from_addr"],
                "subject": r["subject"], "sent_at": r["sent_at"], "bulk": bool(r["is_bulk"]),
            } for r in rows],
            "last_24h": {c["account_id"]: {"people": c["people"] or 0, "bulk": c["bulk"] or 0}
                         for c in counts},
        }
    finally:
        store.close()


def handle_api(method, path, query, body=b""):
    """Route /api/mail/* requests. Returns (status, dict) or None if not ours."""
    if not path.startswith("/api/mail/"):
        return None
    route = path[len("/api/mail/"):]
    if method == "GET" and route == "accounts":
        return 200, {"accounts": accounts_status()}
    if method == "GET" and route == "recent":
        try:
            limit = max(1, min(200, int(query.get("limit", ["30"])[0])))
        except ValueError:
            limit = 30
        bulk = query.get("bulk", ["0"])[0] == "1"
        return 200, recent(limit, bulk)
    if method == "GET" and route == "message":
        try:
            aid = query.get("account", [""])[0]
            out = fetch_message(aid, int(query.get("uidvalidity", ["0"])[0]), int(query.get("uid", ["0"])[0]))
            acct = next((a for a in load_accounts() if a["id"] == aid), {})
            out["account_label"] = acct.get("label") or acct.get("address") or aid
            return 200, out
        except (LookupError, ValueError) as e:
            return 404, {"error": str(e)}
        except Exception as e:
            return 502, {"error": friendly_error(e)}
    if route.startswith("draft/"):
        import drafts
        res = drafts.handle_api(method, route, query, body)
        if res is not None:
            return res
    if route.startswith("alerts"):
        import alerts
        res = alerts.handle_api(method, route, query)
        if res is not None:
            return res
    if route.startswith("subscriptions"):
        import subscriptions
        res = subscriptions.handle_api(method, route, query)
        if res is not None:
            return res
    if route.startswith("digest"):
        import digest
        res = digest.handle_api(method, route, query)
        if res is not None:
            return res
    if route.startswith("suggestions"):
        import suggest
        res = suggest.handle_api(method, route, body)
        if res is not None:
            return res
    if method == "POST" and route == "sync":
        results = sync_all()
        _live_alerts()
        import digest
        digest.run_in_background()
        import suggest
        suggest.run_in_background()
        return 200, {"results": results}
    return 404, {"error": "unknown mail route"}


def _live_alerts():
    try:
        import alerts
        alerts.check_live()
    except Exception as e:
        print("mail alert failed:", friendly_error(e))


def start_background_sync(interval_minutes=5):
    """Sync every few minutes while the dashboard server runs. Five, not fifteen,
    because an important sender's alert is only as live as the last sync."""
    import alerts
    alerts.start()
    def loop():
        while True:
            if load_accounts():
                sync_all()
                _live_alerts()   # before the model run, which can take minutes
                try:
                    import digest
                    digest.process_new()   # sorts new mail with the local model, if it is running
                    import subscriptions
                    subscriptions.process_new()   # receipts and renewals, for the trackers page
                except Exception as e:
                    print("digest run failed:", friendly_error(e))
                try:
                    import suggest
                    suggest.process_new()  # dates in emails -> suggested tasks
                except Exception as e:
                    print("task suggestions failed:", friendly_error(e))
            stop.wait(interval_minutes * 60)
    stop = threading.Event()
    threading.Thread(target=loop, daemon=True, name="mail-sync").start()
    return stop


# ---------------------------------------------------------------- CLI

def add_outlook(accounts):
    import outlook
    print("Outlook needs a free app registration first; see the top of mail/outlook.py.")
    client_id = input("Application (client) ID: ").strip()
    label = input("Short label for the dashboard (e.g. Outlook) [address]: ").strip()
    address, refresh, _ = outlook.device_sign_in(client_id)
    outlook._keychain_set(address, refresh)
    acct = {"id": account_id_for(address), "provider": "outlook", "address": address,
            "label": label or address, "client_id": client_id}
    save_accounts([a for a in accounts if a["id"] != acct["id"]] + [acct])
    print("Signed in as %s. Checking mail..." % address)
    try:
        print("Connected. Fetched %d message headers." % outlook.sync_account(acct))
    except Exception as e:
        print("Saved, but the first sync failed: " + friendly_error(e))


def cli(argv):
    cmd = argv[0] if argv else "help"
    accounts = load_accounts()
    if cmd == "add":
        provider = input("Provider (gmail / icloud / outlook): ").strip().lower()
        if provider not in PROVIDERS:
            sys.exit("Provider must be gmail, icloud or outlook.")
        if provider == "outlook":
            return add_outlook(accounts)
        address = input("Email address: ").strip()
        label = input("Short label for the dashboard (e.g. Uni Gmail) [address]: ").strip()
        print("Paste the app password (not your normal password). It goes to the macOS Keychain.")
        password = getpass.getpass("App password: ").replace(" ", "")
        store_password(address, password)
        acct = {"id": account_id_for(address), "provider": provider,
                "address": address, "label": label or address}
        accounts = [a for a in accounts if a["id"] != acct["id"]] + [acct]
        save_accounts(accounts)
        print("Checking sign-in...")
        try:
            n = sync_account(acct)
            print("Connected. Fetched %d message headers." % n)
        except Exception as e:
            print("Saved, but sign-in failed: " + friendly_error(e))
    elif cmd == "list":
        for a in accounts_status():
            print("%-8s %-35s %-20s last sync %s%s" % (
                a["provider"], a["address"], a["label"], a["last_sync"] or "never",
                ("  ERROR: " + a["error"]) if a["error"] else ""))
        if not accounts:
            print("No accounts yet. Run: python3 mail/mailsvc.py add")
    elif cmd == "sync":
        for k, v in sync_all().items():
            print(k, "->", ("%d new" % v["new"]) if v["ok"] else "ERROR: " + v["error"])
    elif cmd == "remove" and len(argv) > 1:
        aid = account_id_for(argv[1])
        save_accounts([a for a in accounts if a["id"] != aid])
        delete_password(argv[1])
        try:
            import outlook
            outlook.delete_token(argv[1])
        except Exception:
            pass
        store = db()
        store.execute("DELETE FROM messages WHERE account_id=?", (aid,))
        store.execute("DELETE FROM sync_state WHERE account_id=?", (aid,))
        store.commit()
        print("Removed", argv[1])
    else:
        print(__doc__)


if __name__ == "__main__":
    cli(sys.argv[1:])
