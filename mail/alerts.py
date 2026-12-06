"""Mac notifications for mail: a live one for senders you mark important, and the digest
three times a day.

Live alerts: after each sync, any new email from an important sender (an exact address,
or a whole domain written as "@example.com") gets one macOS notification. Only mail sent
after the sender was marked counts, so marking someone doesn't replay their old mail.
Each email notifies at most once.

Digest alerts: at 8:00, 13:00 and 18:00 local time the digest is refreshed and, if
anything needs you, one notification sums it up. A slot missed because the dashboard
wasn't running is still sent if it's less than an hour late; older ones are skipped.

The notification text is the sender and subject only (and the digest's counts). Like the
rest of the mail service it never reads, sends or changes anything in a mailbox.

Optional settings in mail/digest.json:
  "alerts": false                         turn every notification off
  "digest_times": ["08:00", "13:00", "18:00"]
  "dashboard_url": "http://127.0.0.1:8787"   where a clicked notification opens

If terminal-notifier is installed (brew install terminal-notifier), clicking a
notification opens that email in the dashboard. Without it, macOS's built-in
notifications are used and a click just dismisses it.
"""
import shutil
import subprocess
import sys
import threading
from datetime import datetime, timedelta, timezone

import digest
import mailsvc

SCHEMA = """
CREATE TABLE IF NOT EXISTS important_senders (
    pattern   TEXT PRIMARY KEY,      -- lower-case address, or '@domain'
    added_at  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts_sent (
    account_id   TEXT NOT NULL,
    uidvalidity  INTEGER NOT NULL,
    uid          INTEGER NOT NULL,
    sent_at      TEXT NOT NULL,
    PRIMARY KEY (account_id, uidvalidity, uid)
);
CREATE TABLE IF NOT EXISTS alert_state (
    key    TEXT PRIMARY KEY,
    value  TEXT
);
"""

DEFAULT_TIMES = ["08:00", "13:00", "18:00"]
LATE_LIMIT = timedelta(hours=1)
LOOKBACK = timedelta(days=1)    # never alert on mail older than this, whatever its state
MAX_LIVE_PER_RUN = 5            # a burst (or a first sync) collapses into one summary

_lock = threading.Lock()


def db():
    conn = mailsvc.db()
    conn.executescript(SCHEMA)
    return conn


def settings():
    s = digest.settings()
    return {"enabled": s.get("alerts", True) is not False,
            "times": s.get("digest_times") or DEFAULT_TIMES,
            "url": (s.get("dashboard_url") or "http://127.0.0.1:8787").rstrip("/")}


def normalise(pattern):
    p = (pattern or "").strip().lower()
    if p.startswith("@"):
        return p if "." in p[1:] and " " not in p else None
    return p if "@" in p and " " not in p and not p.endswith("@") else None


def matches(addr, patterns):
    addr = (addr or "").lower()
    return any(addr == p or (p.startswith("@") and addr.endswith(p)) for p in patterns)


# ---------------------------------------------------------------- important senders

def list_important():
    store = db()
    try:
        return [dict(r) for r in store.execute("SELECT * FROM important_senders ORDER BY pattern")]
    finally:
        store.close()


def set_important(pattern, on, now=None):
    p = normalise(pattern)
    if not p:
        raise ValueError("Give an email address, or a domain like @example.com")
    store = db()
    try:
        if on:
            store.execute("INSERT OR IGNORE INTO important_senders VALUES (?, ?)",
                          (p, (now or datetime.now(timezone.utc)).isoformat(timespec="seconds")))
        else:
            store.execute("DELETE FROM important_senders WHERE pattern=?", (p,))
        store.commit()
    finally:
        store.close()
    return p


# ---------------------------------------------------------------- notifying

def notify(title, text, subtitle="", url=None):
    """Show one macOS notification. Returns False where there is no way to (not a Mac)."""
    tn = shutil.which("terminal-notifier")
    try:
        if tn:
            cmd = [tn, "-title", title, "-message", text or " ", "-group", "life-dashboard-mail"]
            if subtitle:
                cmd += ["-subtitle", subtitle]
            if url:
                cmd += ["-open", url]
            subprocess.run(cmd, capture_output=True, timeout=10)
            return True
        if sys.platform == "darwin":
            # Text goes in as arguments, never spliced into the script, so a subject
            # line can't break out of the AppleScript string.
            script = ('on run argv\n'
                      'display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv)\n'
                      'end run')
            subprocess.run(["osascript", "-e", script, text or " ", title, subtitle or ""],
                           capture_output=True, timeout=10)
            return True
    except (OSError, subprocess.SubprocessError):
        pass
    return False


def _key(r):
    return "%s:%s:%s" % (r["account_id"], r["uidvalidity"], r["uid"])


def check_live(now=None, send=notify):
    """Notify about new mail from important senders. Returns how many emails it covered."""
    cfg = settings()
    now = now or datetime.now(timezone.utc)
    with _lock:
        store = db()
        try:
            senders = list(store.execute("SELECT * FROM important_senders"))
            if not senders:
                return 0
            since = (now - LOOKBACK).isoformat(timespec="seconds")
            rows = store.execute(
                "SELECT m.* FROM messages m LEFT JOIN alerts_sent a USING (account_id, uidvalidity, uid) "
                "WHERE a.uid IS NULL AND m.sent_at >= ? ORDER BY m.sent_at", (since,)).fetchall()
            hits = []
            for r in rows:
                for s in senders:
                    if matches(r["from_addr"], [s["pattern"]]) and r["sent_at"] >= s["added_at"]:
                        hits.append(r)
                        break
            if not hits:
                return 0
            if cfg["enabled"]:
                accts = {a["id"]: a for a in mailsvc.load_accounts()}
                if len(hits) > MAX_LIVE_PER_RUN:
                    names = sorted({h["from_name"] or h["from_addr"] for h in hits})
                    send("%d emails from important senders" % len(hits), ", ".join(names)[:200],
                         url=cfg["url"] + "/mail/")
                else:
                    for h in hits:
                        label = mailsvc.label_for(accts.get(h["account_id"]), h["to_addrs"]) or h["account_id"]
                        send(h["from_name"] or h["from_addr"], h["subject"], subtitle=label,
                             url=cfg["url"] + "/mail/?open=" + _key(h))
            stamp = now.isoformat(timespec="seconds")
            store.executemany("INSERT OR IGNORE INTO alerts_sent VALUES (?,?,?,?)",
                              [(h["account_id"], h["uidvalidity"], h["uid"], stamp) for h in hits])
            store.execute("DELETE FROM alerts_sent WHERE sent_at < ?",
                          ((now - timedelta(days=mailsvc.KEEP_DAYS)).isoformat(timespec="seconds"),))
            store.commit()
            return len(hits)
        finally:
            store.close()


def due_slot(now_local, times, last_sent):
    """The most recent digest slot that is due and not yet sent, or None.
    now_local is a naive local datetime; slots are 'YYYY-MM-DD HH:MM' strings."""
    best = None
    for day in (now_local.date() - timedelta(days=1), now_local.date()):
        for t in times:
            try:
                hh, mm = (int(x) for x in t.split(":"))
            except ValueError:
                continue
            at = datetime(day.year, day.month, day.day, hh, mm)
            if at <= now_local and (best is None or at > best):
                best = at
    if best is None or now_local - best > LATE_LIMIT:
        return None
    slot = best.strftime("%Y-%m-%d %H:%M")
    return None if last_sent and slot <= last_sent else slot


def digest_text(d):
    parts = []
    for key, one, many in (("reply", "needs a reply", "need a reply"), ("dates", "date", "dates"),
                           ("money", "money item", "money items")):
        n = len(d.get(key) or [])
        if n:
            parts.append("%d %s" % (n, one if n == 1 else many))
    if not parts:
        return None, None
    top = (d.get("reply") or d.get("dates") or d.get("money"))[0]
    return ", ".join(parts), "%s: %s" % (top.get("from") or top.get("from_addr"), top.get("subject"))


def check_digest(now_local=None, send=notify, refresh=None, build=None):
    """Send the digest notification if a slot is due. Returns the slot sent, or None."""
    cfg = settings()
    now_local = now_local or datetime.now()
    store = db()
    try:
        row = store.execute("SELECT value FROM alert_state WHERE key='digest_slot'").fetchone()
        slot = due_slot(now_local, cfg["times"], row["value"] if row else None)
        if not slot:
            return None
        # Claim the slot first, so a slow model run can't let a second tick send it twice.
        store.execute("INSERT OR REPLACE INTO alert_state VALUES ('digest_slot', ?)", (slot,))
        store.commit()
    finally:
        store.close()
    if not cfg["enabled"]:
        return slot
    try:
        (refresh or digest.process_new)()     # sort anything new first, so the count is current
    except Exception as e:
        print("digest refresh before alert failed:", mailsvc.friendly_error(e))
    text, subtitle = digest_text((build or digest.digest)())
    if text:
        send("Mail digest", text, subtitle=subtitle, url=cfg["url"] + "/mail/")
    return slot


def start(interval_seconds=30):
    """Watch the clock for digest slots while the dashboard server runs."""
    stop = threading.Event()

    def loop():
        while not stop.wait(interval_seconds):
            try:
                check_digest()
            except Exception as e:
                print("digest alert failed:", mailsvc.friendly_error(e))
    threading.Thread(target=loop, daemon=True, name="mail-alerts").start()
    return stop


def handle_api(method, route, query):
    q = lambda k: query.get(k, [""])[0]
    if method == "GET" and route == "alerts":
        cfg = settings()
        return 200, {"important": list_important(), "enabled": cfg["enabled"], "times": cfg["times"],
                     "clickable": bool(shutil.which("terminal-notifier"))}
    if method == "POST" and route == "alerts/important":
        try:
            p = set_important(q("sender"), q("on") != "0")
        except ValueError as e:
            return 400, {"error": str(e)}
        return 200, {"pattern": p, "important": list_important()}
    if method == "POST" and route == "alerts/test":
        ok = notify("Life dashboard", "Mail alerts are working.", url=settings()["url"] + "/mail/")
        return 200, {"shown": ok}
    return None
