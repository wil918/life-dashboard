"""Interactive Brokers positions for the Markets page (served by ../server.py).

Read-only. Uses IBKR's Flex Web Service: you make a Flex Query of your open
positions in IBKR's Client Portal, turn on the Flex Web Service there, and give
the dashboard the token and query ID. The token can only fetch Flex reports; it
cannot trade, move money or change anything in the account.
No token? Download the same report by hand (XML or CSV) and upload it instead.

GET  /api/stocks/ibkr          -> {"configured", "positions", "fetchedAt", "accounts", "error"}
POST /api/stocks/ibkr/sync     -> fetch now from IBKR, same answer
POST /api/stocks/ibkr/upload   body: the report file (XML or CSV)
POST /api/stocks/ibkr/config   body: {"token": "...", "queryId": "..."}  ({} clears it)

Files (both git-ignored, never served to the browser):
  stocks/ibkr.json            token + query ID
  stocks/data/positions.json  the last positions fetched
"""
import csv
import io
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
CONFIG = os.path.join(HERE, "ibkr.json")
DATA = os.path.join(HERE, "data", "positions.json")
BASE = "https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/"
NOT_READY = {"1019", "1018", "1009"}  # generating / too many requests / server busy: try again

_lock = threading.Lock()


# ---------- parsing ----------
# Flex XML uses attribute names (position, markPrice); Flex CSV uses column titles
# (Quantity, MarkPrice). Both are lower-cased and mapped onto one set of keys.
ALIASES = {
    "accountid": "account", "clientaccountid": "account",
    "currency": "currency", "currencyprimary": "currency",
    "fxratetobase": "fx",
    "assetcategory": "asset", "assetclass": "asset",
    "symbol": "symbol", "description": "description",
    "listingexchange": "exchange",
    "position": "qty", "quantity": "qty",
    "markprice": "price", "positionvalue": "value",
    "costbasisprice": "costPrice", "costbasismoney": "cost",
    "fifopnlunrealized": "pnl",
    "percentofnav": "pctNav",
    "reportdate": "date",
    "levelofdetail": "level",
    "isin": "isin",
}
NUMBERS = {"fx", "qty", "price", "value", "costPrice", "cost", "pnl", "pctNav"}


def _row(raw):
    out = {}
    for k, v in raw.items():
        key = ALIASES.get(re.sub(r"[^a-z]", "", (k or "").lower()))
        if not key or v is None:
            continue
        v = v.strip()
        if key in NUMBERS:
            try:
                out[key] = float(v.replace(",", "")) if v else None
            except ValueError:
                out[key] = None
        else:
            out[key] = v
    return out


def parse_report(text):
    """Positions from a Flex report, XML or CSV. Raises ValueError with a readable reason."""
    text = (text or "").lstrip("﻿").strip()
    if not text:
        raise ValueError("the report is empty")
    rows = []
    if text.startswith("<"):
        try:
            root = ET.fromstring(text)
        except ET.ParseError as e:
            raise ValueError(f"not a readable XML report ({e})")
        if root.tag == "FlexStatementResponse":
            raise ValueError(root.findtext("ErrorMessage") or "IBKR returned an error instead of a report")
        rows = [_row(el.attrib) for el in root.iter("OpenPosition")]
        if not rows and root.find(".//OpenPositions") is None:
            raise ValueError("this report has no Open Positions section; add it to the Flex Query")
    else:
        header = None
        for rec in csv.reader(io.StringIO(text)):
            if not rec:
                continue
            low = [re.sub(r"[^a-z]", "", c.lower()) for c in rec]
            if "symbol" in low and ("quantity" in low or "position" in low):
                header = rec  # a (new) section header
                continue
            if header and len(rec) == len(header):
                rows.append(_row(dict(zip(header, rec))))
        if header is None:
            raise ValueError("couldn't find a positions table (needs Symbol and Quantity columns)")
    out = []
    for r in rows:
        if not r.get("symbol") or not r.get("qty"):
            continue
        if r.get("level") and r["level"].upper() not in ("SUMMARY", ""):
            continue  # skip per-lot rows when the query includes them
        r.pop("level", None)
        r["yahoo"] = yahoo_symbol(r)
        out.append(r)
    return out


# IBKR listing exchange -> Yahoo Finance suffix.
SUFFIX = {
    "NASDAQ": "", "NYSE": "", "ARCA": "", "AMEX": "", "BATS": "", "IEX": "", "PINK": "", "NYSENAT": "",
    "LSE": ".L", "LSEETF": ".L", "LSEIOB1": ".L",
    "IBIS": ".DE", "IBIS2": ".DE", "XETRA": ".DE", "FWB": ".F", "FWB2": ".F", "GETTEX": ".DE",
    "SBF": ".PA", "AEB": ".AS", "ENEXT.BE": ".BR", "BVL": ".LS", "EBS": ".SW", "BM": ".MC", "BVME": ".MI",
    "SFB": ".ST", "KFB": ".CO", "OSE": ".OL", "HEX": ".HE", "VSE": ".VI", "ISE": ".IR",
    "TSE": ".TO", "VENTURE": ".V", "ASX": ".AX", "SEHK": ".HK", "TSEJ": ".T", "SGX": ".SI", "NZE": ".NZ",
}


def yahoo_symbol(p):
    asset = (p.get("asset") or "STK").upper()
    if asset not in ("STK", "ETF", "FUND"):
        return None  # options, futures, cash, bonds: no Yahoo chart
    sym = (p.get("symbol") or "").strip()
    exch = (p.get("exchange") or "").upper()
    if exch not in SUFFIX:
        return sym.replace(" ", "-") if exch == "" else None
    suffix = SUFFIX[exch]
    if suffix == "":
        return sym.replace(" ", "-").replace(".", "-")  # BRK B -> BRK-B
    return sym.rstrip(".").replace(" ", "-") + suffix  # BP. on LSE -> BP.L


# ---------- storage ----------
def _read(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _write(path, data, private=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=1)
    if private:
        os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _config():
    c = _read(CONFIG, {})
    return {"token": str(c.get("token") or "").strip(), "queryId": str(c.get("queryId") or "").strip()}


def _save_positions(positions, source):
    data = {"positions": positions, "fetchedAt": int(time.time()), "source": source,
            "accounts": sorted({p.get("account") for p in positions if p.get("account")})}
    _write(DATA, data)
    return data


def state(error=None):
    cfg = _config()
    data = _read(DATA, {})
    out = {"configured": bool(cfg["token"] and cfg["queryId"]), "positions": data.get("positions", []),
           "fetchedAt": data.get("fetchedAt"), "source": data.get("source"), "accounts": data.get("accounts", [])}
    if error:
        out["error"] = error
    return out


# ---------- IBKR Flex Web Service ----------
def _get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "life-dashboard/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def _flex_error(text):
    """(code, message) if the answer is a FlexStatementResponse error, else None."""
    if not text.lstrip().startswith("<FlexStatementResponse"):
        return None
    root = ET.fromstring(text)
    if (root.findtext("Status") or "").strip() == "Success":
        return None
    return (root.findtext("ErrorCode") or "").strip(), (root.findtext("ErrorMessage") or "unknown error").strip()


def fetch_report(token, query_id, wait=time.sleep, max_tries=8):
    qs = urllib.parse.urlencode({"t": token, "q": query_id, "v": 3})
    text = _get(BASE + "SendRequest?" + qs)
    err = _flex_error(text)
    if err:
        raise ValueError(f"IBKR: {err[1]} (code {err[0]})")
    ref = (ET.fromstring(text).findtext("ReferenceCode") or "").strip()
    if not ref:
        raise ValueError("IBKR didn't return a reference code")
    qs = urllib.parse.urlencode({"t": token, "q": ref, "v": 3})
    delay = 2
    for _ in range(max_tries):
        wait(delay)
        text = _get(BASE + "GetStatement?" + qs)
        err = _flex_error(text)
        if not err:
            return text
        if err[0] not in NOT_READY:
            raise ValueError(f"IBKR: {err[1]} (code {err[0]})")
        delay = min(delay * 2, 10)
    raise ValueError("IBKR is still preparing the report; try again in a minute")


def sync():
    cfg = _config()
    if not (cfg["token"] and cfg["queryId"]):
        return 400, state("set up the Flex token and query ID first")
    if not _lock.acquire(blocking=False):
        return 409, state("already syncing")
    try:
        positions = parse_report(fetch_report(cfg["token"], cfg["queryId"]))
        _save_positions(positions, "flex")
        return 200, state()
    except ValueError as e:
        return 502, state(str(e))
    except Exception as e:
        return 502, state(f"couldn't reach IBKR ({type(e).__name__})")
    finally:
        _lock.release()


def upload(body):
    try:
        positions = parse_report(body.decode("utf-8", "replace"))
    except ValueError as e:
        return 400, state(str(e))
    _save_positions(positions, "upload")
    return 200, state()


def set_config(body):
    try:
        data = json.loads(body or b"{}")
    except ValueError:
        return 400, {"error": "bad request"}
    token = str(data.get("token") or "").strip()
    query = str(data.get("queryId") or "").strip()
    if not token and not query:
        try:
            os.remove(CONFIG)
        except OSError:
            pass
        return 200, state()
    if not re.fullmatch(r"\d{6,40}", token):
        return 400, state("the Flex token is a long number; copy it from Client Portal")
    if not re.fullmatch(r"\d{3,20}", query):
        return 400, state("the query ID is a number shown next to the Flex Query")
    _write(CONFIG, {"token": token, "queryId": query}, private=True)
    return 200, state()


def handle(method, path, body=b""):
    """(status, payload), or None when the path isn't ours."""
    if path == "/api/stocks/ibkr" and method == "GET":
        return 200, state()
    if method != "POST":
        return None
    if path == "/api/stocks/ibkr/sync":
        return sync()
    if path == "/api/stocks/ibkr/upload":
        return upload(body)
    if path == "/api/stocks/ibkr/config":
        return set_config(body)
    return None
