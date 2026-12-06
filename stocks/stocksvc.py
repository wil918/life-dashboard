"""Prices and news for the Markets page (served by ../server.py).

GET /api/stocks/chart?symbol=VUSA.L&range=1y  -> {"meta": {...}, "points": [[t, close], ...]}
GET /api/stocks/news?symbols=AAPL,MSFT         -> {"items": [{title, publisher, link, time, tickers}]}
GET /api/stocks/search?q=vanguard s&p          -> {"items": [{symbol, name, exchange, type}]}

Data comes from Yahoo Finance's public chart and search endpoints, which need
no account or key. They are unofficial, so everything here fails soft: a bad
answer becomes {"error": ...} and the page shows the last data it had.
Results are cached in memory (charts 1 minute while the market moves, news 10).
"""
import json
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

PREFIX = "/api/stocks/"
# Yahoo answers 429 to a full browser User-Agent from scripts, but serves a plain one (checked 2026-12-06).
UA = "Mozilla/5.0"
CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{sym}?{qs}"
SEARCH = "https://query2.finance.yahoo.com/v1/finance/search?{qs}"
RSS = "https://feeds.finance.yahoo.com/rss/2.0/headline?{qs}"

SYMBOL_RE = re.compile(r"^[A-Za-z0-9^=.\-]{1,20}$")
# range -> bar size. Short ranges use intraday bars, long ones weekly/monthly.
RANGES = {"1d": "5m", "5d": "15m", "1mo": "1d", "6mo": "1d", "ytd": "1d", "1y": "1d", "5y": "1wk", "max": "1mo"}

_cache = {}
_lock = threading.Lock()


def _get(url, timeout=8):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json,text/xml,*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _cached(key, ttl, fn):
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    val = fn()
    with _lock:
        _cache[key] = (now, val)
        if len(_cache) > 500:  # keep memory bounded
            for k, _ in sorted(_cache.items(), key=lambda kv: kv[1][0])[:250]:
                _cache.pop(k, None)
    return val


def _num(v):
    return v if isinstance(v, (int, float)) else None


def parse_chart(raw):
    data = json.loads(raw)
    ch = (data.get("chart") or {})
    if ch.get("error"):
        err = ch["error"]
        raise ValueError(err.get("description") or err.get("code") or "unknown symbol")
    res = (ch.get("result") or [None])[0]
    if not res:
        raise ValueError("no data for that symbol")
    m = res.get("meta") or {}
    ts = res.get("timestamp") or []
    closes = (((res.get("indicators") or {}).get("quote") or [{}])[0].get("close")) or []
    points = [[t, round(c, 4)] for t, c in zip(ts, closes) if isinstance(c, (int, float))]
    meta = {
        "symbol": m.get("symbol"),
        "name": m.get("longName") or m.get("shortName") or m.get("symbol"),
        "currency": m.get("currency"),
        "exchange": m.get("fullExchangeName") or m.get("exchangeName"),
        "type": m.get("instrumentType"),
        "price": _num(m.get("regularMarketPrice")),
        "prevClose": _prev_close(m, ts, closes),
        "rangeStart": _num(m.get("chartPreviousClose")),
        "dayHigh": _num(m.get("regularMarketDayHigh")),
        "dayLow": _num(m.get("regularMarketDayLow")),
        "yearHigh": _num(m.get("fiftyTwoWeekHigh")),
        "yearLow": _num(m.get("fiftyTwoWeekLow")),
        "volume": _num(m.get("regularMarketVolume")),
        "marketTime": _num(m.get("regularMarketTime")),
        "timezone": m.get("exchangeTimezoneName"),
        "state": _market_state(m),
    }
    return {"meta": meta, "points": points}


def _prev_close(m, ts, closes):
    """Yesterday's close, for the day's change. Daily bars are stamped at the
    session open, so it is the last bar before today's session started."""
    if _num(m.get("previousClose")) is not None:
        return m["previousClose"]
    start = ((m.get("currentTradingPeriod") or {}).get("regular") or {}).get("start")
    gran = m.get("dataGranularity") or ""
    if isinstance(start, int) and gran in ("1d", "5m", "15m", "30m", "1h", "60m", "90m", "2m", "1m"):
        prev = [c for t, c in zip(ts, closes) if isinstance(c, (int, float)) and t < start]
        if prev:
            return prev[-1]
        if gran != "1d":
            return _num(m.get("chartPreviousClose"))
    return None


def _market_state(m):
    period = (m.get("currentTradingPeriod") or {}).get("regular") or {}
    start, end = period.get("start"), period.get("end")
    if isinstance(start, int) and isinstance(end, int):
        return "open" if start <= time.time() <= end else "closed"
    return None


def chart(symbol, rng):
    if not SYMBOL_RE.match(symbol or ""):
        return 400, {"error": "that doesn't look like a ticker"}
    rng = rng if rng in RANGES else "1y"
    qs = urllib.parse.urlencode({"range": rng, "interval": RANGES[rng], "includePrePost": "false", "events": "div,split"})
    url = CHART.format(sym=urllib.parse.quote(symbol.upper()), qs=qs)
    ttl = 60 if rng in ("1d", "5d") else 600
    try:
        return 200, _cached(("chart", symbol.upper(), rng), ttl, lambda: parse_chart(_get(url)))
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return 404, {"error": f"Yahoo doesn't know {symbol.upper()}"}
        return 502, {"error": f"price source answered {e.code}"}
    except ValueError as e:
        return 404, {"error": str(e)}
    except Exception as e:
        return 502, {"error": f"couldn't reach the price source ({type(e).__name__})"}


def parse_search_news(raw):
    data = json.loads(raw)
    out = []
    for n in data.get("news") or []:
        if not n.get("title") or not n.get("link"):
            continue
        out.append({"title": n["title"], "publisher": n.get("publisher") or "", "link": n["link"],
                    "time": _num(n.get("providerPublishTime")), "tickers": n.get("relatedTickers") or []})
    return out


def parse_rss(raw, symbol):
    out = []
    root = ET.fromstring(raw)
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        if not title or not link:
            continue
        when = None
        pub = it.findtext("pubDate")
        if pub:
            try:
                from email.utils import parsedate_to_datetime
                when = int(parsedate_to_datetime(pub).timestamp())
            except Exception:
                pass
        src = it.find("source")
        out.append({"title": title, "publisher": (src.text if src is not None and src.text else ""),
                    "link": link, "time": when, "tickers": [symbol]})
    return out


def _search_name(name):
    """'Vanguard S&P 500 UCITS ETF' -> 'Vanguard S&P 500', 'IonQ, Inc.' -> 'IonQ'."""
    n = re.sub(r"\b(UCITS|ETF|USD|GBP|Acc|Dist|Inc|Corp|Corporation|Plc|Ltd|Limited|Holdings|Group|Class [A-C])\b\.?", " ", name or "", flags=re.I)
    return re.sub(r"[\s,()]+", " ", n).strip()[:60]


def _news_for(symbol, name=""):
    def fetch():
        items, errors = [], []
        try:
            qs = urllib.parse.urlencode({"q": symbol, "quotesCount": 0, "newsCount": 10, "enableFuzzyQuery": "false"})
            items = parse_search_news(_get(SEARCH.format(qs=qs)))
        except Exception as e:
            errors.append(e)
        q = _search_name(name)
        if not items and q:  # London ETFs often have no ticker news: search by the fund/company name
            try:
                qs = urllib.parse.urlencode({"q": q, "quotesCount": 0, "newsCount": 10, "enableFuzzyQuery": "false"})
                items = parse_search_news(_get(SEARCH.format(qs=qs)))
            except Exception:
                pass
        if not items:  # second source: the per-ticker headline feed
            try:
                qs = urllib.parse.urlencode({"s": symbol, "region": "US", "lang": "en-US"})
                items = parse_rss(_get(RSS.format(qs=qs)), symbol)
            except Exception as e:
                errors.append(e)
        if not items and len(errors) == 2:  # both sources failed: don't cache, report it
            raise errors[-1]
        for i in items:  # remember which watchlist ticker brought it in
            i["for"] = symbol
        return items
    return _cached(("news", symbol, name), 600, fetch)


def news(symbols, names=None):
    """names: optional display names, in the same order as symbols (used when a ticker has no news)."""
    raw = [s.strip().upper() for s in (symbols or "").split(",") if s.strip()]
    names = list(names or [])
    named = {s: (names[i] if i < len(names) else "") for i, s in enumerate(raw)}
    syms = [s for s in raw if SYMBOL_RE.match(s)][:25]
    if not syms:
        return 400, {"error": "no tickers given"}
    seen, items, failed = set(), [], []
    for s in syms:
        try:
            got = _news_for(s, named.get(s, ""))
        except Exception as e:
            failed.append(_why(e))
            continue
        for i in got:
            key = i["link"].split("?")[0]
            if key in seen:
                continue
            seen.add(key)
            items.append(i)
    if failed and len(failed) == len(syms):
        return 502, {"error": f"couldn't reach the news source ({failed[0]})"}
    items.sort(key=lambda i: i.get("time") or 0, reverse=True)
    return 200, {"items": items[:60]}


def _why(e):
    return f"answered {e.code}" if isinstance(e, urllib.error.HTTPError) else type(e).__name__


def search(q):
    q = (q or "").strip()[:60]
    if not q:
        return 200, {"items": []}

    def fetch():
        qs = urllib.parse.urlencode({"q": q, "quotesCount": 8, "newsCount": 0, "enableFuzzyQuery": "true"})
        data = json.loads(_get(SEARCH.format(qs=qs)))
        out = []
        for r in data.get("quotes") or []:
            if not r.get("symbol") or r.get("quoteType") not in ("EQUITY", "ETF", "MUTUALFUND", "INDEX", "CRYPTOCURRENCY", "CURRENCY", "FUTURE"):
                continue
            out.append({"symbol": r["symbol"], "name": r.get("longname") or r.get("shortname") or r["symbol"],
                        "exchange": r.get("exchDisp") or r.get("exchange") or "", "type": r.get("quoteType")})
        return out
    try:
        return 200, {"items": _cached(("search", q.lower()), 3600, fetch)}
    except Exception as e:
        return 502, {"error": f"search unavailable ({_why(e)})"}


def handle(path, query):
    """Returns (status, payload) or None when the path isn't ours."""
    if not path.startswith(PREFIX):
        return None
    one = lambda k, d="": (query.get(k) or [d])[0]
    name = path[len(PREFIX):]
    if name == "chart":
        return chart(one("symbol"), one("range", "1y"))
    if name == "news":
        return news(one("symbols"), query.get("name"))
    if name == "search":
        return search(one("q"))
    return 404, {"error": "not found"}
