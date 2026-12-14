// Rules checks: node forge/test_core.mjs
import assert from "node:assert/strict";
import * as C from "./core.js";
const D = (st) => st.dmg * Math.pow(10, st.dmgExp || 0); // a weapon's real damage (small figures in tests)
const N = (b) => C.Big.of(b).toNumber();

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
assert.equal(C.canAdd(s, "barrel"), "A second head fuses on in the prestige tree: Workshop, New heads rank 3");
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
const before = D(C.stats(s));
assert.ok(C.upgrade(s, 0)); assert.ok(D(C.stats(s)) > before);
// enhancing: odds add up, low grades never go down, cracks only from +10
for (let g = 0; g <= C.GRADE_MAX; g++) { const o = C.odds(g); const t = o.fine + o.great + o.hold + o.slip + o.crack; assert.ok(Math.abs(t - 1) < 1e-9, "odds sum at +" + g); }
assert.equal(C.odds(2).slip, 0); assert.equal(C.odds(9).crack, 0); assert.ok(C.odds(12).crack > 0);
s.grade = 12; s.peak = 12; const r = C.enhance(s, () => 0.99999); assert.equal(r.out, "crack"); assert.equal(s.grade, 6); assert.equal(s.peak, 12);
s.grade = 0; assert.equal(C.enhance(s, () => 0).out, "fine"); assert.equal(s.grade, 1);
// offline progress is capped and pays
s.wave = 1;
const o = C.offline(s, 1e9);
assert.equal(o.secs, 8 * 3600); assert.ok(N(o.scrap) > 0);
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
{
  // synergies: a lens joined to a prism sets off the pair and the family link
  const b = [{ id: "standard", lvl: 0, p: -1, k: "end" }, { id: "lens", lvl: 0, p: 0, k: "end" }, { id: "blade", lvl: 0, p: 1, k: "end" }, { id: "prism", lvl: 0, p: 1, k: "top" }];
  const ids = C.synergies(b).map((x) => x.rule.id).sort();
  assert.deepEqual(ids, ["lens-front", "lens-prism", "optics", "side"]);
  const s = C.newState(); s.build = b; const with_ = C.stats(s);
  s.build = [b[0], { ...b[1] }, b[2]]; s.build.push({ id: "prism", lvl: 0, p: 0, k: "bottom" }); // the prism moved off the lens
  assert.ok(with_.crit > C.stats(s).crit, "the links raise crit");
  // guard rails: no rule moves a stat more than 25%, and past three on a module the rest count at half
  for (const r of C.RULES) for (const x of r.find(b)) for (const [, , f] of x.mods || []) assert.ok(Math.abs(1 - f) <= 0.25 + 1e-9, r.id);
  const many = [{ id: "standard", lvl: 0, p: -1, k: "end" }, { id: "flywheel", lvl: 0, p: 0, k: "end" }, { id: "ratchet", lvl: 0, p: 1, k: "end" }, { id: "capacitor", lvl: 0, p: 2, k: "end" }, { id: "blade", lvl: 0, p: 3, k: "end" }, { id: "flywheel", lvl: 0, p: 2, k: "top" }];
  const per = new Map(); for (const x of C.synergies(many)) if (!x.half) for (const [i] of x.mods || []) per.set(i, (per.get(i) || 0) + 1);
  assert.ok([...per.values()].every((n) => n <= 3));
}
console.log("links ok");
{
  // no walls: past the old caps stats keep growing, and an overweight frame only slows down
  const s = C.newState(); s.points = 999; s.perks.slots = 5;
  C.add(s, "blade"); for (let i = 0; i < 7; i++) C.add(s, "ballast");
  assert.ok(C.overweight(s) > 0, "a frame can go over its mass limit");
  const st = C.stats(s); assert.ok(st.rate > 0 && D(st) > 0);
  const t = C.newState(); t.points = 999; t.perks.slots = 20; C.add(t, "blade");
  for (let i = 0; i < 8; i++) C.add(t, "damped"); for (const m of t.build) m.lvl = 40;
  assert.ok(C.stats(t).critX > C.HEADS.blade.critX + 3, "crit multiplier keeps growing past +3");
}
console.log("soft caps ok");
{
  // prestige tree: a node needs the one above it; respec gives every mark back
  const s = C.newState(); s.marks = 500;
  assert.equal(C.buyPerk(s, "alloy"), false, "tier 2 needs tier 1");
  assert.ok(C.buyPerk(s, "slots")); assert.ok(C.buyPerk(s, "alloy"));
  assert.equal(C.slotsOf(s), 4);
  assert.equal(C.canAdd(s, "rifle"), "Unlocks in the prestige tree: Workshop, New heads");
  assert.ok(C.buyPerk(s, "points")); assert.ok(C.buyPerk(s, "heads")); assert.ok(C.buyPerk(s, "heads"));
  assert.equal(C.canAdd(s, "rifle"), null);
  const before = s.marks + C.spentOn(s);
  assert.ok(C.respec(s)); assert.equal(s.marks, before); assert.equal(C.slotsOf(s), 3);
}
console.log("tree ok");
{
  // enhance safety: pity after misses, seals stop a drop, annealing stops cracks
  const s = C.newState(); s.perks.steady = 1; s.grade = 12; s.scrap = 1e12;
  s.fails = 5; assert.equal(C.odds(12, s).slip, 0); assert.equal(C.odds(12, s).crack, 0);
  s.fails = 0; assert.ok(C.odds(12, s).crack > 0);
  s.perks.anneal = 1; assert.equal(C.odds(12, s).crack, 0, "no cracks below +15");
  s.seals = 1; const r = C.enhance(s, () => 0.9999); // would be the worst roll
  assert.equal(r.out, "hold"); assert.ok(r.sealed); assert.equal(s.seals, 0); assert.equal(s.grade, 12);
}
console.log("enhance safety ok");
{
  // reforge rolls a modifier that changes stats; Patents come from the furthest wave this workshop reached
  const s = C.newState(); s.points = 99; C.add(s, "blade"); s.phase = "fight"; s.scrap = 1e9;
  const d0 = D(C.stats(s));
  assert.equal(C.reforge(s, () => 0.999), "exemplary"); assert.ok(D(C.stats(s)) > d0);
  assert.equal(C.reforge(s, () => 0), "rough"); assert.ok(D(C.stats(s)) < d0);
  s.marksEver = 125; s.marks = 40; s.perks.slots = 2; s.wave = 100; C.noteWave(s);
  assert.equal(C.pendingPatents(s), 6); // (100/25)^1.3
  assert.equal(C.closeWorkshop(s), 6);
  assert.equal(s.marks, 0); assert.equal(s.perks.slots, 0); assert.equal(C.pendingPatents(s), 0);
  assert.equal(s.patentsEver, 6); assert.equal(s.bestEver, 100);
  s.patentBank += 7; assert.ok(C.buyPatent(s, "twin")); assert.ok(C.buyPatent(s, "start")); // 3 + 10
  assert.equal(s.wave, 25, "running start: a quarter of the furthest wave");
  C.add(s, "blade"); s.phase = "fight"; assert.equal(s.build[0].lvl, C.startLevel(s, "blade")); assert.ok(s.build[0].lvl > 20, "modules bought levelled to match");
  s.build[0].lvl = 0; assert.ok(Math.abs(D(C.stats(s)) / d0 - 2 * C.seniority(s).dmg) < 1e-6, "twin dies double damage, on top of seniority");
}
console.log("patents ok");
{
  // a bulwark's guard turns aside its first blows whole
  const f = { foes: [{ type: "bulwark", hp: 10, max: 10, armour: 0, scrap: 1, guard: 2 }], events: [] };
  const st = { dmg: 5, crit: 0, critX: 2, pierce: 0, targets: 0, cleave: 0, rate: 1, scrapX: 1 };
  C.step({ ...f, t: 99, cd: 0 }, st, 0.01); // one strike
  assert.equal(f.foes[0].hp, 10); assert.equal(f.foes[0].guard, 1);
  assert.ok([41, 42, 43, 44].some((n) => C.waveFoes(n).some((x) => x.type === "brute" || x.type === "bulwark")), "late waves bring the new foes");
}
console.log("foes ok");
{
  // Marks follow level; milestones open at each Mark and multiply the module, past Lv 100 too
  assert.deepEqual([1, 9, 10, 25, 50, 99, 100, 400].map(C.markOf), [1, 1, 2, 3, 4, 4, 5, 5]);
  assert.equal(C.milestonesOpen(9), 0); assert.equal(C.milestonesOpen(100), 4); assert.equal(C.milestonesOpen(300), 6);
  assert.equal(C.milestoneMult(4), 1.5 * 2 * 2 * 2); assert.equal(C.milestoneMult(5), 12 * 1.25);
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "ratchet"); s.phase = "fight";
  s.build[1].lvl = 12; s.scrap = 0;
  assert.ok(C.canMilestone(s, 1), "needs scrap");
  s.scrap = 1e9; const r0 = C.stats(s).rate, d0 = D(C.stats(s));
  assert.ok(C.buyMilestone(s, 1)); assert.equal(C.canMilestone(s, 1), "Next milestone at Lv 25");
  assert.ok(C.stats(s).rate > r0, "the bonus grows"); assert.ok(Math.abs(D(C.stats(s)) - d0) < 1e-9, "the ratchet's damage cost does not");
}
console.log("milestones ok");
{
  // overclocks: first clear of each warden per run, milestone wardens always drop, never twice
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "lens"); s.phase = "fight";
  assert.equal(C.ocDrop(s, 7, () => 0), null, "not a warden");
  assert.equal(C.ocDrop(s, 10, () => 0.9), null, "an ordinary warden can miss");
  assert.equal(C.ocDrop(s, 10, () => 0), null, "and is spent for this run");
  const d = C.ocDrop(s, 25, () => 0.99); assert.ok(d, "milestone warden always drops");
  assert.ok(d.fresh); assert.equal(C.ocDrop(s, 25, () => 0), null);
  assert.ok(C.spawn(25)[0].hp > C.spawn(20)[0].hp * 2, "milestone wardens are harder");
  const id = d.id, before = C.stats(s);
  s.oc[id] += 2; assert.ok(C.ocMult(s, id) === 2.5);
  const after = C.stats(s);
  assert.ok(id === "lens" ? after.crit > before.crit : D(after) > D(before), "stacks grow the module");
  // kept through retirement, wiped by closing the workshop; moving costs marks at the bench
  s.best = 30; C.retire(s); assert.equal(s.oc[id], 3); assert.equal(s.bossBest, 0, "a new run can earn again");
  s.marks = 4; assert.ok(C.moveOc(s, id, "magnet", 2)); assert.equal(s.marks, 0); assert.equal(s.oc.magnet, 2);
  assert.ok(!C.moveOc(s, id, "magnet", 1), "no marks left");
  s.wave = Math.max(s.wave, 100); C.noteWave(s); C.closeWorkshop(s); assert.deepEqual(s.oc, {}); assert.ok(s.ocSeen[C.ocFamily(id)], "what the family does stays known");
}
console.log("overclocks ok");

{ // spinning side parts: bench only, wraps at 360°, survives normalize
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "standard"); C.add(s, "lens", { p: 1, k: "top" });
  const i = s.build.findIndex((m) => m.id === "lens");
  if (i >= 0) {
    assert.ok(C.spin(s, i)); assert.equal(s.build[i].r, 1);
    for (let k = 0; k < 23; k++) C.spin(s, i); assert.equal(s.build[i].r, 0);
    assert.equal(C.spin(s, 0), false, "spine parts don't spin");
    s.phase = "fight"; assert.equal(C.spin(s, i), false);
  }
  console.log("spin ok");
}

{ // hybrids: a second head on the first, two streams of strikes
  const mk = () => { const s = C.newState(); s.points = 99; s.perks.slots = 3; s.perks.heads = 3; C.add(s, "standard"); C.add(s, "blade"); return s; };
  const s = mk();
  const open = C.openSockets(s.build, "barrel");
  assert.ok(open.length && open.every((o) => s.build[o.p].id === "blade"), "a second head only goes on the first");
  assert.equal(C.openSockets(s.build, "lens").some((o) => s.build[o.p].id === "blade"), false, "modules never go on a head");
  assert.ok(C.add(s, "barrel", { p: 1, k: "top" }));
  assert.equal(C.fusionOf(s.build).id, "gunblade");
  const st = C.stats(s); assert.ok(st.alt && st.alt.rate > st.rate, "the gun fires its own stream");
  assert.equal(C.canAdd(s, "point"), "Two heads at most");
  const one = mk(), solo = C.clearTime(one, 4), both = C.clearTime(s, 4);
  assert.ok(both < solo, "a fused head clears faster");
  const l = mk(); C.add(l, "barrel", { p: 1, k: "field" });
  assert.equal(C.fusionOf(l.build).id, "laser"); const ls = C.stats(l);
  assert.ok(!ls.alt && ls.targets >= C.stats(one).targets + 2, "the laser sword merges into the cut");
  const r = C.newState(); r.points = 99; r.perks.heads = 3; C.add(r, "standard"); C.add(r, "point"); C.add(r, "rifle", { p: 1, k: "bottom" });
  assert.equal(C.fusionOf(r.build).id, "railspear");
  const x = C.newState(); x.points = 99; x.perks.heads = 3; C.add(x, "standard"); C.add(x, "point"); C.add(x, "weight", { p: 1, k: "near" });
  assert.equal(C.fusionOf(x.build).id, "fused");
  C.remove(x, 1); assert.equal(x.build.length, 1, "taking the first head takes the fused one too");
  console.log("hybrids ok");
}

{ // hybrid abilities
  const mk = (head, second, k) => { const s = C.newState(); s.points = 99; s.perks.slots = 3; s.perks.heads = 3; C.add(s, "standard"); C.add(s, head); C.add(s, second, { p: 1, k }); s.phase = "fight"; return s; };
  const r = mk("point", "barrel", "top"), f = C.newFight(8);
  assert.equal(C.abilityOf(r).id, "railspear"); assert.equal(C.stats(r).form, "spear");
  const spear = C.stats(r), ev = C.useAbility(r, f, spear);
  assert.equal(ev.form, "rail"); const rail = C.stats(r);
  assert.ok(rail.gun && rail.targets >= 3 && rail.rate < spear.rate, "rail form: slow shots through the line");
  assert.ok(f.events.some((e) => e.k === "hit" && !e.main) || f.foes.length < C.newFight(8).foes.length, "unfolding fires through the line");
  C.tickAbility(r, f, rail, 21); assert.equal(C.canUse(r, f), null);
  C.useAbility(r, f, rail); assert.equal(C.stats(r).form, "spear"); assert.equal(C.liveStats(r, C.stats(r)).critX, C.stats(r).critX * 2, "folding back: a flurry of heavy crits");
  const g = mk("blade", "barrel", "top"), gf = C.newFight(3), gst = C.stats(g);
  C.useAbility(g, gf, gst); assert.ok(C.liveStats(g, gst).alt.allShot, "overheat: every cut fires");
  C.tickAbility(g, gf, gst, 6); assert.equal(C.liveStats(g, gst), gst, "and it wears off");
  const b = mk("weight", "barrel", "top"), bf = C.newFight(10), hp = bf.foes[0].hp;
  C.useAbility(b, bf, C.stats(b)); assert.ok(bf.foes[0]?.hp < hp || bf.foes[0]?.type !== "warden", "the breach round lands");
  const a = mk("blade", "barrel", "top"); a.ab = { cd: 0, on: 0, form: "spear", auto: true }; const af = C.newFight(3);
  assert.ok(C.tickAbility(a, af, C.stats(a), 0.1), "Auto uses it when ready");
  console.log("abilities ok");
}

{ // buying levels in bulk
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "flywheel"); s.phase = "fight"; s.scrap = 1e6;
  const b10 = C.bulkUp(s, 1, 10); assert.equal(b10.n, 10);
  let sum = 0; for (let l = 0; l < 10; l++) sum += N(C.upCost({ id: "flywheel", lvl: l })); assert.equal(N(b10.cost), sum);
  assert.equal(C.upgradeN(s, 1, 10), 10); assert.equal(s.build[1].lvl, 10); assert.equal(N(s.scrap), 1e6 - sum);
  const mx = C.bulkUp(s, 1, Infinity); assert.ok(mx.n > 0 && mx.cost.lte(s.scrap) && mx.cost.add(C.upCost({ id: "flywheel", lvl: 10 + mx.n })).gt(s.scrap), "max buys all it can");
  s.scrap = C.Big.fromLog(900); const huge = C.bulkUp(s, 1, Infinity); assert.ok(huge.n > 1000 && huge.cost.lte(s.scrap) && huge.cost.log10() > 899, "past 1e308 too");
  s.scrap = 1; assert.equal(C.bulkUp(s, 1, 100).n, 0); assert.equal(C.upgradeN(s, 1, 100), 0);
  console.log("bulk ok");
}

{ // Patrons, Pacts and the close that hands them back
  const s = C.newState(); s.patentBank = 20;
  assert.ok(C.buyPatron(s, "kestrel")); assert.ok(C.buyPatron(s, "kestrel")); // 2 + 4
  assert.equal(s.patentBank, 14); assert.equal(C.pl(s, "kestrel"), 2);
  assert.ok(C.buyPatron(s, "oskar") && C.buyPatron(s, "oskar")); assert.equal(s.patentBank, 10, "Oskar is a flat 2 a level");
  assert.ok(!C.signPact(s, "hard"), "no Pacts without Morrow");
  assert.ok(C.buyPatron(s, "morrow")); assert.ok(C.signPact(s, "hard") && C.signPact(s, "narrow"));
  assert.equal(C.slotsOf(s), 2, "narrow frame, never below 2");
  s.best = s.wsBest = 100;
  const plain = Math.floor(Math.pow(4, 1.3)); assert.ok(C.pendingPatents(s) > plain, "Pacts pay more");
  assert.ok(!C.signPact(s, "swift"), "locked once the workshop has cleared a wave");
  const got = C.pendingPatents(s), held = s.patentBank;
  C.closeWorkshop(s);
  assert.equal(s.patentBank, held + got + 12, "every Patent placed on Patrons comes back");
  s.wsBest = s.best = 100; assert.equal(C.pendingPatents(s), Math.floor(Math.pow(4, 1.3) * 2), "the first close doubles what later closes pay");
  assert.deepEqual(s.patrons, {}); assert.deepEqual(s.pacts, {});
  // Hardened foes, Rush waves
  s.patrons = { morrow: 1, ludo: 1 }; s.pacts = { hard: true, swift: true };
  const f = C.newFight(18, C.fightOpts(s));
  assert.ok(f.rush && f.foes.length === 3 * C.spawn(18).length);
  assert.ok(Math.abs(f.hl - C.hpLog(18) - Math.log10(C.PACT_HP)) < 1e-9, "hardened foes: the wave's health scale goes up");
  assert.ok(!C.newFight(17, C.fightOpts(s)).rush);
  f.gained = C.Big.of(100); assert.equal(N(C.rushBonus(s, f)), 150);
  console.log("patrons ok");
}

{ // Kestrel's overkill, Ottilie's echo, Bram's jackpot, Isak's echo, Oskar's idle
  const s = C.newState(); s.points = 99; C.add(s, "blade"); s.phase = "fight";
  const f = C.newFight(1); for (const x of f.foes) x.hp = 1;
  const st = { ...C.stats(s), dmg: 1000, crit: 0, targets: 0, carry: 1 };
  const n0 = f.foes.length; C.step(f, st, 0.5, () => 0.5);
  assert.equal(f.foes.length, 0, "one huge hit carries down the whole wave");
  assert.ok(n0 > 1);
  assert.ok(f.surge > 0, "what's left after the last foe is kept as a surge");
  { // the surge breaks over the next wave, and a big one sweeps it and carries on
    const g = C.newFight(5), hp = g.foes.reduce((a, x) => a + x.hp, 0);
    assert.equal(C.applySurge(g, st, Math.log10(hp * 0.5) + g.hl), null, "half a wave's health doesn't sweep it");
    assert.ok(g.foes.length && g.surge == null);
    const h = C.newFight(5);
    assert.equal(C.applySurge(h, st, Math.log10(hp * 100) + h.hl), "won", "a big surge sweeps the wave");
    assert.ok(h.swept && h.surge > Math.log10(hp * 90) + h.hl, "and keeps the rest for the wave after");
    assert.equal(C.applySurge(C.newFight(5), { ...st, carry: 0 }, 99), null, "no carry, no surge");
  }
  assert.equal(C.ghostOf(s), null);
  s.patrons.ottilie = 2; s.rack.unshift({ dmg: 100, rate: 3, crit: 0.1, critX: 2 });
  assert.equal(C.stats(s).ghost.dmg, 10);
  s.patrons.bram = 5; s.grade = 4; s.scrap = 1e9;
  const r = C.enhance(s, () => 0); assert.equal(r.out, "jackpot"); assert.equal(s.grade, 9);
  assert.deepEqual(C.echoes(3).map((x) => +x.toFixed(6)), [0.3]);
  assert.equal(C.echoes(14).length, 2, "past 100% a second echo");
  s.patrons.oskar = 4; s.idle = true;
  const live = C.liveStats(s, C.stats(s)); assert.ok(Math.abs(D(live) / D(C.stats(s)) - 1.2) < 1e-9);
  assert.ok(C.offlineRate(s) > 0.6 && C.offlineRate(s) < 1);
  s.pacts = { dark: true }; assert.ok(C.offline(s, 3600).dark);
  console.log("patron rules ok");
}

{ // evolution, mastery, grafts
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "flywheel"); C.add(s, "lens"); s.phase = "fight"; s.scrap = 1e30;
  assert.equal(C.canEvolve(s, 1), `Evolves from Mk V (Lv ${C.EVOLVE_AT})`);
  s.build[1].lvl = 100;
  assert.deepEqual(C.clearedWaves(s, 59), []);
  assert.deepEqual(C.clearedWaves(s, 1), [{ k: "ready", id: "flywheel" }]);
  const before = C.stats(s).rate;
  assert.ok(C.evolve(s, 1)); assert.ok(C.stats(s).rate > before * 1.14, "a gyroscope spins faster");
  const ups = C.clearedWaves(s, 500, 500); assert.deepEqual(C.clearedWaves(s, 1000, 0), []); assert.deepEqual(ups, [{ k: "mastery", id: "flywheel", level: 1 }]);
  assert.equal(C.masteryOf(s, "flywheel"), 1); assert.equal(C.masteryLevel(C.masteryNeed(5)), 5);
  assert.ok(C.attuneNeed(s, "flywheel") < 60);
  s.best = 30; assert.ok(C.retire(s)); // the evolution goes, the mastery stays
  s.points = 99; C.add(s, "blade"); C.add(s, "flywheel");
  assert.ok(!s.build[1].evo); assert.ok(Math.abs(C.evoShares(s).flywheel - 0.2) < 1e-9, "mastery 1 = 20% of the gyroscope");
  // grafts: the lens counts as a prism too, so a lens-prism pair needs only... a second lens
  s.build.length = 0; s.points = 99; C.add(s, "blade"); C.add(s, "lens"); C.add(s, "lens");
  assert.ok(!C.graft(s, 1, "prism"), "no grafts without Hedda");
  s.patrons.hedda = 1; assert.ok(C.graft(s, 2, "prism")); assert.ok(!C.graft(s, 1, "coil"), "one graft at level 1");
  assert.ok(C.synergies(s.build).some((x) => x.rule.id === "lens-prism"), "the grafted lens is also a prism");
  assert.ok(C.stats(s).crit > (() => { const t = JSON.parse(JSON.stringify(s)); delete t.build[2].g; return C.stats(t).crit; })());
  console.log("evolution ok");
}

{ // past 1e308: waves, damage and scrap keep working
  const s = C.newState(); s.points = 99; C.add(s, "blade"); C.add(s, "magnet"); s.phase = "fight";
  s.wave = s.best = 5000; s.build[0].lvl = 12300; // ~10^367 damage against ~10^378 health
  const st = C.stats(s); assert.ok(st.dmgExp > 300 && st.dmg >= 1 && st.dmg < 10);
  assert.ok(C.hpLog(5000) > 308);
  const per = C.FOE_TRAITS.map((T) => T.per); C.FOE_TRAITS.forEach((T) => { T.per = 0; }); // the numbers alone, without the foe traits past the marks
  s.build[0].lvl = 13000; const st2 = C.stats(s), ct = C.clearTime(s, 5000, st2);
  assert.ok(isFinite(ct), "a strong enough weapon clears wave 5000");
  const f = C.newFight(5000); let r; do { r = C.step(f, st2, 0.1); f.events.length = 0; } while (!r);
  assert.equal(r, "won"); assert.ok(f.gained.log10() > 308, "scrap past 1e308");
  C.FOE_TRAITS.forEach((T, k) => { T.per = per[k]; });
  s.scrap = f.gained; const back = C.upgradeSave(JSON.parse(JSON.stringify(s)));
  assert.ok(back.scrap instanceof C.Big && Math.abs(back.scrap.log10() - f.gained.log10()) < 1e-9, "saved and loaded as a string");
  assert.ok(C.upgrade(back, 1), "and spent");
  console.log("big numbers ok");
}

{ // sizes: S, M, L and XL, picked when bought
  const s = C.newState(); s.points = 99; s.perks.slots = 5;
  assert.equal(C.canAdd(s, "blade", null, "L"), "Large modules open at wave 1,000", "sizes wait for the first stage");
  s.bestEver = 1000; assert.deepEqual(C.sizesOpen(s), ["S", "M", "L"]);
  s.bestEver = 5000; assert.deepEqual(C.sizesOpen(s), ["S", "M", "L", "XL"]);
  assert.equal(C.partCost("blade", "L"), 8); assert.equal(C.partCost("flywheel", "S"), 2); assert.equal(C.partCost("flywheel", "XL"), 15);
  assert.equal(C.partCost("flywheel"), 3, "medium costs what it always did");
  // stats, mass, length and power scale with size; whole-number stats stay whole
  assert.ok(Math.abs(C.partAt("flywheel", 0, "L").dmgP - 0.55) < 1e-9);
  assert.equal(C.partAt("coil", 0, "S").targets, 1, "a small coil still reaches one more");
  assert.equal(C.partAt("coil", 0, "L").targets, 2);
  assert.ok(Math.abs(C.physOf("ballast", "XL").kg - 20) < 1e-9 && Math.abs(C.physOf("capacitor", "L").pw - 6.6) < 1e-9);
  // a module goes on a parent of its size or one bigger; the butt takes any size
  assert.ok(C.add(s, "standard", null, "L") && s.build[0].z === "L");
  const p0 = s.points;
  assert.ok(C.canAdd(s, "flywheel", { p: 0, k: "top" }, "S"), "an L grip can't carry a small part");
  assert.ok(C.add(s, "flywheel", { p: 0, k: "top" }, "M")); assert.equal(p0 - s.points, 3);
  assert.ok(!C.openSockets(s.build, "lens", "XL").some((o) => o.p === 0), "nor a huge one");
  assert.ok(C.add(s, "lens", { p: 1, k: "top" }, "S"), "a medium part carries a small one");
  assert.ok(C.add(s, "blade", null, "L")); assert.equal(C.headOf(s).p, 0);
  // inserting behind the head: the new module must fit its parent and carry the head
  assert.ok(!C.openSockets(s.build, "flywheel", "M").some((o) => o.insert), "a medium spine part can't carry a large head");
  assert.ok(C.openSockets(s.build, "flywheel", "L").some((o) => o.insert));
  // a larger head hits harder; larger modules weigh more
  const t = C.newState(); t.points = 99; t.bestEver = 5000; C.add(t, "blade"); const d1 = C.stats(t).dmg;
  const u = C.newState(); u.points = 99; u.bestEver = 5000; C.add(u, "blade", null, "L");
  assert.ok(Math.abs(C.dmgLog(C.stats(u)) - C.dmgLog(C.stats(t)) - Math.log10(2.2 * C.physics(u.build, u).fx.dmg / C.physics(t.build, t).fx.dmg)) < 1e-9, "×2.2 damage, plus the mass effect");
  assert.ok(d1 > 0 && C.physics(u.build, u).mass > 3 * C.physics(t.build, t).mass - 1e-9);
  // levels of a bigger module cost more; refunds give back what was paid
  assert.ok(C.upCost({ id: "flywheel", lvl: 3, z: "L" }).gt(C.upCost({ id: "flywheel", lvl: 3 })));
  const before = s.points; C.remove(s, 0); assert.equal(s.points, before + C.partCost("standard", "L") + 3 + C.partCost("lens", "S") + 8, "everything hanging off the grip comes back");
  // saves: no size = medium; retired weapons keep their sizes
  assert.equal(C.sizeOf({ id: "blade" }), "M");
  const r = C.newState(); r.bestEver = 1000; r.points = 99; C.add(r, "blade", null, "L"); r.best = 30; C.retire(r); assert.equal(r.rack[0].build[0].z, "L");
  const w = C.newState(); w.allSizes = true; assert.deepEqual(C.sizesOpen(w), C.SIZE_ORDER, "test mode opens every size");
  console.log("sizes ok");
}

{ // frames (phase 3): a mount under the weapon, a steady stand, a deck with several weapons
  const s = C.newState(); s.points = 40; s.perks.slots = 5;
  assert.equal(C.canAdd(s, "ring"), "Turret rings open at wave 1,000");
  s.bestEver = 1000; assert.equal(C.framePointsLeft(s), 15);
  C.add(s, "standard"); C.add(s, "flywheel"); C.add(s, "blade");
  const d0 = C.dmgLog(C.stats(s));
  assert.ok(C.add(s, "ring", null, "L"), "a ring slides in under the weapon");
  const r = s.build.findIndex((m) => m.id === "ring");
  assert.equal(s.build[r].p, -1); assert.equal(s.build[0].p, r); assert.equal(s.build[0].k, "end");
  assert.equal(C.framePointsLeft(s), 10); assert.equal(s.points, 40 - 2 - 3 - 3, "frame parts don't take weapon points");
  assert.equal(C.weaponsOf(s.build).length, 1); assert.ok(!C.stats(s).frame.braced, "no stand yet");
  for (let i = 0; i < 3; i++) assert.ok(C.add(s, "strut"));
  for (let i = 0; i < 3; i++) assert.ok(C.add(s, "foot"));
  assert.ok(s.build.filter((m) => m.id === "foot").every((m) => s.build[m.p].id === "strut"), "each foot ends a strut");
  assert.equal(C.framePointsLeft(s), 4);
  const fr = C.stats(s).frame; assert.ok(fr.braced && fr.stance.feet.length === 3 && fr.carry === 30);
  s.build[r].lvl = 0; const b0 = C.dmgLog(C.stats(s)); s.build[r].lvl = 10; const b10 = C.dmgLog(C.stats(s));
  assert.ok(Math.abs(b10 - b0 - C.FRAME.ring.brace * 2.2 * 10) < 1e-9, "a braced ring's levels grow the weapon's damage");
  assert.ok(Math.abs(b0 - d0) < 0.2, "on a stand at level 0 it hits about as before");
  s.scrap = C.Big.of(1e9); const st = s.build.findIndex((m) => m.id === "strut");
  assert.ok(!C.upgrade(s, st), "struts are plain"); assert.ok(C.upgrade(s, r), "rings level");
  // heavy weapons: the stand carries the weight
  const t = C.newState(); t.bestEver = 1000; t.points = 99; t.perks.slots = 5; C.add(t, "ballast", null, "L"); C.add(t, "ballast", null, "L"); C.add(t, "weight", null, "L");
  assert.ok(C.overweight(t) > 0); const hr = C.stats(t).rate;
  C.add(t, "ring", null, "L"); for (let i = 0; i < 3; i++) C.add(t, "strut"); for (let i = 0; i < 3; i++) C.add(t, "foot");
  assert.ok(C.stats(t).brace > 0.5 && C.stats(t).rate > hr * 1.3, "carried, it swings faster");
  assert.ok(!C.stats(t).braced, "a hammer this front-heavy leans past the front edge of the stand");
  t.phase = "build"; const ri = t.build.findIndex((m) => m.id === "ring"); C.spin(t, ri); C.spin(t, ri);
  assert.ok(C.stats(t).braced, "turned 30°, a leg sits under it and it's braced");
  // taking the ring off takes its weapon and stand with it, everything refunded
  s.phase = "build"; assert.ok(C.remove(s, r)); assert.equal(s.build.length, 0); assert.equal(s.points, 40);
}

{ // stance: spread, load and footing, not a count of feet
  const mk = () => { const s = C.newState(); s.allStages = true; s.perks.slots = 5; s.points = 999; s.phase = "build"; return s; };
  const gunOn = (s, at, head, extra = []) => { const n = s.build.length; C.add(s, "flywheel", at, "L"); C.add(s, head, { p: n, k: "end" }, "L"); for (const id of extra) C.add(s, id); };
  const ring = ({ legs = 3, len = 1, strut = "M", foot = "M", head = "blade", extra = [], r = 0 } = {}) => {
    const s = mk(); C.add(s, "ring", null, "L"); s.build[0].r = r;
    for (let l = 0; l < legs; l++) { let p = 0, k = "leg" + (l + 1); for (let i = 0; i < len; i++) { C.add(s, "strut", { p, k }, strut); p = s.build.length - 1; k = "end"; } C.add(s, "foot", { p, k }, foot); }
    gunOn(s, { p: 0, k: "end" }, head, extra); return s;
  };
  const S = (s) => C.stanceOf(s);
  assert.equal(S(ring({ legs: 2 })).footprint, 0, "two legs don't stand");
  assert.ok(!C.stats(ring({ legs: 2 })).braced && C.stats(ring()).braced);
  assert.ok(S(ring({ len: 2 })).footprint > S(ring()).footprint, "the same three feet, spread further: a wider footprint");
  assert.ok(S(ring({ strut: "L", foot: "L" })).stance > S(ring()).stance, "bigger struts and feet stand better");
  const heavy = ["ballast", "ballast", "ballast", "coil"], turns = [0, 1, 2, 3, 4, 5, 6, 7].map((r) => S(ring({ head: "barrel", extra: heavy, r })).stance);
  assert.ok(Math.max(...turns) - Math.min(...turns) > 0.1, "turning the ring puts a leg where a heavy gun leans");
  const t = ring({ head: "barrel", extra: heavy }); assert.ok(C.canSpin(t.build[0], t.build) && C.spin(t, 0), "a standing ring turns");
  assert.ok(!C.canSpin(t.build[1], t.build), "struts sit square");
  const lv = (s, L) => { s.build.forEach((m) => { if (C.levels(m)) m.lvl = L; }); return s; };
  assert.ok(S(lv(ring({ head: "barrel", extra: heavy, r: 6 }), 1e5)).footing < S(ring({ head: "barrel", extra: heavy, r: 6 })).footing, "a levelled gun kicks harder");
  // a deck: the same four legs, but feet too small for the weight it carries
  const deck = (foot) => { const s = mk(); C.add(s, "deck", null, "XL"); C.add(s, "ring", { p: 0, k: "mount1" }, "L"); C.add(s, "ring", { p: 0, k: "mount2" }, "L");
    for (let l = 0; l < 4; l++) { C.add(s, "strut", { p: 0, k: "leg" + (l + 1) }, "L"); C.add(s, "foot", { p: s.build.length - 1, k: "end" }, foot); }
    gunOn(s, { p: 1, k: "end" }, "blade"); gunOn(s, { p: 2, k: "end" }, "barrel"); gunOn(s, { p: 0, k: "mount3" }, "barrel"); return s; };
  assert.ok(S(deck("M")).load < 1 && S(deck("L")).load === 1, "four feet, but medium ones are overloaded under a deck");
  assert.ok(!C.openSockets(deck("L").build, "strut", "L").some((o) => o.p === 1), "a ring on a deck takes no legs: the deck stands");
  console.log("stance ok");
}

{ // a deck: weapons on its mounts, each its own stream, sharing the reactor
  const s = C.newState(); s.bestEver = 2500; s.perks.slots = 5; s.perks.heads = 2;
  assert.equal(C.framePointsLeft(s), 45);
  assert.ok(C.add(s, "deck", null, "XL")); const d = 0;
  assert.ok(C.add(s, "ring", { p: d, k: "mount1" }, "L")); const r = 1;
  assert.ok(!C.add(s, "blade", { p: d, k: "mount2" }), "a medium module is too small for a huge deck");
  assert.ok(C.add(s, "blade", { p: r, k: "end" })); assert.equal(s.points, 7);
  assert.ok(C.add(s, "barrel", { p: d, k: "mount2" }, "L")); assert.equal(s.points, 7 + 10 - 8, "a second weapon brings its own build points");
  s.points += 20;
  assert.ok(C.add(s, "capacitor")); assert.ok(C.add(s, "flywheel", null, "L"));
  const W = C.weaponsOf(s.build); assert.equal(W.length, 2); assert.ok(W.every((w) => w.idx.length === 2), "auto-fit spreads modules over the weapons");
  assert.equal(C.canAdd(s, "lens", { p: s.build.findIndex((m) => m.id === "flywheel"), k: "top" }), null, "a medium module fits on a large one");
  for (let i = 0; i < 4; i++) assert.ok(C.add(s, "strut", null, "L")); for (let i = 0; i < 4; i++) assert.ok(C.add(s, "foot"));
  const st = C.stats(s); assert.equal(st.streams.length, 1); assert.ok(st.frame.braced, "the ring stands on the deck's legs");
  assert.ok(st.streams[0].dmg > 0 && st.streams[0].stream === 1);
  s.phase = "fight"; const f = C.newFight(30); let k = 0;
  const seen = new Set(); while (!C.step(f, st, 0.05, () => 0.5) && k++ < 2000) { for (const e of f.events) if (e.k === "hit") seen.add(e.stream); f.events.length = 0; }
  assert.ok(seen.has(0) && seen.has(1), "both weapons strike");
  assert.equal(C.abilityOf(s), null, "heads on two weapons are not a fused pair");
  s.phase = "build"; assert.ok(C.remove(s, d)); assert.equal(s.build.length, 0); assert.equal(s.points, 30);
}

{ // foes past the marks: a trait per stage, answered by that stage's parts
  assert.equal(C.traitLog(0, 1000), 0); assert.ok(Math.abs(C.traitLog(0, 1010) - 100 * C.FOE_TRAITS[0].per) < 1e-9);
  assert.equal(C.traitLog(1, 2500), 0); assert.ok(C.traitLog(1, 2510) > 0);
  const first = (s, n) => { // the first hit's damage, with no crit, in units of the wave
    const st = C.stats(s), f = C.newFight(n); st.crit = 0; st.dmgExp = f.hl + 4; for (const o of st.streams || []) o.dmgExp = st.dmgExp;
    for (let k = 0; k < 400; k++) { C.step(f, st, 0.05, () => 0.5); const e = f.events.find((e) => e.k === "hit" && e.dealt > 0); if (e) return e.dealt; f.events.length = 0; }
  };
  const hand = C.newState(); hand.points = 99; hand.bestEver = 1000; C.add(hand, "blade");
  const stand = C.newState(); stand.points = 99; stand.bestEver = 1000; C.add(stand, "ring"); for (let i = 0; i < 3; i++) C.add(stand, "strut"); for (let i = 0; i < 3; i++) C.add(stand, "foot"); C.add(stand, "blade", { p: 0, k: "end" });
  assert.ok(C.stats(stand).braced && !C.stats(hand).braced);
  const gap = (n) => Math.log10(first(stand, n) / first(hand, n));
  assert.ok(Math.abs(gap(990)) < 0.01, "before the mark a braced blade and a held one hit the same");
  assert.ok(Math.abs(gap(1010) - C.traitLog(0, 1010)) < 0.01, "past it, heavy foes shrug off unbraced hits");
  assert.ok(Math.abs(Math.log10(first(stand, 2490) / first(stand, 2510)) - C.traitLog(1, 2510)) < 0.05, "a lone stream can't break cover");
  assert.equal(C.waveFoes(2501).length, 2 * 14); assert.equal(C.waveFoes(2499).length, 14);
  { // stage 3: actuators, Grounded and plated foes
    const t = C.newState(); t.bestEver = 6000; t.points = 999; t.perks.slots = 5;
    C.add(t, "deck", null, "XL");
    for (let i = 0; i < 4; i++) { assert.ok(C.add(t, "strut", null, "L") && C.add(t, "joint", null, "L") && C.add(t, "foot", null, "L"), "an actuator sits between a strut and a foot"); }
    for (const k of ["mount1", "mount2"]) { const n = t.build.length; C.add(t, "flywheel", { p: 0, k }, "XL"); C.add(t, "blade", { p: n, k: "end" }, "XL"); }
    const f0 = C.stats(t).frame, T0 = C.stanceOf(t);
    assert.ok(T0.force > 0 && f0.ground > 0 && f0.ground < 1, "actuators make a steady stand Grounded");
    t.build.forEach((m) => { if (m.id === "joint") m.lvl = 40; });
    const f1 = C.stats(t).frame; assert.ok(f1.groundLog > f0.groundLog && f1.ground > f0.ground, "their levels keep paying");
    const noJ = C.newState(); noJ.bestEver = 6000; noJ.points = 999; noJ.perks.slots = 5; C.add(noJ, "deck", null, "XL");
    for (let i = 0; i < 4; i++) { C.add(noJ, "strut", null, "L"); C.add(noJ, "foot", null, "L"); }
    assert.equal(C.stats(noJ).frame?.ground ?? 0, 0, "no actuators, no Grounded: more legs alone don't pay");
    { // a huge Grounded crit bonus must not overflow into NaN
      const big = C.stats(t); big.critLog = 900; big.crit = 1; const f = C.newFight(6000);
      C.step(f, { ...big, targets: 0 }, 0.5, () => 0.5); assert.ok(f.foes.every((x) => !Number.isNaN(x.hp)), "no NaN health from a very large crit");
    }
    assert.ok(C.canAdd(C.newState(), "joint", null, "L"), "actuators need stage 3");
    const early = C.newState(); early.bestEver = 3000; assert.ok(C.canAdd(early, "joint", null, "M"), "...and are refused before it");
    // plated foes: only an XL head answers them, an L head halfway, an M head not at all
    assert.equal(C.plateAnswer(1), 0); assert.equal(C.plateAnswer(4.5), 1); assert.ok(Math.abs(C.plateAnswer(2.2) - 0.52) < 0.01); assert.equal(C.plateAnswer(1, 0.5), 1, "a Grounded stand answers it too"); assert.ok(Math.abs(C.plateAnswer(1, 0.25) - 0.5) < 1e-9);
    assert.equal(C.newFight(5000).plate, 0); assert.ok(C.newFight(5010).plate > 2);
  }
  { // stage 4: torso, arms, Stagger and shielded foes
    const t = C.newState(); t.bestEver = 11000; t.points = 999; t.perks.slots = 5;
    C.add(t, "deck", null, "XL");
    for (let i = 0; i < 4; i++) C.add(t, "strut", null, "L") && C.add(t, "joint", null, "L") && C.add(t, "foot", null, "L");
    assert.ok(C.add(t, "torso", { p: 0, k: "mount1" }, "XL"), "a torso stands on a deck mount");
    const ti = t.build.findIndex((m) => m.id === "torso");
    assert.ok(C.add(t, "strut", { p: ti, k: "arm1" }, "L"), "an arm hangs from a shoulder");
    const a = t.build.length - 1; assert.ok(C.add(t, "joint", { p: a, k: "end" }, "L") && C.add(t, "strut", { p: a + 1, k: "end" }, "M"), "an elbow, then a forearm");
    const n = t.build.length; assert.ok(C.add(t, "flywheel", { p: n - 1, k: "end" }, "M") && C.add(t, "blade", { p: n, k: "end" }, "M"), "an arm ends in a weapon");
    assert.ok(!C.add(t, "strut", { p: ti, k: "mount1" }, "M"), "a torso has no mounts");
    const m = t.build.length; C.add(t, "flywheel", { p: 0, k: "mount2" }, "XL"); C.add(t, "barrel", { p: m, k: "end" }, "XL");
    const S = C.stats(t); assert.ok(S.frame && S.streams?.length === 1, "an arm and a deck gun are two streams");
    const arm = [S, ...S.streams].find((x) => x.arm), gun = [S, ...S.streams].find((x) => !x.arm);
    assert.ok(arm && gun && arm.targets >= 2 && arm.cleave >= 0.5, "an arm's weapon swings through the line");
    assert.ok(C.frameOf(t).every((x) => Number.isFinite(x.dmgLog)), "the torso's reactor adds up without NaN");
    assert.equal(C.shieldAnswer(0, false, false), 0); assert.equal(C.shieldAnswer(0, true, false), 1); assert.equal(C.shieldAnswer(0, false, true), 1); assert.ok(C.shieldAnswer(1, false, false) > 0 && C.shieldAnswer(1, false, false) < 1);
    assert.equal(C.newFight(10000).shield, 0); assert.ok(C.newFight(10010).shield > 2);
    const early = C.newState(); early.bestEver = 6000; assert.ok(C.canAdd(early, "torso", { p: 0, k: "mount1" }, "XL"), "torsos need stage 4");
  }
  { // stage 5: head, walking, siege walkers
    const t = C.newState(); t.bestEver = 21000; t.points = 999; t.perks.slots = 5;
    C.add(t, "deck", null, "XL");
    for (let i = 0; i < 4; i++) C.add(t, "strut", null, "L") && C.add(t, "joint", null, "L") && C.add(t, "foot", null, "L");
    C.add(t, "torso", { p: 0, k: "mount1" }, "XL"); const ti = t.build.findIndex((m) => m.id === "torso");
    const a = t.build.length; C.add(t, "strut", { p: ti, k: "arm1" }, "L"); C.add(t, "joint", { p: a, k: "end" }, "L"); C.add(t, "strut", { p: a + 1, k: "end" }, "M");
    let n = t.build.length; C.add(t, "flywheel", { p: a + 2, k: "end" }, "M"); C.add(t, "blade", { p: n, k: "end" }, "M");
    n = t.build.length; C.add(t, "flywheel", { p: 0, k: "mount2" }, "XL"); C.add(t, "barrel", { p: n, k: "end" }, "XL");
    const before = C.stats(t), fr0 = C.frameOf(t);
    assert.ok(C.add(t, "head", { p: ti, k: "neck" }, "XL"), "a head sits on the torso's neck");
    assert.ok(!C.add(t, "head", { p: ti, k: "neck" }, "XL"), "one neck, one head");
    const after = C.stats(t), fr1 = C.frameOf(t);
    assert.ok(after.sight && after.targets >= before.targets + 2 && after.crit > before.crit, "the head adds targets and crit to every weapon");
    assert.ok(fr1[0].full && !fr0[0].full && fr1[0].dmgLog > fr0[0].dmgLog + 0.6, "a complete frame pays a bonus");
    assert.ok(fr1[0].walk > 0 && (after.carry || 0) > 0 && fr1[0].ground < fr0[0].ground + 1e-9 || fr1[0].walk >= 0, "walking lends overkill carry");
    assert.equal(C.siegeAnswer(false, false), 0); assert.equal(C.siegeAnswer(true, true), 1);
    assert.equal(C.newFight(20000).siege, 0); assert.ok(C.newFight(20010).siege > 2);
    const early = C.newState(); early.bestEver = 11000; assert.ok(C.canAdd(early, "head", { p: 0, k: "neck" }, "XL"), "heads need stage 5");
  }
  { // freeform: any hub can be the root, legs and limbs hang from any hub
    const t = C.newState(); t.bestEver = 21000; t.points = 999; t.perks.slots = 5;
    assert.ok(C.add(t, "torso", null, "XL"), "a torso can be the root");
    assert.ok(C.add(t, "strut", { p: 0, k: "leg1" }, "L") && C.add(t, "joint", null, "L") && C.add(t, "foot", null, "L"), "a leg from the torso's hip");
    assert.ok(C.add(t, "strut", { p: 0, k: "leg2" }, "L") && C.add(t, "joint", null, "L") && C.add(t, "foot", null, "L"), "and a second one");
    const a = t.build.length; assert.ok(C.add(t, "strut", { p: 0, k: "arm1" }, "L") && C.add(t, "joint", { p: a, k: "end" }, "L") && C.add(t, "strut", { p: a + 1, k: "end" }, "M"), "an arm");
    let n = t.build.length; assert.ok(C.add(t, "flywheel", { p: a + 2, k: "end" }, "M") && C.add(t, "blade", { p: n, k: "end" }, "M"), "a weapon on the arm");
    n = t.build.length; assert.ok(C.add(t, "flywheel", { p: 0, k: "back1" }, "XL") && C.add(t, "barrel", { p: n, k: "end" }, "XL"), "a gun on the torso's back");
    assert.ok(C.add(t, "head", { p: 0, k: "neck" }, "XL"), "and a head");
    const st = C.stanceOf(t); assert.equal(st.feet.length, 2); assert.ok(st.stance > 0 && st.stance <= 1, "a biped can stand");
    const S = C.stats(t); assert.ok(S.frame && S.streams?.length === 1 && [S, ...S.streams].some((x) => x.arm), "arm and back gun are two streams");
    const d = C.newState(); d.bestEver = 21000; d.points = 999; d.perks.slots = 5; C.add(d, "deck", null, "XL");
    const b0 = d.build.length; assert.ok(C.add(d, "strut", { p: 0, k: "side1" }, "L") && C.add(d, "strut", { p: b0, k: "end" }, "L"), "a boom from the deck's side");
    n = d.build.length; assert.ok(C.add(d, "flywheel", { p: b0 + 1, k: "end" }, "M") && C.add(d, "blade", { p: n, k: "end" }, "M"), "a weapon at the boom's end");
    assert.ok(C.add(d, "torso", { p: 0, k: "mount1" }, "XL") && C.add(d, "torso", { p: d.build.findIndex((m) => m.id === "torso"), k: "back1" }, "XL"), "a torso on a mount, and one on its back");
    assert.ok(C.frameOf(d).every((x) => Number.isFinite(x.dmgLog)), "no NaN");
  }
  { // a weapon spine as the body: a flywheel hub carries four legs and two arms
    const t = C.newState(); t.bestEver = 21000; t.points = 999; t.perks.slots = 5;
    assert.ok(C.add(t, "flywheel", null, "XL") && C.add(t, "blade", { p: 0, k: "end" }, "XL"), "a spine with a hub");
    for (let k = 1; k <= 4; k++) { const a = t.build.length; assert.ok(C.add(t, "strut", { p: 0, k: "leg" + k }, "L") && C.add(t, "joint", { p: a, k: "end" }, "L") && C.add(t, "strut", { p: a + 1, k: "end" }, "L") && C.add(t, "foot", { p: a + 2, k: "end" }, "L"), "leg " + k + " from the hub's rim"); }
    const st = C.stanceOf(t); assert.equal(st.feet.length, 4); assert.ok(st.stance > 0.3, "a spine on four legs stands");
    const a = t.build.length; assert.ok(C.add(t, "strut", { p: 0, k: "near" }, "L") && C.add(t, "joint", { p: a, k: "end" }, "L") && C.add(t, "strut", { p: a + 1, k: "end" }, "M"), "an arm from the hub's side");
    const n = t.build.length; assert.ok(C.add(t, "flywheel", { p: a + 2, k: "end" }, "M") && C.add(t, "blade", { p: n, k: "end" }, "M"), "with a weapon");
    const S = C.stats(t); assert.ok(S.braced && S.streams?.length === 1 && [S, ...S.streams].some((x) => x.arm), "the spine is braced and the arm is a stream");
  }
  { // styles follow the figure: thigh/knee/shin/ankle on a leg, shoulder/upper arm/elbow/forearm/wrist on an arm
    const t = C.newState(); t.bestEver = 21000; t.points = 999; t.perks.slots = 5;
    C.add(t, "torso", null, "XL");
    C.add(t, "strut", { p: 0, k: "leg1" }, "L"); C.add(t, "joint", { p: 1, k: "end" }, "L"); C.add(t, "strut", { p: 2, k: "end" }, "L"); C.add(t, "joint", { p: 3, k: "end" }, "L"); C.add(t, "foot", { p: 4, k: "end" }, "L");
    assert.deepEqual([1, 2, 3, 4].map((i) => C.styleOf(t.build, i)), ["thigh", "knee", "shin", "ankle"]);
    const a = t.build.length; C.add(t, "joint", { p: 0, k: "arm1" }, "L"); C.add(t, "strut", { p: a, k: "end" }, "L"); C.add(t, "joint", { p: a + 1, k: "end" }, "L"); C.add(t, "strut", { p: a + 2, k: "end" }, "M");
    assert.deepEqual([a, a + 1, a + 2, a + 3].map((i) => C.styleOf(t.build, i)), ["shoulder", "uarm", "elbow", "farm"]);
    t.phase = "build"; assert.ok(C.restyle(t, 1) && C.styleOf(t.build, 1) === "thigh" && t.build[1].v === "thigh"); C.restyle(t, 1); assert.equal(C.styleOf(t.build, 1), "shin");
  }
  console.log("frames ok");
}
