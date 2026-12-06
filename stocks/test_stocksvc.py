"""Offline tests for stocksvc (no network: _get is replaced with canned Yahoo-shaped answers).
Run: python3 -m unittest stocks/test_stocksvc.py  (from the dashboard folder)"""
import json
import os
import sys
import time
import unittest
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stocksvc  # noqa: E402

NOW = int(time.time())
START = NOW - 3600  # session opened an hour ago


def chart_json(symbol="AAPL", currency="USD", gran="1d", closes=(100, 101, None, 103, 104), prev=None):
    n = len(closes)
    ts = ([START - (n - 1 - i) * 86400 for i in range(n)] if gran == "1d"
          else [START + i * 300 for i in range(n)])  # intraday: bars inside today's session
    meta = {"symbol": symbol, "currency": currency, "longName": "Apple Inc.", "exchangeName": "NMS",
            "fullExchangeName": "NasdaqGS", "instrumentType": "EQUITY", "regularMarketPrice": 104.5,
            "chartPreviousClose": 99.0, "regularMarketDayHigh": 105, "regularMarketDayLow": 102,
            "fiftyTwoWeekHigh": 120, "fiftyTwoWeekLow": 80, "regularMarketVolume": 123456,
            "regularMarketTime": NOW, "exchangeTimezoneName": "America/New_York", "dataGranularity": gran,
            "currentTradingPeriod": {"regular": {"start": START, "end": START + 6 * 3600}}}
    if prev is not None:
        meta["previousClose"] = prev
    return json.dumps({"chart": {"result": [{"meta": meta, "timestamp": ts,
                                              "indicators": {"quote": [{"close": list(closes)}]}}], "error": None}}).encode()


class ChartTests(unittest.TestCase):
    def setUp(self):
        stocksvc._cache.clear()

    def test_parse_drops_gaps_and_finds_yesterdays_close(self):
        stocksvc._get = lambda url, timeout=8: chart_json()
        status, data = stocksvc.handle("/api/stocks/chart", {"symbol": ["aapl"], "range": ["1mo"]})
        self.assertEqual(status, 200)
        self.assertEqual(len(data["points"]), 4)  # the None close is skipped
        self.assertEqual(data["meta"]["prevClose"], 103)  # last daily bar before today's session
        self.assertEqual(data["meta"]["state"], "open")
        self.assertEqual(data["meta"]["name"], "Apple Inc.")

    def test_intraday_uses_chart_previous_close(self):
        stocksvc._get = lambda url, timeout=8: chart_json(gran="5m", closes=(1, 2))
        # all bars are inside today's session -> chartPreviousClose
        status, data = stocksvc.chart("AAPL", "1d")
        self.assertEqual(data["meta"]["prevClose"], 99.0)

    def test_bad_symbol_rejected_without_fetch(self):
        stocksvc._get = lambda *a, **k: self.fail("should not fetch")
        self.assertEqual(stocksvc.chart("../etc", "1y")[0], 400)
        self.assertEqual(stocksvc.chart("", "1y")[0], 400)

    def test_unknown_symbol(self):
        def boom(url, timeout=8):
            raise urllib.error.HTTPError(url, 404, "nf", {}, None)
        stocksvc._get = boom
        status, data = stocksvc.chart("ZZZZZZ", "1y")
        self.assertEqual(status, 404)
        self.assertIn("ZZZZZZ", data["error"])

    def test_yahoo_error_body(self):
        stocksvc._get = lambda url, timeout=8: json.dumps({"chart": {"result": None, "error": {"code": "Not Found", "description": "No data found, symbol may be delisted"}}}).encode()
        status, data = stocksvc.chart("OLD", "1y")
        self.assertEqual(status, 404)
        self.assertIn("delisted", data["error"])

    def test_network_failure_is_502(self):
        def down(url, timeout=8):
            raise OSError("no route")
        stocksvc._get = down
        self.assertEqual(stocksvc.chart("AAPL", "1y")[0], 502)

    def test_cached(self):
        calls = []
        def f(url, timeout=8):
            calls.append(url)
            return chart_json()
        stocksvc._get = f
        stocksvc.chart("AAPL", "1y"); stocksvc.chart("AAPL", "1y")
        self.assertEqual(len(calls), 1)

    def test_unknown_range_falls_back(self):
        seen = []
        stocksvc._get = lambda url, timeout=8: seen.append(url) or chart_json()
        stocksvc.chart("AAPL", "lol")
        self.assertIn("range=1y", seen[0])


class NewsTests(unittest.TestCase):
    def setUp(self):
        stocksvc._cache.clear()

    def test_merges_dedupes_and_sorts(self):
        def f(url, timeout=8):
            if "q=AAPL" in url:
                return json.dumps({"news": [
                    {"title": "Old", "publisher": "Reuters", "link": "https://x/1?a=1", "providerPublishTime": 100},
                    {"title": "New", "publisher": "FT", "link": "https://x/2", "providerPublishTime": 300}]}).encode()
            return json.dumps({"news": [{"title": "Dup", "link": "https://x/1?b=2", "providerPublishTime": 200},
                                        {"title": "Mid", "link": "https://x/3", "providerPublishTime": 200}]}).encode()
        stocksvc._get = f
        status, data = stocksvc.news("AAPL,MSFT")
        self.assertEqual(status, 200)
        self.assertEqual([i["title"] for i in data["items"]], ["New", "Mid", "Old"])
        self.assertEqual(data["items"][1]["for"], "MSFT")

    def test_rss_fallback(self):
        rss = b"""<?xml version="1.0"?><rss><channel><item><title>From feed</title><link>https://y/1</link>
        <pubDate>Fri, 04 Dec 2026 15:00:00 +0000</pubDate></item></channel></rss>"""
        stocksvc._get = lambda url, timeout=8: rss if "feeds.finance" in url else json.dumps({"news": []}).encode()
        status, data = stocksvc.news("VUSA.L")
        self.assertEqual(data["items"][0]["title"], "From feed")
        self.assertTrue(data["items"][0]["time"])

    def test_both_sources_failing_is_an_error_not_empty(self):
        def limited(url, timeout=8):
            raise urllib.error.HTTPError(url, 429, "Too Many Requests", {}, None)
        stocksvc._get = limited
        status, data = stocksvc.news("NVDA,IONQ")
        self.assertEqual(status, 502)
        self.assertIn("429", data["error"])
        self.assertNotIn(("news", "NVDA"), stocksvc._cache)  # a failure isn't cached

    def test_one_ticker_failing_keeps_the_others(self):
        def f(url, timeout=8):
            if "IONQ" in url:
                raise OSError("down")
            return json.dumps({"news": [{"title": "N", "link": "https://x/n", "providerPublishTime": 1}]}).encode()
        stocksvc._get = f
        status, data = stocksvc.news("NVDA,IONQ")
        self.assertEqual((status, len(data["items"])), (200, 1))

    def test_plain_user_agent(self):
        self.assertEqual(stocksvc.UA, "Mozilla/5.0")

    def test_falls_back_to_fund_name(self):
        def f(url, timeout=8):
            if "q=Vanguard+S%26P+500&" in url:
                return json.dumps({"news": [{"title": "S&P 500 ends week higher", "link": "https://x/sp", "providerPublishTime": 5}]}).encode()
            if "feeds.finance" in url:
                return b"<rss><channel></channel></rss>"
            return json.dumps({"news": []}).encode()
        stocksvc._get = f
        status, data = stocksvc.handle("/api/stocks/news", {"symbols": ["VUSA.L"], "name": ["Vanguard S&P 500 UCITS ETF"]})
        self.assertEqual(data["items"][0]["title"], "S&P 500 ends week higher")
        self.assertEqual(data["items"][0]["for"], "VUSA.L")

    def test_search_name(self):
        self.assertEqual(stocksvc._search_name("IonQ, Inc."), "IonQ")
        self.assertEqual(stocksvc._search_name("NVIDIA Corporation"), "NVIDIA")

    def test_no_symbols(self):
        self.assertEqual(stocksvc.news("")[0], 400)


class SearchTests(unittest.TestCase):
    def test_filters_types(self):
        stocksvc._cache.clear()
        stocksvc._get = lambda url, timeout=8: json.dumps({"quotes": [
            {"symbol": "VUSA.L", "longname": "Vanguard S&P 500", "exchDisp": "London", "quoteType": "ETF"},
            {"symbol": "XX", "quoteType": "OPTION"}]}).encode()
        status, data = stocksvc.search("vanguard")
        self.assertEqual([i["symbol"] for i in data["items"]], ["VUSA.L"])

    def test_route_not_ours(self):
        self.assertIsNone(stocksvc.handle("/api/mail/x", {}))
        self.assertEqual(stocksvc.handle("/api/stocks/nope", {})[0], 404)


if __name__ == "__main__":
    unittest.main()
