// Closing the workshop: a greedy player, four one-hour runs per workshop, then close and buy Patents.
// Each close should pass the old record; a few should make wave ~250 easy. node forge/sim_close.mjs
import * as C from "./core.js";
const tree = (s) => { for (const [k, n] of Object.entries(C.TREE)) s.perks[k] = n.max === 99 ? 30 : n.max; };
function run(w, mins) { // w: workshop state carried over
  const s = C.newState(); Object.assign(s, JSON.parse(JSON.stringify(w))); tree(s); C.newRun(s);
  s.points = 999; for (const id of ["blade", "standard", "flywheel", "capacitor", "coil", "lens", "ratchet", "ballast"]) C.add(s, id);
  s.phase = "fight"; let n = s.wave, t = 0;
  const fight = (n) => { const st = C.stats(s), f = C.newFight(n); let el = 0, r; do { r = C.step(f, st, 0.1, Math.random); el += 0.1; f.events.length = 0; } while (!r); return [r, el + 1.5, f.gained]; };
  const spend = () => { for (let k = 0; k < 400; k++) { const i = s.build.findIndex((_, i) => !C.canMilestone(s, i)); if (i >= 0) { C.buyMilestone(s, i); continue; }
    const j = s.build.map((m, i) => [C.upCost(m), i]).sort((a, b) => a[0] - b[0])[0][1]; if (!C.upgrade(s, j)) break; } };
  const tStart = s.wave;
  while (t < mins * 60) { const [r, el, g] = fight(n); t += el; s.scrap = C.scrapOf(s).add(g); if (r === "won") { n++; s.wave = n; C.noteWave(s); } else { const [, e2, g2] = fight(Math.max(1, n - 1)); t += e2 * 6; s.scrap = C.scrapOf(s).add(C.Big.of(g2).mul(6)); } spend(); }
  return { best: s.best, start: tStart, s };
}
let w = { patents: {}, patentBank: 0, patentsEver: 0, bestEver: 0, wsBest: 0 };
for (let close = 0; close < 6; close++) {
  let best = 0, rs = [];
  for (let r = 0; r < 4; r++) { const x = run(w, 60); best = Math.max(best, x.best); w.bestEver = Math.max(w.bestEver, x.best); rs.push(x.start + "→" + x.best); }
  const gain = best < 25 ? 0 : Math.floor(Math.pow(best / 25, 1.3) * (close ? 1 + C.CHARTER.first + C.CHARTER.each * (close - 1) : 1)); // with the Charter
  w.patentBank += gain; w.patentsEver += gain;
  for (const id of ["start", "joint", "rework", "twin", "twin", "twin", "twin", "twin", "twin", "twin", "twin"]) { const n = w.patents[id] || 0, P = C.PATENTS[id]; if (n < P.max && w.patentBank >= P.cost(n)) { w.patentBank -= P.cost(n); w.patents[id] = n + 1; } }
  console.log(`workshop ${close + 1}: runs ${rs.join(", ")} | best ${best} → +${gain} patents (ever ${w.patentsEver}) patents ${JSON.stringify(w.patents)}`);
}
