// Balance check for the Forge rules: `node forge/sim_balance.mjs`.
// For waves 10 to 100 it gives every head the same investment (8 modules,
// levels and grade that grow with the wave), lets several bots build with it,
// and reports which heads clear each wave fastest (within 10% of the best).
// The gate: every head (variants too) stays viable. On a typical wave (the median)
// its best build is under 70% slower than the fastest of all eight heads, and it is
// within 1.5x of the fastest on at least 30% of waves. Being viable matters more
// than being first: it's single player, so any head should be able to carry a run.
import * as C from "./core.js";

const WAVES = []; for (let n = 10; n <= 100; n += 3) WAVES.push(n); // a mix of normal and warden waves
const SLOTS = 8, POINTS = 40, GAP = 1.7, FAIR = 0.3;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pickOne = (a) => a[Math.floor(rnd() * a.length)];

// Bots: each ranks modules its own way, then places them on a random legal socket.
const score = {
  damage: (id) => (C.PARTS[id].dmgP || 0) * 3 + (C.PARTS[id].rateP || 0),
  rate: (id) => (C.PARTS[id].rateP || 0) * 3 + (C.PARTS[id].dmgP || 0),
  crit: (id) => (C.PARTS[id].crit || 0) * 10 + (C.PARTS[id].critX || 0),
  reach: (id) => (C.PARTS[id].pierce || 0) * 4 + (C.PARTS[id].targets || 0) + (C.PARTS[id].cleave || 0),
  random: () => rnd(),
  links: () => rnd(), // picks modules at random but places each where it sets off the most links
};
function buildWith(head, bot) {
  const s = C.newState(); s.perks.slots = SLOTS - 3; s.perks.heads = 2; s.points = POINTS;
  C.add(s, head);
  const ids = Object.keys(C.PARTS);
  for (let tries = 0; s.build.length < SLOTS && tries < 40; tries++) {
    const ranked = ids.map((id) => [id, score[bot](id) + rnd() * 0.15]).sort((a, b) => b[1] - a[1]);
    const id = (rnd() < 0.7 ? ranked.slice(0, 3) : ranked).map((r) => r[0]).find((x) => !C.canAdd(s, x));
    if (!id) break;
    const socks = C.openSockets(s.build, id);
    if (bot === "links") {
      const value = (o) => { const t = structuredClone(s); C.add(t, id, o); return C.synergies(t.build).length + rnd() * 0.5; };
      const ok = socks.filter((o) => !C.canAdd(s, id, o));
      if (ok.length) { C.add(s, id, ok.map((o) => [o, value(o)]).sort((a, b) => b[1] - a[1])[0][0]); continue; }
    }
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
  const proxy = (st) => C.dmgLog(st) + Math.log10(st.rate * (1 + st.crit * (st.critX - 1)) * (1 + st.pierce) * (1 + st.targets * st.cleave)); // log10: damage is a mantissa (dmg) and a power of ten (dmgExp)
  const bestAt = (h, n, lvl) => {
    const cands = pool[h].map((b) => invest(structuredClone(b), n, lvl)).map((s) => [s, proxy(C.stats(s))]).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return Math.min(...cands.map(([s]) => C.clearTime(s, n)));
  };
  const clears = (n, L) => heads.some((h) => isFinite(bestAt(h, n, L)));
  const par = (n) => { let lo = 0, hi = 400; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (clears(n, m)) hi = m; else lo = m; } return hi; };
  const ratios = Object.fromEntries(heads.map((h) => [h, []])), wins = Object.fromEntries(heads.map((h) => [h, 0])), viable = Object.fromEntries(heads.map((h) => [h, 0])), rows = [];
  for (const n of WAVES) {
    const best = {}, lvl = Math.ceil(par(n) * 1.2) + 1;
    for (const h of heads) best[h] = bestAt(h, n, lvl);
    const top = heads.reduce((a, h) => (best[h] < best[a] ? h : a), heads[0]);
    // A head "wins" a wave when it is within 10% of the fastest: random build
    // sampling makes a strict first place too noisy to tune against.
    if (isFinite(best[top])) for (const h of heads) { ratios[h].push(best[h] / best[top]); if (best[h] <= best[top] * 1.1) wins[h]++; if (best[h] <= best[top] * 1.5) viable[h]++; }
    rows.push(`wave ${String(n).padStart(3)} lv ${String(lvl).padStart(3)}  ` + heads.map((h) => `${h} ${isFinite(best[h]) ? best[h].toFixed(1).padStart(5) : "  —  "}`).join("  ") + `  → ${top}`);
  }
  balance.pool = pool; balance.invest = invest; balance.par = par;
  const share = Object.fromEntries(heads.map((h) => [h, wins[h] / WAVES.length]));
  const fair = Object.fromEntries(heads.map((h) => [h, viable[h] / WAVES.length]));
  // gap: on a typical wave (the median), how much slower a head's best build is than the fastest
  const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : Infinity; };
  const gap = Object.fromEntries(heads.map((h) => [h, med(ratios[h])]));
  return { rows, share, fair, gap, ok: heads.every((h) => gap[h] <= GAP && fair[h] >= FAIR) };
}

// Synergy audit: at a few waves, the ten fastest builds of any head. The gate:
// no bonus link turns up in all ten, so no single rule is a must-have.
export function audit(waves = [25, 55, 85]) {
  const all = Object.values(balance.pool).flat(), out = [];
  const proxy = (st) => C.dmgLog(st) + Math.log10(st.rate * (1 + st.crit * (st.critX - 1)) * (1 + st.pierce) * (1 + st.targets * st.cleave)); // log10: damage is a mantissa (dmg) and a power of ten (dmgExp)
  for (const n of waves) {
    const lvl = Math.ceil(balance.par(n) * 1.2) + 1;
    const top = all.map((b) => invest(structuredClone(b), n, lvl)).map((s) => [s, proxy(C.stats(s))]).sort((a, b) => b[1] - a[1]).slice(0, 40)
      .map(([s]) => [s, C.clearTime(s, n)]).sort((a, b) => a[1] - b[1]).slice(0, 10);
    const count = {};
    for (const [s] of top) for (const id of new Set(C.synergies(s.build).map((x) => x.rule.id))) count[id] = (count[id] || 0) + 1;
    out.push({ n, count, heads: top.map(([s]) => C.headOf(s).id) });
  }
  return { waves: out, ok: out.every((w) => Object.entries(w.count).every(([id, c]) => c < 10 || C.RULES.find((r) => r.id === id).cost)) }; // a cost everyone pays isn't a must-have
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Three seeds of random bot builds, averaged, so one lucky build can't decide it.
  const N = Number(process.argv[2] || 200), runs = [1, 2, 3].map((sd) => balance(N, sd)), r = runs[0];
  r.share = Object.fromEntries(Object.keys(r.share).map((h) => [h, runs.reduce((a, x) => a + x.share[h], 0) / runs.length]));
  r.gap = Object.fromEntries(Object.keys(r.gap).map((h) => [h, runs.reduce((a, x) => a + x.gap[h], 0) / runs.length]));
  r.fair = Object.fromEntries(Object.keys(r.fair).map((h) => [h, runs.reduce((a, x) => a + x.fair[h], 0) / runs.length]));
  r.ok = Object.keys(r.gap).every((h) => r.gap[h] <= GAP && r.fair[h] >= FAIR);
  console.log(r.rows.join("\n"));
  console.log("\nfastest share: " + Object.entries(r.share).map(([h, x]) => `${h} ${Math.round(100 * x)}%`).join(", "));
  console.log("typical gap to the fastest: " + Object.entries(r.gap).map(([h, x]) => `${h} +${Math.round(100 * (x - 1))}%`).join(", "));
  console.log("within 1.5x of the fastest: " + Object.entries(r.fair).map(([h, x]) => `${h} ${Math.round(100 * x)}%`).join(", "));
  console.log(r.ok ? "gate: pass (every head viable)" : "gate: FAIL (a head falls behind)");
  const a = audit();
  console.log("\nlinks in the ten fastest builds:");
  for (const w of a.waves) console.log(`wave ${w.n}: ` + (Object.entries(w.count).sort((x, y) => y[1] - x[1]).map(([k, c]) => `${k} ${c}`).join(", ") || "none") + `  (heads: ${[...new Set(w.heads)].join(", ")})`);
  console.log(a.ok ? "link gate: pass (no link in all ten)" : "link gate: FAIL (a link is in every one of the ten fastest)");
  process.exitCode = r.ok && a.ok ? 0 : 1;
}
