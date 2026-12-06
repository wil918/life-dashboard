// Rules checks: node forge/test_core.mjs
import assert from "node:assert/strict";
import * as C from "./core.js";

const s = C.newState();
assert.ok(isFinite(C.clearTime(s, 1)), "a new weapon clears wave 1");
assert.equal(C.clearTime(s, 5), Infinity, "a new weapon stalls at the first warden");
// every head is the best choice for some wave mix at mid levels
s.lvl = { head: 15, core: 8, grip: 9 };
const wins = new Set();
for (let n = 15; n <= 30; n++) {
  let best = null;
  for (const h of Object.keys(C.MODULES.head)) { s.fit.head = h; const t = C.clearTime(s, n); if (!best || t < best[1]) best = [h, t]; }
  wins.add(best[0]);
}
assert.ok(wins.size >= 3, "at least three heads win some wave: " + [...wins]);
// offline progress is capped and pays
const o = C.newState(); o.lvl.head = 3;
const r = C.offline(o, 1e9);
assert.equal(r.secs, 8 * 3600);
assert.ok(r.scrap > 0 && o.scrap === r.scrap);
assert.equal(C.offline(o, 10), null);
// retire keeps unlocks and the rack, resets the rest
const p = C.newState(); p.best = 40; p.scrap = 1e6; p.owned.push("barrel"); p.lvl.head = 30;
const gain = C.retire(p);
assert.ok(gain > 0 && p.marks === gain && p.scrap === 0 && p.lvl.head === 0 && p.owned.includes("barrel") && p.rack.length === 1);
assert.equal(C.marksFor(C.RETIRE_WAVE - 1), 0);
// fallback names always carry a valid trait
for (let i = 0; i < 50; i++) { const n = C.fallbackName(p); const T = C.TRAITS[n.trait]; assert.ok(T && n.value >= T.lo && n.value <= T.hi && n.name); }
console.log("core ok, winning heads:", [...wins].join(", "));
