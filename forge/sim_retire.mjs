// Retiring only, never closing the workshop: a greedy player over a few days, mixing play and
// time away. Each day: two 1.5 h sessions, 6 h away between them, the rest of the day away.
// node forge/sim_retire.mjs [days]
import * as C from "./core.js";
const DAYS = +process.argv[2] || 3, SESSION = 1.5 * 3600, AWAY = [6 * 3600, 15 * 3600];
const PARTS = ["standard", "flywheel", "capacitor", "coil", "lens", "ratchet", "prism", "ballast", "magnet", "flywheel", "capacitor", "lens"];
const s = C.newState();
let t = 0, sinceBest = 0, lastBest = 0, log = [], retires = 0;
const build = () => {
  C.add(s, "blade");
  for (const id of PARTS) if (C.slotsOf(s) > s.build.length) C.add(s, id);
  s.phase = "fight"; s.wave = s.best = C.startWave(s); sinceBest = 0; lastBest = s.best;
};
const perks = () => { for (let k = 0; k < 200; k++) {
  const open = Object.keys(C.TREE).filter((id) => (s.perks[id] || 0) < C.TREE[id].max && C.nodeOpen(s, id)).map((id) => [C.TREE[id].cost(s.perks[id] || 0), id]).sort((a, b) => a[0] - b[0]);
  if (!open.length || !C.buyPerk(s, open[0][1])) break; } };
const spend = () => { for (let k = 0; k < 600; k++) {
  const i = s.build.findIndex((_, i) => !C.canMilestone(s, i)); if (i >= 0) { C.buyMilestone(s, i); continue; }
  if (s.grade < C.GRADE_MAX && C.enhanceCost(s.grade).lt(C.scrapOf(s).mul(0.3))) { C.enhance(s); continue; }
  const j = s.build.map((m, i) => [C.upCost(m), i]).sort((a, b) => a[0] - b[0])[0][1]; if (!C.upgrade(s, j)) break; } };
const fight = (n) => { const st = C.stats(s), f = C.newFight(n, C.fightOpts(s, st)); let el = 0, r; do { r = C.step(f, st, 0.1); el += 0.1; f.events.length = 0; } while (!r); return [r, el + 1.5, f.gained]; };
const retire = () => { const g = C.retire(s); retires++; log.push(`  retire #${retires} at ${(t / 3600).toFixed(1)} h: wave ${lastBest}, +${g} marks`); perks(); build(); };
build();
for (let day = 0; day < DAYS; day++) {
  for (const away of AWAY) {
    const end = t + SESSION;
    while (t < end) {
      const [r, el, g] = fight(s.wave); t += el; s.scrap = C.scrapOf(s).add(g);
      if (r === "won") { C.clearedWaves(s, 1); s.wave++; C.noteWave(s); } else { s.wave = Math.max(1, s.wave - 1); const [, e2, g2] = fight(s.wave); t += e2 * 5; s.scrap = C.scrapOf(s).add(C.Big.of(g2).mul(5)); sinceBest += e2 * 5; }
      sinceBest += el; if (s.best > lastBest) { lastBest = s.best; sinceBest = 0; }
      spend();
      if (end - t > 1200 && s.best >= C.RETIRE_WAVE && sinceBest > 15 * 60 && C.marksFor(s.best) >= Math.max(1, 0.1 * (s.marksEver || 0))) retire();
    }
    s.seen = 0; const o = C.offline(s, away); t += away; spend();
    log.push(`day ${day + 1}, after ${away / 3600} h away: run best ${s.best}, all-time ${s.bestEver}, wave now ${s.wave}, offline cleared ${o?.waves ?? 0} waves`);
  }
}
console.log(log.join("\n"));
console.log(`\nretired ${retires} times, ${s.marksEver} marks ever, all-time best wave ${s.bestEver}, grade +${s.peak}, slots ${C.slotsOf(s)}`);
