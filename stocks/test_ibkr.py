"""Offline tests for the IBKR positions import. Run: python3 -m unittest stocks/test_ibkr.py"""
import json
import os
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ibkr  # noqa: E402

XML = """<FlexQueryResponse queryName="Positions" type="AF"><FlexStatements count="1">
<FlexStatement accountId="U1234567" fromDate="20261204" toDate="20261204">
<OpenPositions>
<OpenPosition accountId="U1234567" currency="USD" fxRateToBase="0.7871" assetCategory="STK" symbol="NVDA" description="NVIDIA CORP" listingExchange="NASDAQ" position="10" markPrice="138.81" positionValue="1388.1" costBasisPrice="120" costBasisMoney="1200" fifoPnlUnrealized="188.1" reportDate="20261204" levelOfDetail="SUMMARY" />
<OpenPosition accountId="U1234567" currency="USD" fxRateToBase="0.7871" assetCategory="STK" symbol="NVDA" listingExchange="NASDAQ" position="10" levelOfDetail="LOT" />
<OpenPosition accountId="U1234567" currency="GBP" fxRateToBase="1" assetCategory="STK" symbol="VUSA" description="VANGUARD S&amp;P 500 UCITS ETF" listingExchange="LSEETF" position="25" markPrice="106.93" positionValue="2673.25" costBasisMoney="2400" fifoPnlUnrealized="273.25" levelOfDetail="SUMMARY" />
<OpenPosition accountId="U1234567" currency="USD" assetCategory="OPT" symbol="IONQ  261218C00040000" listingExchange="CBOE" position="1" levelOfDetail="SUMMARY" />
</OpenPositions></FlexStatement></FlexStatements></FlexQueryResponse>"""

CSV = '''"ClientAccountID","CurrencyPrimary","AssetClass","Symbol","Description","ListingExchange","Quantity","MarkPrice","PositionValue","CostBasisMoney","FifoPnlUnrealized","FXRateToBase"
"U1234567","USD","STK","IONQ","IONQ INC","NYSE","40","30.99","1239.6","1500","-260.4","0.7871"
"U1234567","USD","STK","BRK B","BERKSHIRE HATHAWAY INC-CL B","NYSE","2","470","940","900","40","0.7871"
'''


class Parse(unittest.TestCase):
    def test_xml(self):
        ps = ibkr.parse_report(XML)
        self.assertEqual([p["symbol"] for p in ps], ["NVDA", "VUSA", "IONQ  261218C00040000"])  # lot row dropped
        nv = ps[0]
        self.assertEqual((nv["qty"], nv["price"], nv["cost"], nv["fx"], nv["yahoo"]), (10, 138.81, 1200, 0.7871, "NVDA"))
        self.assertEqual(ps[1]["yahoo"], "VUSA.L")
        self.assertIsNone(ps[2]["yahoo"])  # options get no chart

    def test_csv(self):
        ps = ibkr.parse_report("﻿" + CSV)
        self.assertEqual([p["yahoo"] for p in ps], ["IONQ", "BRK-B"])
        self.assertEqual(ps[0]["pnl"], -260.4)

    def test_errors_are_readable(self):
        for bad, words in [("", "empty"), ("<x", "XML"), ("a,b\n1,2", "positions table"),
                           ("<FlexQueryResponse><FlexStatements/></FlexQueryResponse>", "Open Positions"),
                           ("<FlexStatementResponse><Status>Fail</Status><ErrorCode>1012</ErrorCode><ErrorMessage>Token has expired.</ErrorMessage></FlexStatementResponse>", "expired")]:
            with self.assertRaises(ValueError) as c:
                ibkr.parse_report(bad)
            self.assertIn(words, str(c.exception))

    def test_yahoo_symbols(self):
        y = lambda s, e, a="STK": ibkr.yahoo_symbol({"symbol": s, "exchange": e, "asset": a})
        self.assertEqual(y("BP.", "LSE"), "BP.L")
        self.assertEqual(y("SAP", "IBIS"), "SAP.DE")
        self.assertEqual(y("SHOP", "TSE"), "SHOP.TO")
        self.assertIsNone(y("X", "MOON"))
        self.assertIsNone(y("EUR.USD", "IDEALPRO", "CASH"))


class Flex(unittest.TestCase):
    def setUp(self):
        self._get = ibkr._get

    def tearDown(self):
        ibkr._get = self._get

    def test_send_then_poll_until_ready(self):
        answers = iter([
            "<FlexStatementResponse><Status>Success</Status><ReferenceCode>555</ReferenceCode></FlexStatementResponse>",
            "<FlexStatementResponse><Status>Warn</Status><ErrorCode>1019</ErrorCode><ErrorMessage>Statement generation in progress.</ErrorMessage></FlexStatementResponse>",
            XML])
        urls = []
        ibkr._get = lambda url, timeout=30: urls.append(url) or next(answers)
        waits = []
        text = ibkr.fetch_report("123456789", "987654", wait=waits.append)
        self.assertEqual(text, XML)
        self.assertIn("SendRequest?t=123456789&q=987654&v=3", urls[0])
        self.assertIn("GetStatement?t=123456789&q=555&v=3", urls[1])
        self.assertEqual(waits, [2, 4])

    def test_expired_token(self):
        ibkr._get = lambda url, timeout=30: "<FlexStatementResponse><Status>Fail</Status><ErrorCode>1012</ErrorCode><ErrorMessage>Token has expired.</ErrorMessage></FlexStatementResponse>"
        with self.assertRaises(ValueError) as c:
            ibkr.fetch_report("1", "2", wait=lambda s: None)
        self.assertIn("1012", str(c.exception))

    def test_gives_up(self):
        answers = iter(["<FlexStatementResponse><Status>Success</Status><ReferenceCode>5</ReferenceCode></FlexStatementResponse>"]
                       + ["<FlexStatementResponse><Status>Warn</Status><ErrorCode>1019</ErrorCode><ErrorMessage>wait</ErrorMessage></FlexStatementResponse>"] * 9)
        ibkr._get = lambda url, timeout=30: next(answers)
        with self.assertRaises(ValueError):
            ibkr.fetch_report("1", "2", wait=lambda s: None)


class Storage(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.old = ibkr.CONFIG, ibkr.DATA, ibkr._get
        ibkr.CONFIG = os.path.join(self.d, "ibkr.json")
        ibkr.DATA = os.path.join(self.d, "data", "positions.json")

    def tearDown(self):
        ibkr.CONFIG, ibkr.DATA, ibkr._get = self.old

    def test_config_is_private_and_never_returned(self):
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/config", json.dumps({"token": "123456789012", "queryId": "765432"}).encode())
        self.assertEqual(st, 200)
        self.assertTrue(out["configured"])
        self.assertNotIn("123456789012", json.dumps(out))
        self.assertEqual(stat.S_IMODE(os.stat(ibkr.CONFIG).st_mode), 0o600)
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/config", b"{}")
        self.assertFalse(out["configured"])
        self.assertFalse(os.path.exists(ibkr.CONFIG))

    def test_config_validation(self):
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/config", json.dumps({"token": "abc", "queryId": "1234"}).encode())
        self.assertEqual(st, 400)

    def test_upload_then_state(self):
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/upload", XML.encode())
        self.assertEqual((st, len(out["positions"]), out["accounts"], out["source"]), (200, 3, ["U1234567"], "upload"))
        self.assertEqual(ibkr.handle("GET", "/api/stocks/ibkr")[1]["positions"][1]["yahoo"], "VUSA.L")

    def test_bad_upload_keeps_old_positions(self):
        ibkr.handle("POST", "/api/stocks/ibkr/upload", XML.encode())
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/upload", b"nonsense")
        self.assertEqual(st, 400)
        self.assertEqual(len(out["positions"]), 3)

    def test_sync_needs_setup(self):
        self.assertEqual(ibkr.handle("POST", "/api/stocks/ibkr/sync")[0], 400)

    def test_sync_failure_keeps_old_positions(self):
        ibkr.handle("POST", "/api/stocks/ibkr/upload", XML.encode())
        ibkr.handle("POST", "/api/stocks/ibkr/config", json.dumps({"token": "123456789012", "queryId": "765432"}).encode())
        def down(url, timeout=30):
            raise OSError("offline")
        ibkr._get = down
        st, out = ibkr.handle("POST", "/api/stocks/ibkr/sync")
        self.assertEqual(st, 502)
        self.assertIn("couldn't reach IBKR", out["error"])
        self.assertEqual(len(out["positions"]), 3)


if __name__ == "__main__":
    unittest.main()
