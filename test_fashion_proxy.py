"""The fashion proxy only forwards what the dashboard needs, and never a search (which loads CLIP)."""
import unittest
from unittest import mock

import fashion_proxy as fp


class AllowList(unittest.TestCase):
    def test_archive_reads_allowed(self):
        for route in ["references", "folders/rollup", "folders/rollup/Texture/references",
                      "projects/abc-1", "projects/abc-1/folders", "folders/f1/references",
                      "media/abc", "media/abc/thumb", "tool",
                      "projects/abc-1/canvas", "portfolio/pages/p1/thumb"]:
            self.assertTrue(fp.allowed("GET", route), route)

    def test_writes_and_ai_routes_refused(self):
        self.assertFalse(fp.allowed("DELETE", "references/abc"))
        self.assertFalse(fp.allowed("POST", "projects/abc/concept-analysis"))
        self.assertFalse(fp.allowed("GET", "references/abc"))  # runs a similarity query
        self.assertFalse(fp.allowed("GET", "media/../app.py"))
        self.assertFalse(fp.allowed("PUT", "projects/abc/canvas"))


class Forwarding(unittest.TestCase):
    def _url(self, path, query=""):
        with mock.patch("urllib.request.urlopen") as op:
            op.return_value.__enter__.return_value.status = 200
            op.return_value.__enter__.return_value.headers = {}
            op.return_value.__enter__.return_value.read.return_value = b"[]"
            fp.forward("GET", path, query, b"", None)
            return op.call_args[0][0].full_url

    def test_search_query_dropped(self):
        url = self._url("/api/fashion/references", "q=wool&own_work=any")
        self.assertNotIn("q=", url)
        self.assertIn("own_work=any", url)

    def test_media_maps_outside_api(self):
        self.assertTrue(self._url("/api/fashion/media/abc/thumb", "v=1").endswith("/media/abc/thumb?v=1"))

    def test_tool_url(self):
        status, _, body = fp.forward("GET", "/api/fashion/tool", "", b"", None)
        self.assertEqual(status, 200)
        self.assertIn(b"5050", body)


if __name__ == "__main__":
    unittest.main()
