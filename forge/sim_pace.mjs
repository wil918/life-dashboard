// Rough pacing: a greedy player from a fresh save. Fights each wave, farms the last
// cleared wave when stuck, spends scrap on the cheapest upgrade (or a milestone when
// ready, or enhance at +1 odds). Reports minutes to wave 25 (first retire) and beyond.
import * as C from "./core.js";
const MS = process.argv[2] !== "nomilestone";
const s = C.newState(); s.points = 10;
C.add(s, "blade"); C.add(s, "standard"); C.add(s, "flywheel");
s.phase = "fight";
let t = 0, n = 1, out = [];
const fight = (n) => { const st = C.stats(s), f = C.newFight(n); let el = 0, r; const rand = Math.random; do { r = C.step(f, st, 0.05, rand); el += 0.05; f.events.length = 0; } while (!r); return [r, el + 2, f.gained]; };
const spend = () => {
  for (let k = 0; k < 200; k++) {
    if (MS) { const i = s.build.findIndex((_, i) => !C.canMilestone(s, i)); if (i >= 0) { C.buyMilestone(s, i); continue; } }
    const i = s.build.map((m, i) => [C.upCost(m), i]).sort((a, b) => a[0] - b[0])[0][1];
    if (!C.upgrade(s, i)) break;
  }
};
while (t < 3600 * 3 && n <= 120) {
  const [r, el, g] = fight(n); t += el; s.scrap = C.scrapOf(s).add(g);
  if (r === "won") { n++; if ([10, 25, 50, 75, 100].includes(n - 1)) out.push(`wave ${n - 1} at ${(t / 60).toFixed(1)} min (lvls ${s.build.map((m) => m.lvl + (m.ms ? "+" + m.ms : "")).join(",")})`); }
  else { const [, el2, g2] = fight(Math.max(1, n - 1)); t += el2 * 4; s.scrap = C.scrapOf(s).add(C.Big.of(g2).mul(4)); }
  spend();
}
console.log(MS ? "with milestones" : "no milestones"); console.log(out.join("\n"));
