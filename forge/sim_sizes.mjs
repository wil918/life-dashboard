// Sizes check (mech plan, phase 2): `node forge/sim_sizes.mjs`.
// In a few late-game settings (different point budgets, slots and mass limits), a search
// looks for the strongest hand weapon four ways: medium modules only, any size, and builds
// led by small (3+ S) or large (3+ L) modules. The search climbs on a damage-per-second
// estimate with every rule in core.js applied (mass, balance, power, links, overweight);
// its best few builds then fight for real, and a build's strength is the highest wave it clears.
// The gate, from the plan: sizes are worth having, and S and L builds are both worth making.
//   1. In some setting the best build with sizes clears more waves than medium only.
//   2. Large modules are in the best build of some setting, and so are small ones.
//   3. An S-led build and an L-led build each come within 3 waves of the best in some setting.
import * as C from "./core.js";

const SETTINGS = [
  { name: "stage 1, 40 points, 8 slots", points: 40, slots: 8, heavy: 0, alloy: 0, ever: 1000 },
  { name: "stage 1, heavy frame + light alloy", points: 40, slots: 8, heavy: 3, alloy: 3, ever: 1000 },
  { name: "stage 1, 25 points (short of points)", points: 25, slots: 8, heavy: 0, alloy: 0, ever: 1000 },
  { name: "stage 1, 5 slots (short of slots)", points: 40, slots: 5, heavy: 0, alloy: 0, ever: 1000 },
  { name: "stage 3, XL open, heavy frame", points: 40, slots: 8, heavy: 3, alloy: 3, ever: 5000 },
];
const LVL = Number(process.env.LVL || 300), GRADE = 30;
let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const HEADS = ["blade", "barrel", "point", "weight", "sabre", "scatter", "cleaver", "rifle"], PARTS = Object.keys(C.PARTS);

function make(set, g) { // genome { head: [id, z], parts: [[id, z], ...] } → a fitted state
  const s = C.newState();
  Object.assign(s.perks, { slots: set.slots - 3, heads: 2, heavy: set.heavy, alloy: set.alloy });
  s.points = set.points; s.bestEver = set.ever;
  if (!C.add(s, g.head[0], null, g.head[1])) return null;
  for (const [id, z] of g.parts) C.add(s, id, null, z); // a part that doesn't fit or can't be paid for is left out
  for (const m of s.build) m.lvl = LVL;
  s.grade = GRADE; s.phase = "fight";
  return s;
}
function power(s) { // log10 of a damage-per-second estimate
  const st = C.stats(s);
  return C.dmgLog(st) + Math.log10(st.rate * (1 + st.crit * (st.critX - 1)) * (1 + st.pierce) * (1 + st.targets * st.cleave));
}
const count = (s, z) => s.build.filter((m) => C.sizeOf(m) === z).length;

function search(set, sizes, want = () => true, starts = 40, steps = 250) {
  const randG = () => ({ head: [pick(HEADS), pick(sizes)], parts: Array.from({ length: set.slots - 1 }, () => [pick(PARTS), pick(sizes)]) });
  const score = (g) => { const s = make(set, g); return s && want(s) ? [power(s), s] : [-Infinity, s]; };
  const tops = [];
  for (let k = 0; k < starts; k++) {
    let g = randG(), [v, s] = score(g);
    for (let i = 0; i < steps; i++) {
      const h = structuredClone(g), r = rnd();
      if (r < 0.1) h.head = [rnd() < 0.5 ? pick(HEADS) : h.head[0], rnd() < 0.5 ? pick(sizes) : h.head[1]];
      else if (r < 0.45) { const p = pick(h.parts); p[1] = pick(sizes); }
      else if (r < 0.8) { const p = pick(h.parts); p[0] = pick(PARTS); }
      else { const a = Math.floor(rnd() * h.parts.length), b = Math.floor(rnd() * h.parts.length); [h.parts[a], h.parts[b]] = [h.parts[b], h.parts[a]]; }
      const [w, t] = score(h);
      if (w >= v) { g = h; v = w; s = t; }
    }
    if (v > -Infinity) tops.push([v, s]);
  }
  // the best few by the estimate fight it out: the highest wave each one clears
  const best = tops.sort((a, b) => b[0] - a[0]).slice(0, 6).map(([, s]) => [reach(s), s]).sort((a, b) => b[0] - a[0])[0];
  return best || [0, null];
}
function reach(s) {
  const st = C.stats(s), ok = (n) => isFinite(C.clearTime(s, n, st));
  let lo = 1, hi = 4000;
  if (!ok(lo)) return 0;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ok(m)) lo = m; else hi = m; }
  return lo;
}
const desc = (s) => s ? s.build.map((m) => `${m.id}${C.sizeOf(m) === "M" ? "" : ":" + C.sizeOf(m)}`).join(" ") : "none";

export function sizes(s0 = 1) {
  seed = s0;
  const rows = [], res = [];
  for (const set of SETTINGS) {
    const open = C.sizesOpen({ bestEver: set.ever });
    const [m] = search(set, ["M"]), [a, sa] = search(set, open);
    const [sl, ss] = search(set, open, (s) => count(s, "S") >= 3), [ll, ls] = search(set, open, (s) => count(s, "L") >= 3);
    const r = { set, m, a, gain: a - m, sLed: a - sl, lLed: a - ll, bestS: count(sa, "S"), bestL: count(sa, "L"), bestXL: count(sa, "XL") };
    res.push(r);
    rows.push(`${set.name}\n  medium only: wave ${m} · with sizes: wave ${a} (+${r.gain}) · S-led ${r.sLed} behind · L-led ${r.lLed} behind\n  best: ${desc(sa)}\n  S-led: ${desc(ss)}\n  L-led: ${desc(ls)}`);
  }
  const ok1 = res.some((r) => r.gain >= 1), ok2 = res.some((r) => r.bestL > 0) && res.some((r) => r.bestS > 0), ok3 = res.some((r) => r.sLed <= 3) && res.some((r) => r.lLed <= 3);
  return { rows, res, ok: ok1 && ok2 && ok3, why: [ok1 ? "" : "sizes add no waves anywhere", ok2 ? "" : "S or L never in a best build", ok3 ? "" : "S-led or L-led builds never within 3 waves"].filter(Boolean) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = sizes(Number(process.argv[2] || 1));
  console.log(r.rows.join("\n\n"));
  console.log(r.ok ? "\ngate: pass (sizes pay, and S and L builds are both worth making)" : `\ngate: FAIL (${r.why.join("; ")})`);
  process.exitCode = r.ok ? 0 : 1;
}
