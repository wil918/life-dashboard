// Balance check for the Forge rules: `node forge/sim_balance.mjs`.
// For waves 10 to 100 it gives every head the same investment (8 modules,
// levels and grade that grow with the wave), lets several bots build with it,
// and reports which heads clear each wave fastest (within 10% of the best).
// The plan's gate: every head is among the fastest on at least 20% of the waves.
import * as C from "./core.js";

const WAVES = []; for (let n = 10; n <= 100; n += 3) WAVES.push(n); // a mix of normal and warden waves
const SLOTS = 8, POINTS = 40;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pickOne = (a) => a[Math.floor(rnd() * a.length)];

// Bots: each ranks modules its own way, then places them on a random legal socket.
const score = {
  damage: (id) => (C.PARTS[id].dmgP || 0) * 3 + (C.PARTS[id].rateP || 0),
  rate: (id) => (C.PARTS[id].rateP || 0) * 3 + (C.PARTS[id].dmgP || 0),
  crit: (id) => (C.PARTS[id].crit || 0) * 10 + (C.PARTS[id].critX || 0),
  reach: (id) => (C.PARTS[id].pierce || 0) * 4 + (C.PARTS[id].targets || 0) + (C.PARTS[id].cleave || 0),
  random: () => rnd(),
};
function buildWith(head, bot) {
  const s = C.newState(); s.perks.slots = SLOTS - 3; s.points = POINTS;
  C.add(s, head);
  const ids = Object.keys(C.PARTS);
  for (let tries = 0; s.build.length < SLOTS && tries < 40; tries++) {
    const ranked = ids.map((id) => [id, score[bot](id) + rnd() * 0.15]).sort((a, b) => b[1] - a[1]);
    const id = (rnd() < 0.7 ? ranked.slice(0, 3) : ranked).map((r) => r[0]).find((x) => !C.canAdd(s, x));
    if (!id) break;
    const socks = C.openSockets(s.build, id);
    C.add(s, id, rnd() < 0.5 ? C.autoSocket(s.build, id) : pickOne(socks));
  }
  return s;
}
function invest(s, n, lvl) {
  for (const m of s.build) m.lvl = lvl;
  s.grade = Math.min(C.GRADE_MAX, Math.floor(n / 5));
  s.phase = "fight";
  return s;
}

export function balance(BUILDS = 40, s0 = 1) {
  seed = s0;
  const heads = Object.keys(C.HEADS);
  const pool = Object.fromEntries(heads.map((h) => [h, []]));
  heads.forEach((h, k) => { seed = s0 * 7919 + k * 104729; for (const bot of Object.keys(score)) for (let i = 0; i < BUILDS / 5; i++) pool[h].push(buildWith(h, bot)); });
  // Investment: the lowest module level at which any head's best build clears the
  // wave ("par"), plus 20%. Every head gets the same level, so the race is fair.
  // Only the most promising builds (by a quick damage-per-second guess) are fought out.
  const proxy = (st) => st.dmg * st.rate * (1 + st.crit * (st.critX - 1)) * (1 + st.pierce) * (1 + st.targets * st.cleave);
  const bestAt = (h, n, lvl) => {
    const cands = pool[h].map((b) => invest(structuredClone(b), n, lvl)).map((s) => [s, proxy(C.stats(s))]).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return Math.min(...cands.map(([s]) => C.clearTime(s, n)));
  };
  const clears = (n, L) => heads.some((h) => isFinite(bestAt(h, n, L)));
  const par = (n) => { let lo = 0, hi = 400; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (clears(n, m)) hi = m; else lo = m; } return hi; };
  const wins = Object.fromEntries(heads.map((h) => [h, 0])), rows = [];
  for (const n of WAVES) {
    const best = {}, lvl = Math.ceil(par(n) * 1.2) + 1;
    for (const h of heads) best[h] = bestAt(h, n, lvl);
    const top = heads.reduce((a, h) => (best[h] < best[a] ? h : a), heads[0]);
    // A head "wins" a wave when it is within 10% of the fastest: random build
    // sampling makes a strict first place too noisy to tune against.
    if (isFinite(best[top])) for (const h of heads) if (best[h] <= best[top] * 1.1) wins[h]++;
    rows.push(`wave ${String(n).padStart(3)} lv ${String(lvl).padStart(3)}  ` + heads.map((h) => `${h} ${isFinite(best[h]) ? best[h].toFixed(1).padStart(5) : "  —  "}`).join("  ") + `  → ${top}`);
  }
  balance.pool = pool; balance.invest = invest;
  const share = Object.fromEntries(heads.map((h) => [h, wins[h] / WAVES.length]));
  return { rows, share, ok: heads.every((h) => share[h] >= 0.2) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Three seeds of random bot builds, averaged, so one lucky build can't decide it.
  const N = Number(process.argv[2] || 200), runs = [1, 2, 3].map((sd) => balance(N, sd)), r = runs[0];
  r.share = Object.fromEntries(Object.keys(r.share).map((h) => [h, runs.reduce((a, x) => a + x.share[h], 0) / runs.length]));
  r.ok = Object.values(r.share).every((x) => x >= 0.2);
  console.log(r.rows.join("\n"));
  console.log("\nfastest share: " + Object.entries(r.share).map(([h, x]) => `${h} ${Math.round(100 * x)}%`).join(", "));
  console.log(r.ok ? "gate: pass (every head fastest on at least 20% of waves)" : "gate: FAIL (a head is fastest on under 20% of waves)");
  process.exitCode = r.ok ? 0 : 1;
}
