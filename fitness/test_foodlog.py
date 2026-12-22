import datetime
import os
import tempfile
import unittest

import foodlog


class FoodLog(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(tempfile.mkdtemp(), "log.json")

    def docs(self):
        return foodlog.get(self.path, today=datetime.date(2026, 12, 22))[1]["docs"]

    def test_newest_wins(self):
        d = {"id": "2026-12-22:lunch", "state": "else", "at": 200}
        self.assertEqual(foodlog.put({"doc": d}, self.path)[0], 200)
        # an older version arriving late (the phone was offline) doesn't undo it
        st, r = foodlog.put({"doc": {**d, "state": "missed", "at": 100}}, self.path)
        self.assertEqual(r["doc"]["state"], "else")
        foodlog.put({"doc": {**d, "state": "planned", "at": 300}}, self.path)
        self.assertEqual(self.docs()["2026-12-22:lunch"]["state"], "planned")
        self.assertEqual(self.docs()["2026-12-22:lunch"]["date"], "2026-12-22")

    def test_cook_and_age(self):
        foodlog.put({"doc": {"id": "cook:2026-12-20:big-pot-3", "date": "x", "at": 1}}, self.path)
        foodlog.put({"doc": {"id": "2026-09-01:lunch", "at": 1}}, self.path)
        self.assertEqual({k: v["date"] for k, v in self.docs().items()}, {"cook:2026-12-20:big-pot-3": "2026-12-20"})

    def test_refuses(self):
        for doc in (None, {"id": "x", "at": 1}, {"id": "2026-12-22:lunch"}, {"id": "2026-12-22:tea", "at": 1}, {"id": "cook:2026-12-22:<b>", "at": 1}):
            self.assertEqual(foodlog.put({"doc": doc}, self.path)[0], 400)
        self.assertEqual(foodlog.put({"doc": {"id": "2026-12-22:lunch", "at": 1, "x": "y" * 9001}}, self.path)[0], 413)


if __name__ == "__main__":
    unittest.main()
