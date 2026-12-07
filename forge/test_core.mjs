// Rules checks: node forge/test_core.mjs
import assert from "node:assert/strict";
import * as C from "./core.js";

// building
const s = C.newState();
assert.equal(C.slotsOf(s), 3); assert.equal(s.points, 10);
assert.equal(C.canAdd(s, "flywheel"), null);
C.add(s, "flywheel"); C.add(s, "magnet");
assert.equal(C.canAdd(s, "lens"), "Leave a slot for a head", "the last slot is kept for a head");
assert.ok(C.add(s, "blade"));
assert.equal(C.canAdd(s, "point"), "No free slot");
assert.equal(s.points, 10 - C.partCost("flywheel") - C.partCost("magnet") - C.partCost("blade"));
assert.ok(C.remove(s, 2)); assert.equal(s.build.length, 2);
assert.ok(C.add(s, "blade"));
assert.equal(C.canAdd(s, "barrel"), "No free slot");
assert.ok(C.remove(s, 1)); assert.equal(s.build.length, 1, "taking a module off takes the blade on its end too");
assert.ok(C.add(s, "blade"));
assert.equal(C.canAdd(s, "barrel"), "One head per weapon");
// prices follow stats: stronger versions of a stat cost more
assert.ok(C.partCost("prism") > C.partCost("lens"));
for (const id of Object.keys(C.PARTS)) assert.ok(C.partCost(id) >= 1 && C.partCost(id) <= 6, id);
// fighting
s.phase = "fight";
assert.ok(isFinite(C.clearTime(s, 1)), "a starting weapon clears wave 1");
assert.equal(C.clearTime(s, 10), Infinity, "and stalls by the second warden");
assert.equal(C.remove(s, 0), false, "the build locks once you fight");
// upgrades
s.scrap = 1e9;
const before = C.stats(s).dmg;
assert.ok(C.upgrade(s, 0)); assert.ok(C.stats(s).dmg > before);
// enhancing: odds add up, low grades never go down, cracks only from +10
for (let g = 0; g <= C.GRADE_MAX; g++) { const o = C.odds(g); const t = o.fine + o.great + o.hold + o.slip + o.crack; assert.ok(Math.abs(t - 1) < 1e-9, "odds sum at +" + g); }
assert.equal(C.odds(2).slip, 0); assert.equal(C.odds(9).crack, 0); assert.ok(C.odds(12).crack > 0);
s.grade = 12; s.peak = 12; const r = C.enhance(s, () => 0.99999); assert.equal(r.out, "crack"); assert.equal(s.grade, 6); assert.equal(s.peak, 12);
s.grade = 0; assert.equal(C.enhance(s, () => 0).out, "fine"); assert.equal(s.grade, 1);
// offline progress is capped and pays
s.wave = 1;
const o = C.offline(s, 1e9);
assert.equal(o.secs, 8 * 3600); assert.ok(o.scrap > 0);
assert.equal(C.offline(s, 10), null);
// retire and perks
s.best = 40; const gain = C.retire(s);
assert.ok(gain > 0 && s.marks === gain && s.phase === "build" && s.build.length === 0 && s.grade === 0 && s.rack.length === 1);
s.marks = 100; assert.ok(C.buyPerk(s, "slots")); assert.equal(C.slotsOf(s), 4);
assert.ok(C.buyPerk(s, "points")); assert.equal(s.points, 13, "a points perk bought at the workbench counts now");
assert.equal(C.marksFor(C.RETIRE_WAVE - 1), 0);
for (let i = 0; i < 50; i++) { s.build = [{ id: "point", lvl: 0 }]; const n = C.fallbackName(s); const T = C.TRAITS[n.trait]; assert.ok(T && n.value >= T.lo && n.value <= T.hi && n.name); }
console.log("core ok");

// sockets: a tree of modules
{
  const s = C.newState(); s.perks.slots = 5; s.points = 99;
  assert.ok(C.add(s, "standard"));                       // grip on the butt
  assert.ok(C.add(s, "flywheel"));                       // carries on along the line
  assert.deepEqual([s.build[1].p, s.build[1].k], [0, "end"]);
  assert.ok(C.add(s, "capacitor", { p: 1, k: "bottom" })); // hangs under the flywheel
  assert.ok(C.add(s, "lens", { p: 2, k: "near" }));        // off the capacitor: grows outwards
  assert.equal(C.add(s, "coil", { p: 1, k: "bottom" }), false, "socket taken");
  assert.equal(C.add(s, "blade", { p: 2, k: "end" }), false, "heads only on the main line");
  assert.ok(C.add(s, "blade", { p: 1, k: "end" }));
  assert.deepEqual(C.mainChain(s.build), [0, 1, 4]);
  assert.ok(!C.openSockets(s.build, "coil").some((o) => o.p === 4), "nothing hangs off a head");
  const pts = s.points;
  assert.ok(C.remove(s, 2));                               // capacitor and the lens on it
  assert.equal(s.build.length, 3);
  assert.equal(s.points, pts + C.partCost("capacitor") + C.partCost("lens"));
  assert.deepEqual(C.mainChain(s.build), [0, 1, 2]);
  const old = [{ id: "blade", lvl: 2 }, { id: "coil", lvl: 0 }, { id: "long", lvl: 1 }];
  C.normalize(old);
  assert.deepEqual(C.mainChain(old), [2, 1, 0], "old saves become grip, core, head in a line");
}
console.log("sockets ok");
{
  // head first, then modules slot in behind it
  const s = C.newState(); s.points = 99;
  assert.ok(C.add(s, "blade")); assert.ok(C.add(s, "flywheel"));
  assert.deepEqual(C.mainChain(s.build).map((i) => s.build[i].id), ["flywheel", "blade"]);
  assert.equal(s.build.find((m) => m.id === "blade").p, 1, "the blade moved to the flywheel's end");
}
console.log("insert ok");
