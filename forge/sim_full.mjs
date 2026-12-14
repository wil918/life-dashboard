// A full-strategy player over weeks: retires, closes the workshop, hires Patrons, evolves
// modules, collects overclocks. Each day: two 1.5 h sessions, 6 h and then 15 h away.
// Reports each close and each day, plus the fastest attack rate seen (a load check).
// node forge/sim_full.mjs [days]
// BOT=base (default: medium modules in the hand, as before the mech stages), BOT=sizes (large heads
// and modules once they open), BOT=frame (sizes, plus a braced ring at stage 1 and a deck with four
// weapons at stage 2), BOT=mount (the braced ring only, never a deck). The stage gate compares them.
import * as C from "./core.js";
const DAYS = +process.argv[2] || 21, SESSION = 1.5 * 3600, AWAY = [6 * 3600, 15 * 3600];
const PARTS = ["standard", "flywheel", "capacitor", "lens", "prism", "ratchet", "coil", "ballast", "magnet", "flywheel", "capacitor", "lens", "prism", "coil"];
const s = C.newState();
let t = 0, sinceBest = 0, lastBest = 0, retires = 0, runBests = [], maxRate = 0, log = [], closeLog = [], broke = null;
const H = () => (t / 3600).toFixed(1);
const BOT = process.env.BOT || "base";
// Tuning knobs: TRAIT=0.025,0.025 (foe traits, log10 per wave² past each mark), BRACE, REACT (frame growth per level).
if (process.env.TRAIT) process.env.TRAIT.split(",").forEach((v, k) => { if (C.FOE_TRAITS[k]) C.FOE_TRAITS[k].per = +v; });
if (process.env.BRACE) C.FRAME.ring.brace = +process.env.BRACE;
if (process.env.REACT) C.FRAME.deck.reactor = +process.env.REACT;
// The biggest size the points allow, keeping an even share for the slots still to fill.
const sized = (id, left, at) => { for (const z of ["XL", "L", "M", "S"]) if (C.sizeOpen(s, z) && C.partCost(id, z) <= Math.max(C.partCost(id, "S"), left) && !C.canAdd(s, id, at, z)) return z; return null; };
const fill = (heads) => { // modules round each weapon, a fair share of points each
  for (let k = 0; k < 200; k++) {
    const W = C.weaponsOf(s.build), w = W.sort((a, b) => a.idx.length - b.idx.length)[0];
    if (!w || w.idx.length >= C.slotsOf(s)) break;
    const free = W.reduce((a, x) => a + C.slotsOf(s) - x.idx.length, 0), id = PARTS[(k + w.root) % PARTS.length];
    const z = BOT === "base" ? "M" : sized(id, s.points / free);
    if (!z || !C.add(s, id, null, z)) { if (!C.add(s, id, null, "M") && !C.add(s, id, null, "S")) break; }
  }
};
const gun = (at, Z = "L") => { // a spine module, then the head on its end (an L or XL head needs an L or XL part under it); smaller if the points run short
  for (const z of Z === "XL" ? ["XL", "L", "M"] : [Z, "M"]) {
    const n = s.build.length; if (!C.add(s, "flywheel", at, z)) continue;
    if (C.add(s, "blade", { p: n, k: "end" }, z)) return true;
    for (const z2 of z === "XL" ? ["L", "M"] : ["M"]) if (C.add(s, "blade", { p: n, k: "end" }, z2)) return true;
    C.remove?.(s, n);
  }
  return C.add(s, "blade", at, "M");
};
const build = () => {
  const stage = C.stageNow(s), big = BOT !== "base" && stage >= 1;
  if ((BOT === "frame" || BOT === "legs" || BOT === "arms" || BOT === "head") && stage >= 2) { // a deck on four legs, two braced rings and two weapons straight on the deck
    C.add(s, "deck", null, "XL");
    const arms = (BOT === "arms" || BOT === "head") && stage >= 4; // stage 4: a torso on a mount (no rings), two arms each ending in a weapon
    if (arms) C.add(s, "torso", { p: 0, k: "mount1" }, "XL"); else for (const k of ["mount1", "mount2"]) C.add(s, "ring", { p: 0, k }, "L");
    if ((BOT === "legs" || BOT === "arms" || BOT === "head") && stage >= 3) for (let i = 0; i < 4; i++) { C.add(s, "strut", null, "L"); C.add(s, "joint", null, "L"); C.add(s, "foot"); } // the stage 3 parts: an actuator in every leg
    else { for (let i = 0; i < 4; i++) C.add(s, "strut", null, "L"); for (let i = 0; i < 4; i++) C.add(s, "foot"); }
    const rings = s.build.map((m, i) => i).filter((i) => s.build[i].id === "ring");
    for (const r of rings) gun({ p: r, k: "end" });
    if (arms) for (const k of ["arm1", "arm2"]) {
      const t = s.build.findIndex((m) => m.id === "torso"), a = s.build.length;
      C.add(s, "strut", { p: t, k }, "L"); C.add(s, "joint", { p: a, k: "end" }, "L"); C.add(s, "strut", { p: a + 1, k: "end" }, "M");
      gun({ p: a + 2, k: "end" }, "M");
    }
    if (BOT === "head" && stage >= 5) C.add(s, "head", { p: s.build.findIndex((m) => m.id === "torso"), k: "neck" }, "XL"); // the stage 5 part
    for (const k of arms ? ["mount2", "mount3", "mount4"] : ["mount3", "mount4"]) gun({ p: 0, k });
    fill();
  } else if ((BOT === "frame" || BOT === "mount" || BOT === "legs" || BOT === "arms" || BOT === "head") && stage >= 1) { // a braced ring: three legs
    C.add(s, "ring", null, "L"); for (let i = 0; i < 3; i++) C.add(s, "strut"); for (let i = 0; i < 3; i++) C.add(s, "foot");
    gun({ p: 0, k: "end" }); fill();
  } else if (big) { gun(null); fill(); }
  else { C.add(s, "blade"); for (const id of PARTS) if (C.slotsOf(s) > s.build.length) C.add(s, id); }
  const R = s.build.find((m) => m.p === -1 && m.id === "ring"); // turn a standing ring to where its weapon leans
  if (R) { let best = 0, bs = -1; for (let r = 0; r < 8; r++) { R.r = r; const v = C.stanceOf(s)?.stance || 0; if (v > bs) { bs = v; best = r; } } R.r = best; }
  for (const m of s.build) if (C.levels(m)) m.lvl = Math.max(m.lvl, C.startLevel(s, m.id));
  if (C.pl(s, "hedda")) s.build.forEach((m, i) => { if (m.id === "lens") C.graft(s, i, "prism"); }); // a lens that is also a prism
  s.phase = "fight"; s.wave = s.best = C.startWave(s); sinceBest = 0; lastBest = s.best; C.noteWave(s);
};
const perks = () => { for (let k = 0; k < 300; k++) {
  const open = Object.keys(C.TREE).filter((id) => (s.perks[id] || 0) < C.TREE[id].max && C.nodeOpen(s, id)).map((id) => [C.TREE[id].cost(s.perks[id] || 0) * (id === "edge" ? 1.5 : 1), id]).sort((a, b) => a[0] - b[0]);
  if (!open.length || !C.buyPerk(s, open[0][1])) break; } };
const PATRON_PLAN = ["kestrel", "oskar", "ottilie", "ludo", "bram", "isak", "hedda", "morrow"];
const patents = () => {
  for (const id of ["joint", "start", "rework", "joint", "start", "joint", "start"]) { const n = s.patents[id] || 0, P = C.PATENTS[id]; if (n < P.max && s.patentBank >= P.cost(n)) C.buyPatent(s, id); }
  for (let k = 0; k < 500; k++) { // Twin while it is cheap, then Patrons, cheapest level first
    const tw = C.PATENTS.twin.cost(s.patents.twin || 0);
    if (tw <= Math.max(2, 0.25 * s.patentBank) && s.patentBank >= tw) { C.buyPatent(s, "twin"); continue; }
    const pick = PATRON_PLAN.map((id) => [C.patronCost(id, C.pl(s, id)) * (id === "hedda" || id === "morrow" ? 1.5 : 1), id]).sort((a, b) => a[0] - b[0])[0];
    if (!C.buyPatron(s, pick[1])) break;
  }
  if (C.pactsOpen(s)) C.signPact(s, "hard"); // one Pact: harder foes, more Patents
};
const spend = () => { let tries = 0; for (let k = 0; k < 800; k++) {
  const e = s.build.findIndex((_, i) => !C.canEvolve(s, i)); if (e >= 0) { C.evolve(s, e); continue; }
  const i = s.build.findIndex((_, i) => !C.canMilestone(s, i)); if (i >= 0) { C.buyMilestone(s, i); continue; }
  if (tries < 40 && s.grade < C.GRADE_MAX && C.enhanceCost(s.grade).lt(C.scrapOf(s).mul(0.2))) { tries++; C.enhance(s); continue; }
  const j = s.build.map((m, i) => [C.upCost(m), i]).filter(([, i]) => C.levels(s.build[i])).sort((a, b) => a[0].cmp(b[0]))[0][1];
  const r = C.bulkUp(s, j, Infinity).n; if (!r) break; // big piles of scrap: buy in chunks, spread across modules
  if (!C.upgradeN(s, j, Math.max(1, Math.ceil(r / (2 * s.build.length))))) break; } };
let surge = null, swept = 0; // Kestrel's overkill carried from one wave into the next (SURGE=0 turns it off)
const fight = (n, st) => {
  const f = C.newFight(n, C.fightOpts(s, st)); f.quiet = process.env.LOUD !== "1"; let el = 0, r; // no hit/kill events: the sim never reads them (less garbage)
  if (!isFinite(f.foes[0]?.hp)) { broke ||= `foe health overflows at wave ${n} (${H()} h)`; return ["lost", 30, 0, f]; }
  r = process.env.SURGE === "0" ? null : C.applySurge(f, st, surge); surge = null;
  if (r) { swept++; f.events.length = 0; }
  while (!r) { r = C.step(f, st, 0.1); el += 0.1; f.events.length = 0; }
  if (r === "won") surge = f.surge ?? null;
  return [r, el + (f.swept ? 0.3 : surge != null ? 0.6 : 1.5), f.gained.add(C.rushBonus(s, f)), f];
};
// Per run: when every module reaches Mk V, when most / all fitted types carry an overclock,
// and how the run's best wave climbs (to see where it levels off).
let run = null; const runs = [];
const startRun = () => { run = { t0: t, start: s.wave, mk5: null, oc80: null, oc100: null, marks: [] }; };
const ocAt = new Map(); // overclock stacks held when the all-time best first reaches each wave
const watchOc = () => { for (const w of [100, 250, 500, 1000, 2000, 5000, 10000]) if (!ocAt.has(w) && s.best >= w) { const v = Object.values(s.oc || {}), types = [...new Set(s.build.map((m) => m.id))]; ocAt.set(w, `${v.reduce((a, b) => a + b, 0)} stacks, ${types.filter((id) => C.ocOf(s, id) > 0).length}/${types.length} fitted types, most on one type ${Math.max(0, ...v)} (${H()} h, ${s.closes} closes), mastery ${Object.entries(s.mastery || {}).map(([k, v]) => k + " " + C.masteryLevel(v)).join(", ") || "none"}`); } };
const watchRun = () => { watchOc();
  if (!run) return; const el = t - run.t0;
  if (run.mk5 == null && s.build.every((m) => m.lvl >= 100)) run.mk5 = el;
  const types = [...new Set(s.build.map((m) => m.id))], share = types.filter((id) => C.ocOf(s, id) > 0).length / types.length;
  if (run.oc80 == null && share >= 0.8) run.oc80 = el;
  if (run.oc100 == null && share >= 1) run.oc100 = el;
  if (!run.marks.length || s.best > run.marks[run.marks.length - 1][1]) run.marks.push([el, s.best]);
};
const endRun = (how) => {
  if (!run) return; const el = t - run.t0, best = s.best, at90 = run.marks.find(([, b]) => b - run.start >= 0.9 * (best - run.start));
  // passive reach: the same weapon with only what the run started with (start levels, no grade, Marks or evolutions)
  const pw = (st) => C.dmgLog(st) + Math.log10(st.rate);
  const full = pw(C.stats(s)), keep = s.build.map((m) => [m.lvl, m.ms, m.evo]), g0 = s.grade;
  s.build.forEach((m) => { m.lvl = C.startLevel(s, m.id); m.ms = 0; m.evo = false; }); s.grade = 0;
  const bare = pw(C.stats(s));
  s.build.forEach((m, i) => { [m.lvl, m.ms, m.evo] = keep[i]; }); s.grade = g0;
  const passive = Math.max(run.start, Math.round(best - (full - bare) / Math.log10(1.19)));
  runs.push({ passive, how, day: Math.floor(run.t0 / 86400) + 1, closes: s.closes, start: run.start, best, len: el, mk5: run.mk5, oc80: run.oc80, oc100: run.oc100, at90: at90 ? at90[0] : el });
};
const retire = () => { endRun("retire"); runBests.push(s.best); C.retire(s); retires++; perks(); build(); startRun(); };
const close = () => {
  endRun("close");
  const info = `parts ${s.build.length} (${s.build.map((m) => C.sizeOf(m)).join("")}) lvls ${s.build.filter(C.levels).map((m) => m.lvl).slice(0, 4).join("/")} scrapLog ${C.scrapOf(s).log10().toFixed(0)} dmgLog ${C.dmgLog(C.stats(s)).toFixed(0)} rate ${C.stats(s).rate.toFixed(0)} hpLog ${(C.hpLog(s.best) + Math.log10(C.fightOpts(s, C.stats(s)).hp || 1)).toFixed(0)} sen ${C.seniorityLog(s).scrap.toFixed(0)}`;
  const g = C.closeWorkshop(s);
  closeLog.push(`  close #${s.closes} at ${H()} h (day ${Math.floor(t / 86400) + 1}): workshop best ${Math.max(...runBests, 0)}, +${g} Patents (ever ${s.patentsEver}), ${retires} runs | ${info}`);
  runBests = []; patents(); perks(); build(); startRun();
};
// When each capped upgrade first reaches its top (the tree, the Patent upgrades, the grade).
const maxed = new Map(), when = () => `${H()} h, day ${Math.floor(t / 86400) + 1}`;
const capped = () => {
  for (const [id, N] of Object.entries(C.TREE)) if (N.max < 99 && (s.perks[id] || 0) >= N.max && !maxed.has("tree " + N.label)) maxed.set("tree " + N.label, when());
  for (const [id, P] of Object.entries(C.PATENTS)) if (P.max < 99 && (s.patents[id] || 0) >= P.max && !maxed.has("patent " + P.label)) maxed.set("patent " + P.label, when());
  if (s.peak >= C.GRADE_MAX && !maxed.has("grade +30")) maxed.set("grade +30", when());
  if (!maxed.has("whole tree") && Object.entries(C.TREE).every(([id, N]) => N.max >= 99 || (s.perks[id] || 0) >= N.max)) maxed.set("whole tree", when());
};
build(); startRun();
for (let day = 0; day < DAYS && !broke; day++) {
  for (const away of AWAY) {
    const end = t + SESSION;
    while (t < end && !broke) {
      const st = C.stats(s); maxRate = Math.max(maxRate, st.rate);

      const [r, el, g, f] = fight(s.wave, st); t += el; s.scrap = C.scrapOf(s).add(g);
      if (r === "won") { C.clearedWaves(s, 1, f.n >= s.best ? 1 : 0); C.ocDrop(s, f.n); s.wave++; C.noteWave(s); }
      else { s.wave = Math.max(1, s.wave - 1); const [, e2, g2] = fight(s.wave, st); t += e2 * 5; s.scrap = C.scrapOf(s).add(C.Big.of(g2).mul(5)); C.clearedWaves(s, 5); sinceBest += e2 * 5; }
      sinceBest += el; if (s.best > lastBest) { lastBest = s.best; sinceBest = 0; }
      spend(); capped(); watchRun();
      if (end - t > 1200 && sinceBest > 15 * 60 && s.best >= C.RETIRE_WAVE) {
        // close when this run did not beat the workshop's earlier runs by 5%, else retire
        const prev = Math.max(0, ...runBests);
        if (runBests.length >= 2 && s.best < prev * 1.05 && C.pendingPatents(s) > 0) { runBests.push(s.best); close(); }
        else retire();
      }
    }
    if (broke) break;
    s.seen = 0; C.offline(s, away); t += away; spend();
  }
  log.push(`day ${day + 1}: all-time best ${s.bestEver}, closes ${s.closes}, Patents ever ${s.patentsEver || 0}, grade +${s.peak}, fastest rate ${Math.round(maxRate)}/s, mastery ${Object.entries(s.mastery).map(([k, v]) => k + " " + C.masteryLevel(v)).join(", ") || "none"}`);
}
console.log(closeLog.join("\n")); console.log(log.join("\n"));
if (broke) console.log("stopped: " + broke);
console.log(`waves swept by carried overkill: ${swept}`);
const hm = (x) => (x == null ? "never" : x < 3600 ? `${Math.round(x / 60)} min` : `${(x / 3600).toFixed(1)} h`);
console.log("\nruns (time is time since the run started, active and away):");
for (const r of runs) console.log(`  day ${r.day}, ${r.closes} closes: wave ${r.start} → ${r.best} over ${hm(r.len)} | 90% of its climb by ${hm(r.at90)} | all Mk V ${hm(r.mk5)} | 80% of types overclocked ${hm(r.oc80)}, all ${hm(r.oc100)} | without buying ~${r.passive} | ended by ${r.how}`);
console.log("\noverclocks when first reaching:"); for (const [w, v] of ocAt) console.log(`  wave ${w}: ${v}`);
console.log("\nfirst maxed:"); for (const [k, v] of maxed) console.log(`  ${k}: ${v}`);
