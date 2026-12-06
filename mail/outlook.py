"""Outlook.com mail through Microsoft Graph (step 3 of the email digest plan).

Microsoft no longer accepts passwords for Outlook.com mail apps, so this signs in
once with a Microsoft "device code": you open a web page, type a short code, and
approve. The refresh token it returns goes to the macOS Keychain.

It needs a free app registration with your Microsoft account (one time):
  1. Go to https://entra.microsoft.com and sign in with your Outlook account.
  2. Applications > App registrations > New registration. Name it "Life dashboard".
     Supported account types: "Personal Microsoft accounts only". Register.
  3. Copy the "Application (client) ID".
  4. Authentication > Advanced settings > "Allow public client flows": Yes. Save.
Then run: python3 mail/mailsvc.py add   (choose outlook and paste the client ID)

Permissions asked for: Mail.ReadWrite (read mail, and save drafts you asked for),
User.Read (your address), offline_access (stay signed in). Nothing here sends,
moves or deletes mail. Reading a message through Graph does not mark it as read.

Messages get small local numbers (uid) so the rest of the dashboard can treat
Outlook like the IMAP inboxes; uidvalidity is always 0 for Outlook.
"""
import base64
import json
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import mailsvc

AUTHORITY = "https://login.microsoftonline.com/consumers/oauth2/v2.0"
GRAPH = "https://graph.microsoft.com/v1.0"
SCOPES = "offline_access User.Read Mail.ReadWrite"
KEYCHAIN_SERVICE = "life-dashboard-mail-outlook"

SCHEMA = """
CREATE TABLE IF NOT EXISTS outlook_ids (
    account_id  TEXT NOT NULL,
    uid         INTEGER PRIMARY KEY AUTOINCREMENT,
    graph_id    TEXT NOT NULL,
    UNIQUE (account_id, graph_id)
);
"""

_tokens = {}   # account id -> (access token, expiry epoch); in memory only


class GraphError(Exception):
    pass


# ---------------------------------------------------------------- http

def _http(method, url, data=None, headers=None, form=False):
    headers = dict(headers or {})
    body = None
    if data is not None:
        if form:
            body = urllib.parse.urlencode(data).encode()
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        else:
            body = json.dumps(data).encode()
            headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, {"error": raw.decode(errors="replace")[:200]}


http = _http   # replaced in tests


# ---------------------------------------------------------------- tokens

def _keychain_get(address):
    import os
    env = os.environ.get("DASH_OUTLOOK_TOKEN_" + mailsvc.account_id_for(address).upper())
    if env:
        return env
    out = subprocess.run(["security", "find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", address, "-w"],
                         capture_output=True, text=True, timeout=10)
    if out.returncode != 0:
        raise GraphError("Not signed in to Outlook. Run: python3 mail/mailsvc.py add")
    return out.stdout.strip()


def _keychain_set(address, token):
    try:
        subprocess.run(["security", "add-generic-password", "-U", "-s", KEYCHAIN_SERVICE, "-a", address,
                        "-l", "Life dashboard Outlook (" + address + ")", "-w", token],
                       check=True, timeout=10, capture_output=True)
    except FileNotFoundError:
        pass  # no Keychain (tests / non-Mac): token lives in memory for this run only


def delete_token(address):
    subprocess.run(["security", "delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", address],
                   capture_output=True, timeout=10)


def device_sign_in(client_id, show=print):
    """Interactive sign-in. Returns (address, refresh_token)."""
    status, dc = http("POST", AUTHORITY + "/devicecode", {"client_id": client_id, "scope": SCOPES}, form=True)
    if status != 200:
        raise GraphError(dc.get("error_description") or dc.get("error") or "device code request failed")
    show(dc.get("message") or "Open %s and enter the code %s" % (dc["verification_uri"], dc["user_code"]))
    deadline = time.time() + int(dc.get("expires_in", 900))
    interval = int(dc.get("interval", 5))
    while time.time() < deadline:
        time.sleep(interval)
        status, tok = http("POST", AUTHORITY + "/token", {
            "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
            "client_id": client_id, "device_code": dc["device_code"]}, form=True)
        if status == 200:
            status, me = http("GET", GRAPH + "/me?$select=mail,userPrincipalName",
                              headers={"Authorization": "Bearer " + tok["access_token"]})
            address = (me.get("mail") or me.get("userPrincipalName") or "").lower()
            return address, tok["refresh_token"], tok
        err = tok.get("error")
        if err == "authorization_pending":
            continue
        if err == "slow_down":
            interval += 5
            continue
        raise GraphError(tok.get("error_description") or err or "sign-in failed")
    raise GraphError("The sign-in code expired. Run add again.")


def access_token(account):
    cached = _tokens.get(account["id"])
    if cached and cached[1] > time.time() + 60:
        return cached[0]
    refresh = _keychain_get(account["address"])
    status, tok = http("POST", AUTHORITY + "/token", {
        "grant_type": "refresh_token", "client_id": account["client_id"],
        "refresh_token": refresh, "scope": SCOPES}, form=True)
    if status != 200:
        raise GraphError("Outlook sign-in expired: run python3 mail/mailsvc.py add again (%s)"
                         % (tok.get("error") or status))
    if tok.get("refresh_token") and tok["refresh_token"] != refresh:
        _keychain_set(account["address"], tok["refresh_token"])   # Microsoft rotates refresh tokens
    _tokens[account["id"]] = (tok["access_token"], time.time() + int(tok.get("expires_in", 3600)))
    return tok["access_token"]


def graph(account, method, path, data=None, extra_headers=None):
    headers = {"Authorization": "Bearer " + access_token(account)}
    headers.update(extra_headers or {})
    url = path if path.startswith("http") else GRAPH + path
    status, body = http(method, url, data, headers=headers)
    if status >= 400:
        err = body.get("error")
        msg = err.get("message") if isinstance(err, dict) else err
        raise GraphError("Outlook: %s" % (msg or status))
    return body


# ---------------------------------------------------------------- local ids

def _db():
    conn = mailsvc.db()
    conn.executescript(SCHEMA)
    return conn


def local_uid(store, account_id, graph_id):
    store.execute("INSERT OR IGNORE INTO outlook_ids (account_id, graph_id) VALUES (?,?)", (account_id, graph_id))
    return store.execute("SELECT uid FROM outlook_ids WHERE account_id=? AND graph_id=?",
                         (account_id, graph_id)).fetchone()[0]


def graph_id(account_id, uid):
    store = _db()
    try:
        row = store.execute("SELECT graph_id FROM outlook_ids WHERE account_id=? AND uid=?",
                            (account_id, int(uid))).fetchone()
    finally:
        store.close()
    if not row:
        raise LookupError("message not found; sync and try again")
    return row[0]


# ---------------------------------------------------------------- sync

def _addr(r):
    e = (r or {}).get("emailAddress") or {}
    return {"name": e.get("name") or e.get("address") or "", "addr": (e.get("address") or "").lower()}


def sync_account(account, now=None):
    now = now or datetime.now(timezone.utc)
    store = _db()
    try:
        state = store.execute("SELECT * FROM sync_state WHERE account_id=?", (account["id"],)).fetchone()
        since = now - timedelta(days=mailsvc.FIRST_SYNC_DAYS)
        if state and state["last_sync"] and not state["last_error"]:
            since = datetime.fromisoformat(state["last_sync"]) - timedelta(minutes=10)  # overlap; ids dedupe
        query = urllib.parse.urlencode({
            "$select": "id,from,subject,receivedDateTime,internetMessageId,inferenceClassification",
            "$filter": "receivedDateTime ge %s" % since.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "$orderby": "receivedDateTime desc", "$top": "50"})
        url = "/me/mailFolders/inbox/messages?" + query
        stored = 0
        while url and stored < mailsvc.MAX_PER_SYNC:
            page = graph(account, "GET", url)
            for m in page.get("value", []):
                uid = local_uid(store, account["id"], m["id"])
                exists = store.execute("SELECT 1 FROM messages WHERE account_id=? AND uidvalidity=0 AND uid=?",
                                       (account["id"], uid)).fetchone()
                frm = _addr(m.get("from"))
                sent = m.get("receivedDateTime")
                if sent:
                    sent = datetime.fromisoformat(sent.replace("Z", "+00:00")).isoformat(timespec="seconds")
                store.execute("INSERT OR REPLACE INTO messages (account_id, uidvalidity, uid, message_id, "
                              "from_name, from_addr, subject, sent_at, is_bulk) VALUES (?,?,?,?,?,?,?,?,?)", (
                    account["id"], 0, uid, m.get("internetMessageId") or "", frm["name"], frm["addr"],
                    m.get("subject") or "(no subject)", sent,
                    int(m.get("inferenceClassification") == "other")))   # Outlook's "Other" tab = bulk
                stored += 0 if exists else 1
            url = page.get("@odata.nextLink")
        store.execute("INSERT OR REPLACE INTO sync_state VALUES (?,?,?,?,NULL)",
                      (account["id"], 0, 0, now.isoformat(timespec="seconds")))
        cutoff = (now - timedelta(days=mailsvc.KEEP_DAYS)).isoformat(timespec="seconds")
        store.execute("DELETE FROM messages WHERE account_id=? AND sent_at < ?", (account["id"], cutoff))
        store.commit()
        return stored
    except Exception as e:
        store.execute(
            "INSERT INTO sync_state(account_id, last_error, last_sync) VALUES (?,?,?) "
            "ON CONFLICT(account_id) DO UPDATE SET last_error=excluded.last_error, last_sync=excluded.last_sync",
            (account["id"], mailsvc.friendly_error(e), now.isoformat(timespec="seconds")))
        store.commit()
        raise
    finally:
        store.close()


# ---------------------------------------------------------------- full message

def fetch_message(account, uid):
    gid = graph_id(account["id"], uid)
    q = urllib.parse.quote(gid, safe="")
    m = graph(account, "GET", "/me/messages/%s?$select=subject,from,toRecipients,ccRecipients,replyTo,"
              "receivedDateTime,body,uniqueBody,hasAttachments" % q,
              extra_headers={"Prefer": 'outlook.body-content-type="html"'})
    html = (m.get("body") or {}).get("content") or ""
    attachments = []
    if m.get("hasAttachments") or "cid:" in html:
        atts = graph(account, "GET", "/me/messages/%s/attachments?$select=id,name,contentType,size,isInline" % q)
        for a in atts.get("value", []):
            if a.get("isInline") and "cid:" in html and (a.get("size") or 0) <= 2_000_000:
                full = graph(account, "GET", "/me/messages/%s/attachments/%s" % (q, urllib.parse.quote(a["id"], safe="")))
                cid = (full.get("contentId") or "").strip("<> ")
                if cid and full.get("contentBytes"):
                    html = html.replace("cid:" + cid, "data:%s;base64,%s" % (a.get("contentType"), full["contentBytes"]))
                continue
            attachments.append({"name": a.get("name") or "(unnamed)", "type": a.get("contentType"),
                                "size": a.get("size") or 0})
    text = _html_text(html)
    sent = m.get("receivedDateTime")
    if sent:
        sent = datetime.fromisoformat(sent.replace("Z", "+00:00")).isoformat(timespec="seconds")
    people = lambda lst: [p for p in (_addr(r) for r in lst or []) if p["addr"]]
    return {
        "subject": m.get("subject") or "(no subject)", "sent_at": sent,
        "from": people([m.get("from")]), "to": people(m.get("toRecipients")), "cc": people(m.get("ccRecipients")),
        "reply_to": people(m.get("replyTo")),
        "text": text, "html": html or None, "attachments": attachments, "html_from_plain": False,
        "message_id_header": None,
    }


def _html_text(html):
    import digest
    return digest.body_text({"html": html}) if html else ""


# ---------------------------------------------------------------- drafts

def save_draft(account, uid, text):
    """Create a reply draft in Outlook's Drafts folder. It is not sent."""
    gid = urllib.parse.quote(graph_id(account["id"], uid), safe="")
    draft = graph(account, "POST", "/me/messages/%s/createReply" % gid, {"comment": text})
    return {"saved": True, "folder": "Drafts", "web_link": draft.get("webLink")}
