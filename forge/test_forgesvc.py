import io
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import forgesvc  # noqa: E402

CFG = {"model": "m", "ollama_url": "http://x"}
SPEC = {"head": "blade", "modules": ["flywheel", "standard", "magnet"], "wave": 12, "stats": {"dmg": 50, "rate": 1.5, "crit": .05}}


def opener_for(content):
    class R(io.BytesIO):
        def __enter__(self): return self
        def __exit__(self, *a): return False
    def opener(req, timeout):
        opener.body = json.loads(req.data)
        return R(json.dumps({"message": {"content": content}}).encode())
    return opener


class NameTest(unittest.TestCase):
    def test_good_reply(self):
        op = opener_for(json.dumps({"name": "Even Margin", "epithet": "The Patient Instrument", "lore": "Cuts on time.", "trait": "keen", "value": 4}))
        status, out = forgesvc.name_weapon(SPEC, CFG, op)
        self.assertEqual(status, 200)
        self.assertEqual(out["name"], "Even Margin")
        self.assertEqual(out["epithet"], "the patient instrument")
        self.assertEqual((out["trait"], out["value"]), ("keen", 4))
        self.assertEqual(op.body["format"], "json")
        self.assertFalse(op.body["think"])

    def test_clamps_trait_and_value(self):
        op = opener_for(json.dumps({"name": "X<script>", "trait": "godlike", "value": 999}))
        status, out = forgesvc.name_weapon(SPEC, CFG, op)
        self.assertEqual(status, 200)
        self.assertEqual(out["name"], "Xscript")
        self.assertEqual(out["trait"], "heavy")
        self.assertEqual(out["value"], 10)
        op = opener_for(json.dumps({"name": "Y", "trait": "greedy", "value": -5}))
        self.assertEqual(forgesvc.name_weapon(SPEC, CFG, op)[1]["value"], 5)

    def test_model_off_or_bad_json(self):
        def down(req, timeout): raise OSError("refused")
        self.assertEqual(forgesvc.name_weapon(SPEC, CFG, down)[0], 503)
        self.assertEqual(forgesvc.name_weapon(SPEC, CFG, opener_for("not json"))[0], 503)
        self.assertEqual(forgesvc.name_weapon(SPEC, CFG, opener_for('{"name": ""}'))[0], 503)

    def test_rejects_unknown_parts(self):
        self.assertEqual(forgesvc.name_weapon(dict(SPEC, head="laser"), CFG, opener_for("{}"))[0], 400)
        self.assertEqual(forgesvc.name_weapon(dict(SPEC, modules=["laser"]), CFG, opener_for("{}"))[0], 400)

    def test_final_name_at_retirement(self):
        op = opener_for(json.dumps({"name": "The Long Margin", "epithet": "Kept Its Line", "lore": "Held wave 60."}))
        status, out = forgesvc.name_weapon(dict(SPEC, head="sabre", final=True, grade=13, name="Even Margin", modifier="Keen"), CFG, op)
        self.assertEqual(status, 200)
        self.assertEqual(out["name"], "The Long Margin")
        self.assertNotIn("trait", out)
        self.assertIn("renowned", op.body["messages"][0]["content"])
        self.assertEqual(forgesvc.tone_for(2), "plain, like a model number")
        self.assertTrue(forgesvc.tone_for(25).startswith("legendary"))

    def test_api_routes(self):
        self.assertEqual(forgesvc.handle_api("POST", "/api/forge/name", b"[1]")[0], 400)
        self.assertEqual(forgesvc.handle_api("GET", "/api/forge/nope", b"")[0], 404)


if __name__ == "__main__":
    unittest.main()
