"""Tests for the weather line (no network): python3 -m unittest weather/test_weathersvc.py"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import weathersvc  # noqa: E402


def raw(temp, feels, code=3, wind=10, hourly_feels=None, rain=None, codes=None):
    hourly_feels = hourly_feels or [feels] * 11
    n = len(hourly_feels)
    return {
        "current": {"time": "2026-12-07T13:15", "temperature_2m": temp, "apparent_temperature": feels,
                    "weather_code": code, "wind_speed_10m": wind, "precipitation": 0, "is_day": 1},
        "hourly": {"time": [f"2026-12-07T{13 + i:02d}:00" if 13 + i < 24 else f"2026-12-08T{13 + i - 24:02d}:00" for i in range(n)],
                   "apparent_temperature": hourly_feels,
                   "precipitation_probability": rain or [0] * n,
                   "weather_code": codes or [code] * n,
                   "wind_speed_10m": [wind] * n},
    }


class Layers(unittest.TestCase):
    def test_counts_by_feels_like(self):
        self.assertEqual(weathersvc.layers(25, 25)["count"], 1)
        self.assertEqual(weathersvc.layers(14, 14)["count"], 2)
        self.assertEqual(weathersvc.layers(8, 8)["count"], 3)
        self.assertEqual(weathersvc.layers(-3, -3)["count"], 4)

    def test_uses_the_coldest_part_of_the_day(self):
        self.assertEqual(weathersvc.layers(15, 4)["count"], 3)

    def test_rain_makes_the_outer_layer_waterproof(self):
        l = weathersvc.layers(8, 8, wet=True)
        self.assertEqual(l["items"][-1], "waterproof jacket")
        self.assertIn("waterproof jacket", l["line"])
        self.assertIn("umbrella", weathersvc.layers(24, 24, wet=True)["extras"])

    def test_cold_and_swing_extras(self):
        l = weathersvc.layers(10, 2, swing=8)
        self.assertIn("scarf and gloves", l["extras"])
        self.assertIn("a top layer you can take off", l["extras"])
        self.assertTrue(l["line"].startswith("Three layers: T-shirt, knit, warm coat"))


class Summarise(unittest.TestCase):
    def test_now_and_later(self):
        d = weathersvc.summarise(raw(7.4, 3.6, hourly_feels=[3.6, 3, 2, 1.2, 1, 0.5, 0.4, 0, -0.2, -0.5, -1]), "London")
        self.assertEqual(d["now"]["temp"], 7)
        self.assertEqual(d["now"]["feels"], 4)
        self.assertEqual(d["now"]["sky"], "Overcast")
        self.assertEqual(d["later"]["feels_min"], 0)  # -0.5; the 11th hour is past the window
        self.assertEqual(d["layers"]["count"], 4)

    def test_quick_uses_only_now(self):
        d = weathersvc.summarise(raw(7.4, 3.6, hourly_feels=[3.6, 3, 2, 1.2, 1, 0.5, 0.4, 0, -0.2, -0.5, -1]), "London")
        self.assertEqual(d["layers"]["count"], 4)  # freezing later tonight
        self.assertEqual(d["quick"]["count"], 3)   # a few minutes out now

    def test_rain_chance_counts_as_wet(self):
        d = weathersvc.summarise(raw(10, 8, rain=[10, 20, 70] + [0] * 8), "London")
        self.assertEqual(d["later"]["rain_chance"], 70)
        self.assertTrue(d["layers"]["items"][-1].startswith("waterproof"))

    def test_missing_current_is_an_error(self):
        with self.assertRaises(ValueError):
            weathersvc.summarise({"current": {}, "hourly": {}}, "London")


class Cache(unittest.TestCase):
    def setUp(self):
        weathersvc._cache.update(at=0.0, key=None, data=None)
        self.calls = 0
        self.orig = weathersvc.fetch_raw

    def tearDown(self):
        weathersvc.fetch_raw = self.orig

    def test_caches_and_falls_back_to_stale(self):
        def ok(lat, lon):
            self.calls += 1
            return raw(12, 11)
        weathersvc.fetch_raw = ok
        self.assertEqual(weathersvc.current()[0], 200)
        weathersvc.current()
        self.assertEqual(self.calls, 1)

        def down(lat, lon):
            raise OSError("offline")
        weathersvc.fetch_raw = down
        status, body = weathersvc.current(force=True)
        self.assertEqual(status, 200)
        self.assertTrue(body["stale"])

    def test_error_without_cache(self):
        def down(lat, lon):
            raise OSError("offline")
        weathersvc.fetch_raw = down
        self.assertEqual(weathersvc.current()[0], 502)


if __name__ == "__main__":
    unittest.main()
