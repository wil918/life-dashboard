"""Weapon naming for the Forge game (/api/forge/*), using the local model.

The model is called only when a weapon is forged and again when it retires,
never during play (a mid-run reforge rolls a preset modifier in the page). It may only pick a name, a short line of flavour text and one
temper trait from a fixed list, with a value the server clamps, so it can
colour a weapon without breaking the game's balance. If Ollama is off or
slow, the page falls back to its own name generator.
"""
import json
import os
import re
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "assistant"))
import assistsvc  # noqa: E402  (shares the assistant's model settings)

PREFIX = "/api/forge/"
TIMEOUT = 45  # seconds; the first call may have to load the model

# trait id -> (label, min %, max %). Must match TRAITS in forge/game.js.
TRAITS = {
    "keen": ("crit chance", 1, 5),
    "heavy": ("damage", 3, 10),
    "quick": ("attack rate", 3, 10),
    "biting": ("armour pierce", 2, 8),
    "greedy": ("scrap found", 5, 15),
    "sweeping": ("cleave damage", 5, 15),
}

HEADS = {"blade", "barrel", "point", "weight", "sabre", "scatter", "cleaver", "rifle"}
# Must match PARTS in forge/core.js.
PARTS = {"standard", "long", "damped", "servo", "flywheel", "ballast", "capacitor", "ratchet",
         "lens", "prism", "coil", "magnet"}

SYSTEM = """You name weapons in a small idle game. The weapons are built from plain,
precise industrial modules: grips, cores, heads and other parts in grey-white panels, near-black
mechanics and small blue lights, like 1960s German audio equipment. Names are short (1 to 3 words),
can read like a product designation or a quiet proper noun, and never use the words
"blade of", "doom", "shadow" or "destiny". Reply with JSON only:
{"name": "...", "epithet": "...", "lore": "...", "trait": "...", "value": N}
- epithet: 2 to 5 words, lower case, e.g. "the patient instrument"
- lore: one sentence, at most 20 words, dry and specific
- trait: one of %s
- value: a whole number in that trait's range: %s"""


# How grand a retired weapon's final name may be, by the grade it reached.
TONES = [(5, "plain, like a model number"), (11, "notable, with an epithet"),
         (17, "renowned, with a short line of history"), (99, "legendary, the grandest you may use")]
FINAL = """This weapon is being retired to the rack. Give it its final name. Keep its
current name's spirit (it may grow from it). The tone must be: %s.
Reply with JSON only: {"name": "...", "epithet": "...", "lore": "..."}
Same style rules as before; lore one sentence about what it did, at most 24 words."""


def tone_for(grade):
    g = max(0, int(grade or 0))
    return next(t for top, t in TONES if g <= top)


def _clean(s, n):
    s = re.sub(r"[\x00-\x1f<>]", "", str(s or "")).strip().strip('"')
    return s[:n]


def name_weapon(spec, cfg=None, opener=urllib.request.urlopen):
    """spec: {"head": id, "modules": [ids], "wave": int, "stats": {...}} -> (status, dict)."""
    cfg = cfg or assistsvc.settings()
    mods = spec.get("modules") or []
    if spec.get("head") not in HEADS or not isinstance(mods, list) or len(mods) > 64 or any(m not in PARTS for m in mods):
        return 400, {"error": "unknown parts"}
    ranges = ", ".join(f"{k} {lo}-{hi}" for k, (_, lo, hi) in TRAITS.items())
    stats = spec.get("stats") or {}
    brief = {
        "head": spec["head"], "modules": mods,
        "damage": round(float(stats.get("dmg", 0)), 1), "attacks_per_second": round(float(stats.get("rate", 0)), 2),
        "crit_chance": round(float(stats.get("crit", 0)), 2), "best_wave": int(spec.get("wave") or 1),
    }
    final = bool(spec.get("final"))
    if final:
        brief.update(grade=int(spec.get("grade") or 0), current_name=_clean(spec.get("name"), 32),
                     modifier=_clean(spec.get("modifier"), 16))
    system = SYSTEM % (", ".join(TRAITS), ranges) + ("\n\n" + FINAL % tone_for(spec.get("grade")) if final else "")
    body = json.dumps({
        "model": cfg["model"], "stream": False, "think": False, "format": "json", "keep_alive": "10m",
        "options": {"temperature": 0.9, "num_ctx": 2048, "num_predict": 160},
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": ("Give this retired weapon its final name: " if final else "Name this weapon: ") + json.dumps(brief)},
        ],
    }).encode()
    req = urllib.request.Request(cfg["ollama_url"].rstrip("/") + "/api/chat", data=body,
                                 headers={"Content-Type": "application/json"})
    try:
        with opener(req, timeout=TIMEOUT) as r:
            content = json.loads(r.read())["message"]["content"]
        out = json.loads(content)
    except Exception as e:  # Ollama off, model missing, bad JSON: the page uses its fallback
        return 503, {"error": "model unavailable", "detail": type(e).__name__}
    name = _clean(out.get("name"), 32)
    if not name:
        return 503, {"error": "model gave no name"}
    if final:
        return 200, {"name": name, "epithet": _clean(out.get("epithet"), 48).lower(), "lore": _clean(out.get("lore"), 180), "source": "model"}
    trait = out.get("trait") if out.get("trait") in TRAITS else "heavy"
    _, lo, hi = TRAITS[trait]
    try:
        value = int(round(float(out.get("value"))))
    except (TypeError, ValueError):
        value = lo
    value = max(lo, min(hi, value))
    return 200, {"name": name, "epithet": _clean(out.get("epithet"), 48).lower(),
                 "lore": _clean(out.get("lore"), 160), "trait": trait, "value": value, "source": "model"}


def handle_api(method, path, body):
    if path == PREFIX + "name" and method == "POST":
        try:
            spec = json.loads(body or b"{}")
        except ValueError:
            return 400, {"error": "bad json"}
        if not isinstance(spec, dict):
            return 400, {"error": "bad json"}
        return name_weapon(spec)
    if path == PREFIX + "status" and method == "GET":
        return 200, assistsvc.model_status()
    return 404, {"error": "not found"}
