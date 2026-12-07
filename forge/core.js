// Forge: game rules with no DOM, so they can be tested and simulated in Node.
//
// A run starts at the workbench: spend build points on modules from the shop
// (one head plus anything else), up to the number of slots you have. Then fight
// waves; scrap from kills upgrades each module, or is risked on enhancing the
// whole weapon to a higher grade (+N). When the weapon stalls
// for good, retire it to the rack for marks, and spend marks on more slots, more
// build points and a permanent edge.

// ---------- the module shop ----------
// Stats a module can add. Percentages are fractions (0.25 = +25%).
//   dmgP rateP: % damage / attack rate · crit: crit chance · critX: crit multiplier
//   pierce: share of armour ignored · targets + cleave: extra foes hit, at that share of damage
//   scrapP: % scrap · taps: extra strikes per tap
// Heads also carry the base damage and rate, and decide what kind of weapon it is.
export const HEADS = {
  blade:  { label: "Blade",  kind: "Sword",  dmg: 5.51, rate: 1.14, crit: .05, critX: 2,   pierce: 0,   targets: 1, cleave: .5,  note: "Balanced. Cuts the next foe in line." },
  barrel: { label: "Barrel", kind: "Gun",    dmg: 2.75, rate: 5.56, crit: .03, critX: 1.8, pierce: 0,   targets: 0, cleave: 0,   note: "Fast, light shots. Weak against armour." },
  point:  { label: "Point",  kind: "Spear",  dmg: 4.83, rate: 1.4, crit: .108, critX: 2.5, pierce: .6,  targets: 0, cleave: 0,   note: "Finds the gaps. Best on shells and wardens." },
  weight: { label: "Weight", kind: "Hammer", dmg: 12.98, rate: .38, crit: .03, critX: 2,   pierce: .3,  targets: 2, cleave: .45, note: "Slow. Each blow shakes the two behind." },
};
export const HEAD_COST = { blade: 3, barrel: 3, point: 4, weight: 5 };

export const PARTS = {
  standard:  { label: "Standard grip", look: "grip",  dmgP: .10, rateP: .05 },
  long:      { label: "Long grip",     look: "grip",  pierce: .30 },
  damped:    { label: "Damped grip",   look: "grip",  critX: .8 },
  servo:     { label: "Servo grip",    look: "grip",  taps: 1 },
  flywheel:  { label: "Flywheel",      look: "core",  dmgP: .25 },
  ballast:   { label: "Ballast",       look: "core",  dmgP: .45, rateP: -.15 },
  capacitor: { label: "Capacitor",     look: "core",  rateP: .20 },
  ratchet:   { label: "Ratchet",       look: "core",  rateP: .40, dmgP: -.15 },
  lens:      { label: "Lens",          look: "core",  crit: .05 },
  prism:     { label: "Prism",         look: "core",  crit: .10, critX: .4 },
  coil:      { label: "Coil",          look: "core",  targets: 1, cleave: .3 },
  magnet:    { label: "Magnet",        look: "core",  scrapP: .30 },
};

// What a stat is worth in build points. A module's price is the sum of its stats.
const WORTH = { dmgP: 10, rateP: 12, crit: 25, critX: 3, pierce: 8, targets: 2, cleave: 4, scrapP: 6, taps: 2 };
export function partCost(id) {
  if (HEADS[id]) return HEAD_COST[id];
  let v = 0;
  for (const [k, x] of Object.entries(PARTS[id])) if (WORTH[k]) v += x * WORTH[k];
  return Math.max(1, Math.ceil(v - 1e-9));
}

// How each stat grows per module level (as a share of its starting value).
const GROW = { dmgP: .4, rateP: .25, crit: .1, critX: .25, pierce: .08, cleave: .1, scrapP: .3, taps: .3 };
export function partAt(id, L) {
  const p = PARTS[id], out = {};
  for (const [k, x] of Object.entries(p)) {
    if (k === "label" || k === "look") continue;
    out[k] = k === "targets" ? x + (L >= 10) + (L >= 25) : x > 0 ? x * (1 + (GROW[k] || 0) * L) : x;
  }
  return out;
}

const STAT_NAMES = { dmgP: "damage", rateP: "rate", crit: "crit chance", critX: "crit ×", pierce: "pierce", targets: "extra targets", cleave: "cleave", scrapP: "scrap", taps: "strikes per tap" };
export function describe(id, L = 0) {
  if (HEADS[id]) return HEADS[id].note;
  return Object.entries(partAt(id, L)).map(([k, x]) => {
    const sign = x < 0 ? "−" : "+";
    if (k === "targets") return `${sign}${Math.abs(x)} ${STAT_NAMES[k]}`;
    if (k === "critX" || k === "taps") return `${sign}${Math.abs(x).toFixed(1)} ${STAT_NAMES[k]}`;
    return `${sign}${Math.round(Math.abs(x) * 100)}% ${STAT_NAMES[k]}`;
  }).join(", ");
}

// Temper traits: the local model picks one when it names a weapon (values clamped server-side too).
export const TRAITS = {
  keen:     { label: "Keen",     stat: "crit chance",   lo: 1, hi: 5 },
  heavy:    { label: "Heavy",    stat: "damage",        lo: 3, hi: 10 },
  quick:    { label: "Quick",    stat: "attack rate",   lo: 3, hi: 10 },
  biting:   { label: "Biting",   stat: "armour pierce", lo: 2, hi: 8 },
  greedy:   { label: "Greedy",   stat: "scrap found",   lo: 5, hi: 15 },
  sweeping: { label: "Sweeping", stat: "cleave damage", lo: 5, hi: 15 },
};

// ---------- prestige shop (paid in marks) ----------
export const PERKS = {
  slots:  { label: "Extra slot",    note: "One more module slot on every new weapon.", max: 5, cost: (n) => [5, 15, 35, 70, 120][n] },
  points: { label: "Build points",  note: "+3 build points to spend at the workbench.", max: 20, cost: (n) => Math.ceil(2 * Math.pow(1.5, n)) },
  edge:   { label: "Whetstone",     note: "+10% damage and scrap, for good.",           max: 99, cost: (n) => 1 + n },
};
export const slotsOf = (s) => 3 + s.perks.slots;
export const startPoints = (s) => 10 + 3 * s.perks.points;

export const RETIRE_WAVE = 25;

export function newRun(s) {
  Object.assign(s, {
    scrap: 0, wave: 1, best: 1, push: true, phase: "build",
    build: [], points: startPoints(s), grade: 0, peak: 0, name: null,
  });
  return s;
}
export function newState() {
  const s = { v: 3, marks: 0, perks: { slots: 0, points: 0, edge: 0 }, rack: [], kills: 0, seen: Date.now() };
  return newRun(s);
}

// ---------- building ----------
export const headOf = (s) => s.build.find((m) => HEADS[m.id]);
// Modules form a tree. Each one hangs off a parent (-1 = the butt of the weapon)
// at a socket: "end" carries on along the parent's line, "top"/"bottom"/"near"/
// "far" sit alongside it, and "field" floats off it, held by a field link.
// A head can only go on the end of the main line (the chain of ends from the butt).
export const SOCKETS = ["end", "top", "bottom", "near", "far", "field"];
export function mainChain(build) {
  const out = []; let p = -1;
  for (;;) { const i = build.findIndex((m) => m.p === p && m.k === "end"); if (i < 0) return out; out.push(i); p = i; }
}
export function openSockets(build, id) {
  const taken = new Set(build.map((m) => m.p + ":" + m.k)), chain = new Set(mainChain(build)), head = id && HEADS[id];
  const out = [];
  if (!taken.has("-1:end")) out.push({ p: -1, k: "end" });
  // A spine module can always go just behind the head: the head moves forward.
  const hi = build.findIndex((m) => HEADS[m.id]);
  if (!head && hi >= 0 && build[hi].k === "end") out.push({ p: build[hi].p, k: "end", insert: true });
  build.forEach((m, i) => {
    if (HEADS[m.id]) return; // nothing attaches to a head
    for (const k of SOCKETS) {
      if (taken.has(i + ":" + k)) continue;
      if (head && !(k === "end" && chain.has(i))) continue;
      out.push({ p: i, k });
    }
  });
  return out;
}
// Where a module goes when you don't pick a socket: along the main line until
// there is a head, then round the main line, nearest the grip first.
export function autoSocket(build, id) {
  const open = openSockets(build, id), chain = mainChain(build), tail = chain.length ? chain.at(-1) : -1;
  const tailEnd = open.find((o) => o.p === tail && o.k === "end");
  if (tailEnd && (HEADS[id] || !build.some((m) => HEADS[m.id]))) return tailEnd;
  if (chain.length < 3) { const ins = open.find((o) => o.insert); if (ins) return ins; } // grow a short spine first
  for (const i of chain) for (const k of ["top", "bottom", "near", "far", "field"]) { const o = open.find((o) => o.p === i && o.k === k); if (o) return o; }
  return open[0] || null;
}
// Saves from before sockets: grips, then cores, then the head, in one line.
export function normalize(build) {
  if (build.every((m) => "k" in m)) return build;
  const order = [...build.keys()].sort((a, b) => rank(build[a].id) - rank(build[b].id));
  let p = -1;
  for (const i of order) { build[i].p = p; build[i].k = "end"; p = i; }
  return build;
}
const rank = (id) => (HEADS[id] ? 2 : PARTS[id]?.look === "grip" ? 0 : 1);
const sameSock = (a, b) => a.p === b.p && a.k === b.k;

export function canAdd(s, id, at) {
  if (s.build.length >= slotsOf(s)) return "No free slot";
  if (partCost(id) > s.points) return "Not enough points";
  if (HEADS[id] && headOf(s)) return "One head per weapon";
  if (!HEADS[id] && !headOf(s) && s.build.length >= slotsOf(s) - 1) return "Leave a slot for a head";
  const open = openSockets(s.build, id);
  if (!open.length) return "No free socket";
  if (at && !open.some((o) => sameSock(o, at))) return "That socket is taken";
  return null;
}
export function add(s, id, at) {
  if (canAdd(s, id, at)) return false;
  const sock = at ? openSockets(s.build, id).find((o) => sameSock(o, at)) : autoSocket(s.build, id);
  s.points -= partCost(id);
  const n = s.build.push({ id, lvl: 0, p: sock.p, k: sock.k }) - 1;
  if (sock.insert) { const h = s.build.find((m) => HEADS[m.id]); h.p = n; } // the head moves to the new end
  return true;
}
// Only at the workbench, before the first fight of a run: a refund in full.
// Taking a module off takes everything hanging from it too.
export function remove(s, index) {
  if (s.phase !== "build" || !s.build[index]) return false;
  const gone = new Set([index]);
  for (let grew = true; grew;) { grew = false; s.build.forEach((m, i) => { if (!gone.has(i) && gone.has(m.p)) { gone.add(i); grew = true; } }); }
  const map = new Map(); let n = 0;
  s.build.forEach((m, i) => { if (gone.has(i)) s.points += partCost(m.id); else map.set(i, n++); });
  s.build = s.build.filter((_, i) => !gone.has(i)).map((m) => ({ ...m, p: m.p < 0 ? m.p : map.get(m.p) }));
  return true;
}
export const ready = (s) => !!headOf(s);

export const upCost = (m) => Math.ceil((HEADS[m.id] ? 10 : 6 + 4 * partCost(m.id)) * Math.pow(HEADS[m.id] ? 1.16 : 1.18, m.lvl));
export function upgrade(s, index) {
  const m = s.build[index];
  if (!m || s.scrap < upCost(m)) return false;
  s.scrap -= upCost(m); m.lvl++;
  return true;
}

// Enhancing: the whole weapon has a grade (+N). Each attempt costs scrap and draws one
// outcome; the odds get worse as the grade climbs, and from +10 the weapon can crack.
export const GRADE_MAX = 30;
export const enhanceCost = (g) => Math.ceil(40 * Math.pow(1.38, g));
export const gradeMult = (g) => Math.pow(1.13, g);
export function odds(g) {
  const fine = Math.max(0.3, 0.9 - 0.035 * g);           // +1
  const great = g < GRADE_MAX - 1 ? Math.max(0.02, 0.08 - 0.003 * g) : 0; // +2
  const slip = g < 3 ? 0 : Math.min(0.3, 0.025 * (g - 2)); // -1
  const crack = g < 10 ? 0 : Math.min(0.08, 0.008 * (g - 9)); // drops to half
  const hold = Math.max(0, 1 - fine - great - slip - crack);
  return { fine, great, hold, slip, crack };
}
export function enhance(s, rand = Math.random) {
  const g = s.grade;
  if (g >= GRADE_MAX || s.scrap < enhanceCost(g)) return null;
  s.scrap -= enhanceCost(g);
  const o = odds(g), r = rand();
  let out;
  if (r < o.fine) out = "fine";
  else if (r < o.fine + o.great) out = "great";
  else if (r < o.fine + o.great + o.hold) out = "hold";
  else if (r < o.fine + o.great + o.hold + o.slip) out = "slip";
  else out = "crack";
  s.grade = { fine: g + 1, great: Math.min(GRADE_MAX, g + 2), hold: g, slip: g - 1, crack: Math.floor(g / 2) }[out];
  s.peak = Math.max(s.peak, s.grade);
  return { out, from: g, to: s.grade };
}

// ---------- stats ----------

// ---------- synergies ----------
// Rules that nudge modules by where they sit and what they touch. Four kinds:
// pairs (two modules joined directly), position on the spine, families joined
// in a chain, and mounting (spine, side, under or field link). No rule moves a
// stat by more than 25%, and past three links on one module the rest count at
// half. Each active rule names the modules it runs through, so the bench
// can list it and the 3D view can light those joints.
export const FAMILY = { lens: "Optics", prism: "Optics", flywheel: "Drive", capacitor: "Drive", ratchet: "Drive", coil: "Field", magnet: "Field", ballast: "Mass" };
const joined = (build, a, b) => build[a].p === b || build[b].p === a;
function neighbours(build, i) { const out = []; build.forEach((m, j) => { if (j !== i && joined(build, i, j)) out.push(j); }); return out; }
// connected groups of one family (joined directly, any socket)
function familyGroups(build, fam) {
  const seen = new Set(), groups = [];
  build.forEach((m, i) => {
    if (seen.has(i) || FAMILY[m.id] !== fam) return;
    const g = [], stack = [i]; seen.add(i);
    while (stack.length) { const k = stack.pop(); g.push(k); for (const n of neighbours(build, k)) if (!seen.has(n) && FAMILY[build[n].id] === fam) { seen.add(n); stack.push(n); } }
    groups.push(g);
  });
  return groups;
}
// Each rule returns its active instances: { members, mods: [[module, stat, ×]], add: { weapon stat: + } }
export const RULES = [
  { id: "lens-prism", kind: "Pair", name: "Focused prism", text: "A lens joined to a prism: the prism's crit chance +25%",
    find: (b) => b.flatMap((m, i) => m.id !== "prism" ? [] : neighbours(b, i).filter((j) => b[j].id === "lens").slice(0, 1).map((j) => ({ members: [j, i], mods: [[i, "crit", 1.25]] }))) },
  { id: "cap-barrel", kind: "Pair", name: "Direct feed", text: "A capacitor joined to a barrel: +15% rate",
    find: (b) => b.flatMap((m, i) => m.id !== "barrel" ? [] : neighbours(b, i).filter((j) => b[j].id === "capacitor").slice(0, 1).map((j) => ({ members: [j, i], add: { rateM: 0.15 } }))) },
  { id: "coil-magnet", cost: true, kind: "Pair", name: "Interference", text: "A coil joined to a magnet: both lose 10%",
    find: (b) => b.flatMap((m, i) => m.id !== "coil" ? [] : neighbours(b, i).filter((j) => b[j].id === "magnet").map((j) => ({ members: [i, j], mods: [[i, "*", 0.9], [j, "*", 0.9]] }))) },
  { id: "fly-ratchet", kind: "Pair", name: "Smoothed ratchet", text: "A flywheel joined to a ratchet: the ratchet's damage cost halves",
    find: (b) => b.flatMap((m, i) => m.id !== "ratchet" ? [] : neighbours(b, i).filter((j) => b[j].id === "flywheel").slice(0, 1).map((j) => ({ members: [j, i], mods: [[i, "dmgP", 0.5]] }))) },
  { id: "ballast-head", kind: "Pair", name: "Backed head", text: "A ballast joined to the head: the ballast's damage +20%",
    find: (b) => b.flatMap((m, i) => m.id !== "ballast" ? [] : neighbours(b, i).filter((j) => HEADS[b[j].id]).map((j) => ({ members: [i, j], mods: [[i, "dmgP", 1.2]] }))) },
  { id: "fly-front", kind: "Position", name: "Forward flywheel", text: "A flywheel in the front third of the spine: its damage +20%",
    find: (b) => { const c = mainChain(b); return c.flatMap((i, k) => b[i].id === "flywheel" && k >= c.length * 2 / 3 - 1e-9 && !HEADS[b[i].id] ? [{ members: [i], mods: [[i, "dmgP", 1.2]] }] : []); } },
  { id: "fly-grip", kind: "Position", name: "Grip flywheel", text: "A flywheel on the end of a grip: +10% rate instead of extra damage",
    find: (b) => b.flatMap((m, i) => m.id === "flywheel" && m.k === "end" && b[m.p] && PARTS[b[m.p].id]?.look === "grip" ? [{ members: [m.p, i], add: { rateP: 0.1 }, mods: [[i, "dmgP", 0.8]] }] : []) },
  { id: "lens-front", kind: "Position", name: "Sighted", text: "A lens on the spine just behind the head: its crit chance +20%",
    find: (b) => { const c = mainChain(b), h = c.findIndex((i) => HEADS[b[i].id]); return h > 0 && b[c[h - 1]].id === "lens" ? [{ members: [c[h - 1], c[h]], mods: [[c[h - 1], "crit", 1.2]] }] : []; } },
  { id: "optics", kind: "Family", name: "Optics chain", text: "Two Optics joined (lens, prism): +0.3 crit multiplier",
    find: (b) => familyGroups(b, "Optics").filter((g) => g.length >= 2).map((g) => ({ members: g, add: { critX: 0.3 } })) },
  { id: "drive", kind: "Family", name: "Drive train", text: "Three Drive joined (flywheel, capacitor, ratchet): +10% rate",
    find: (b) => familyGroups(b, "Drive").filter((g) => g.length >= 3).map((g) => ({ members: g, add: { rateM: 0.1 } })) },
  { id: "field", kind: "Family", name: "Field pair", text: "Two Field modules joined, not a coil with a magnet: +1 target",
    find: (b) => familyGroups(b, "Field").filter((g) => g.length >= 2 && new Set(g.map((i) => b[i].id)).size === 1).map((g) => ({ members: g, add: { targets: 1 } })) },
  { id: "side", cost: true, kind: "Mounting", name: "Side mount", text: "On top or on a side: the module gives 85% (it adds no spine length)",
    find: (b) => b.flatMap((m, i) => ["top", "near", "far"].includes(m.k) && PARTS[m.id] ? [{ members: [m.p, i], mods: [[i, "*", 0.85]] }] : []) },
  { id: "under", kind: "Mounting", name: "Slung under", text: "A ballast underneath: its rate cost halves",
    find: (b) => b.flatMap((m, i) => m.id === "ballast" && m.k === "bottom" ? [{ members: [m.p, i], mods: [[i, "rateP", 0.5]] }] : []) },
  { id: "field-link", cost: true, kind: "Mounting", name: "Field link", text: "On a field link: the module gives 90%, but its charge travels without loss",
    find: (b) => b.flatMap((m, i) => m.k === "field" && PARTS[m.id] ? [{ members: [m.p, i], mods: [[i, "*", 0.9]] }] : []) },
];
// Active rules for a build, with the guard rails applied.
export function synergies(build) {
  const out = [];
  for (const r of RULES) for (const inst of r.find(build)) out.push({ rule: r, ...inst });
  // A module takes three links at full strength; any more still count, at half (strongest first).
  const strength = (x) => Math.max(...(x.mods || []).map(([, , k]) => Math.abs(1 - k)), ...Object.values(x.add || {}).map((v) => Math.abs(v)), 0);
  const count = new Map(), kept = [];
  for (const x of out.sort((a, b) => strength(b) - strength(a))) {
    const touched = (x.mods || []).map(([i]) => i);
    if (touched.some((i) => (count.get(i) || 0) >= 3)) {
      x.half = true;
      if (x.mods) x.mods = x.mods.map(([i, k, f]) => [i, k, 1 + (f - 1) / 2]);
      if (x.add) x.add = Object.fromEntries(Object.entries(x.add).map(([k, v]) => [k, v / 2]));
    }
    touched.forEach((i) => count.set(i, (count.get(i) || 0) + 1));
    kept.push(x);
  }
  return kept;
}

// ---------- physical numbers ----------
// Every module has a mass (kg), a length (cm, only counted on the main line,
// the spine) and a power figure: + makes charge, − draws it. Where things sit
// changes the weapon:
//   mass      heavier hits harder and swings slower
//   balance   the centre of mass along the spine: tip-heavy adds damage,
//             grip-heavy adds rate and a little crit
//   length    a long spine reaches through the line (pierce)
//   power     charge loses 10% per joint on its way to the head. Spare charge
//             adds rate; a shortfall weakens every module's bonus
// Each effect is small (5 to 25%) and the bench shows all of them.
export const PHYS = {
  blade: { kg: 1.2, cm: 60, pw: 0 }, barrel: { kg: 1.6, cm: 55, pw: -1 }, point: { kg: 0.8, cm: 80, pw: 0 }, weight: { kg: 3.0, cm: 45, pw: 0 },
  standard: { kg: 0.4, cm: 18, pw: 0 }, long: { kg: 0.6, cm: 30, pw: 0 }, damped: { kg: 0.7, cm: 20, pw: 0 }, servo: { kg: 0.5, cm: 18, pw: -1 },
  flywheel: { kg: 1.4, cm: 12, pw: 2 }, ballast: { kg: 2.5, cm: 10, pw: 0 }, capacitor: { kg: 0.6, cm: 12, pw: 3 }, ratchet: { kg: 0.7, cm: 8, pw: -1 },
  lens: { kg: 0.3, cm: 10, pw: -0.5 }, prism: { kg: 0.4, cm: 10, pw: -0.5 }, coil: { kg: 0.9, cm: 12, pw: -1.5 }, magnet: { kg: 0.6, cm: 10, pw: 0 },
};
export const massLimit = (s) => 6 + 1.5 * slotsOf(s); // the frame's limit, kg
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
export function physics(build) {
  const chain = mainChain(build), onSpine = new Set(chain);
  // position of each spine module's centre along the spine, from the butt
  const at = new Map(); let x = 0;
  for (const i of chain) { const c = PHYS[build[i].id].cm; at.set(i, x + c / 2); x += c; }
  const length = x;
  const spineOf = (i) => { while (i >= 0 && !onSpine.has(i)) i = build[i].p; return i; };
  let mass = 0, moment = 0;
  build.forEach((m, i) => { const k = PHYS[m.id].kg, j = spineOf(i); mass += k; moment += k * (j >= 0 ? at.get(j) : 0); });
  const balance = mass && length ? clampN(moment / mass / length, 0, 1) : 0.5;
  // power: joints between each module and the head, along the tree
  const head = build.findIndex((m) => HEADS[m.id]);
  const up = (i) => { const out = []; while (i >= 0) { out.push(i); i = build[i].p; } return out; };
  const headPath = head >= 0 ? up(head) : [];
  const hops = (path, n) => path.slice(0, n).filter((k) => build[k].k !== "field").length; // field links carry charge without loss
  const joints = (i) => { const a = up(i), common = a.find((k) => headPath.includes(k)); return common === undefined ? hops(a, a.length) + hops(headPath, headPath.length) : hops(a, a.indexOf(common)) + hops(headPath, headPath.indexOf(common)); };
  let supply = 0, demand = 0;
  build.forEach((m, i) => { const p = PHYS[m.id].pw; if (p > 0) supply += p * Math.pow(0.9, joints(i)); else demand -= p; });
  const net = supply - demand;
  // effects
  const tilt = balance - 0.5;
  const fx = {
    dmg: clampN(1 + 0.05 * (mass - 4), 0.85, 1.3) * (tilt > 0 ? 1 + 0.3 * tilt : 1),
    rate: clampN(1 - 0.03 * (mass - 4), 0.8, 1.12) * (tilt < 0 ? 1 - 0.24 * tilt : 1) * (net > 0 ? 1 + Math.min(0.16, 0.04 * net) : 1),
    crit: tilt < 0 ? -0.06 * tilt : 0,
    pierce: clampN((length - 100) / 1000, 0, 0.15),
    mods: net < 0 ? Math.max(0.7, 1 + 0.06 * net) : 1, // how much of each module's bonus gets through
  };
  return { mass, length, balance, supply, demand, net, fx };
}

const bend = (x, knee, slope) => (x <= knee ? x : knee + (x - knee) * slope); // slower past the knee
const ease = (x, knee, top) => (x <= knee ? x : knee + (top - knee) * (1 - Math.exp(-(x - knee) / (top - knee)))); // towards a ceiling it never reaches
// Over the frame's mass limit the weapon still works, it just swings slower: −5% rate per kg over.
export const overweight = (s) => Math.max(0, s.build.reduce((a, m) => a + PHYS[m.id].kg, 0) - massLimit(s));
export function stats(s) {
  const hm = headOf(s), h = HEADS[hm ? hm.id : "blade"], L = hm ? hm.lvl : 0;
  const t = s.name, tv = (id) => (t && t.trait === id ? t.value / 100 : 0);
  const sum = { dmgP: 0, rateP: 0, crit: 0, critX: 0, pierce: 0, targets: 0, cleave: 0, scrapP: 0, taps: 0 };
  const ph = physics(s.build), fx = ph.fx, syn = synergies(s.build), add = { rateM: 0, dmgM: 0, critX: 0, targets: 0, rateP: 0 };
  const mult = new Map();
  for (const x of syn) {
    for (const [i, k, f] of x.mods || []) { const m = mult.get(i) || {}; m[k] = (m[k] || 1) * f; mult.set(i, m); }
    for (const [k, v] of Object.entries(x.add || {})) add[k] += v;
  }
  s.build.forEach((m, i) => {
    if (!PARTS[m.id]) return;
    const mm = mult.get(i) || {};
    // a rule shrinks a cost (a negative stat) by scaling it down, and grows a bonus by scaling it up
    for (const [k, x] of Object.entries(partAt(m.id, m.lvl))) sum[k] += x * fx.mods * (k === "targets" || k === "taps" ? 1 : mm["*"] || 1) * (mm[k] || 1); // whole-number stats stay whole
  });
  sum.rateP += add.rateP; sum.critX += add.critX; sum.targets += add.targets;
  let dmg = h.dmg * (1 + 0.35 * L) * Math.pow(1.07, L) * Math.max(0.2, 1 + sum.dmgP) * fx.dmg;
  let rate = h.rate * Math.max(0.2, 1 + sum.rateP) * fx.rate * (1 + add.rateM);
  dmg *= gradeMult(s.grade) * (1 + 0.1 * s.perks.edge) * (1 + tv("heavy"));
  rate *= (1 + tv("quick")) / (1 + 0.05 * overweight(s));
  // Soft caps, never walls: past a knee a stat keeps growing, just more slowly,
  // so pushing a build idea always pays off a little more.
  const crit = ease(h.crit + sum.crit + tv("keen") + fx.crit, 0.75, 0.95);
  const critX = h.critX + bend(sum.critX, 3, 0.5);
  const pierce = ease(h.pierce + sum.pierce + tv("biting") + fx.pierce, 0.9, 0.99);
  const targets = Math.floor(bend(h.targets + Math.floor(sum.targets), 3, 0.5));
  const cleave = targets ? ease((h.targets ? h.cleave : 0) + sum.cleave + tv("sweeping"), 0.8, 1) : 0;
  const scrapX = (1 + sum.scrapP) * (1 + 0.1 * s.perks.edge) * (1 + tv("greedy"));
  return { dmg, rate, crit, critX, pierce, targets, cleave, taps: 0.5 + sum.taps, scrapX };
}

// ---------- monsters ----------
export const FOES = {
  crawler: { label: "Crawler", hp: 1,   armour: .1,  scrap: 1,   r: 17 },
  shell:   { label: "Shell",   hp: 1.7, armour: 1.2, scrap: 1.6, r: 21 },
  mite:    { label: "Mite",    hp: .38, armour: 0,   scrap: .45, r: 10 },
  warden:  { label: "Warden",  hp: 14,  armour: 1.4, scrap: 12,  r: 40 },
};
export const hpAt = (n) => 8 * Math.pow(1.19, n - 1);
export const armourAt = (n) => 0.06 * hpAt(n);
export const scrapAt = (n) => 0.6 * Math.pow(1.1, n - 1);
export const isBoss = (n) => n % 5 === 0;
export const timeFor = (n) => (isBoss(n) ? 30 : 24);

// Deterministic per wave, so a wave you fall back to looks the same.
function rng(seed) { let x = seed * 2654435761 >>> 0 || 1; return () => ((x ^= x << 13, x ^= x >>> 17, x ^= x << 5) >>> 0) / 4294967296; }

export function waveFoes(n) {
  if (isBoss(n)) return [{ type: "warden" }, { type: "crawler" }, { type: "crawler" }];
  const r = rng(n), count = Math.min(14, 6 + Math.floor(n / 4)), out = [];
  const shellP = Math.min(.45, .05 + n * .012), swarmP = n > 3 ? .2 : 0;
  while (out.length < count) {
    const q = r();
    if (q < shellP) out.push({ type: "shell" });
    else if (q < shellP + swarmP) out.push({ type: "mite" }, { type: "mite" }, { type: "mite" });
    else out.push({ type: "crawler" });
  }
  return out;
}

export function spawn(n) {
  return waveFoes(n).map((f) => {
    const F = FOES[f.type], hp = hpAt(n) * F.hp;
    return { type: f.type, hp, max: hp, armour: armourAt(n) * F.armour, scrap: scrapAt(n) * F.scrap };
  });
}

// Damage one hit does to a foe, after armour.
export const hitOn = (dmg, foe, pierce) => Math.max(dmg * 0.12, dmg - foe.armour * (1 - pierce));

// ---------- combat ----------
// One wave in progress. The page calls step() every frame; offline progress and the
// "clear time" readout run the same rules faster, with a seeded random source.
export function newFight(n) { return { n, foes: spawn(n), t: timeFor(n), cd: 0.4, gained: 0, events: [] }; }

function strike(f, st, rand, power = 1) {
  const front = f.foes[0];
  if (!front) return;
  const crit = rand() < st.crit, dmg = st.dmg * power * (crit ? st.critX : 1);
  const hit = (foe, d, main) => {
    const dealt = hitOn(d, foe, st.pierce);
    foe.hp -= dealt;
    f.events.push({ k: "hit", foe, dealt, crit: crit && main, main });
  };
  hit(front, dmg, true);
  for (let i = 1; i <= st.targets && i < f.foes.length; i++) hit(f.foes[i], dmg * st.cleave, false);
  for (let i = f.foes.length - 1; i >= 0; i--) if (f.foes[i].hp <= 0) {
    const foe = f.foes[i];
    f.foes.splice(i, 1);
    f.gained += foe.scrap * st.scrapX;
    f.events.push({ k: "kill", foe, scrap: foe.scrap * st.scrapX });
  }
}

// Advance a fight. Returns "won", "lost" or null while it runs.
export function step(f, st, dt, rand = Math.random) {
  if (!f.foes.length) return "won";
  f.t -= dt; f.cd -= dt;
  while (f.cd <= 0 && f.foes.length) { strike(f, st, rand); f.cd += 1 / st.rate; }
  if (!f.foes.length) return "won";
  return f.t <= 0 ? "lost" : null;
}

// A tap on the arena: an extra strike of `taps` power (Servo grips raise it).
export const tap = (f, st, rand = Math.random) => strike(f, st, rand, st.taps);

// Seconds the weapon needs for wave n with no tapping, or Infinity if it stalls.
export function clearTime(s, n, st = stats(s)) {
  const f = newFight(n), rand = rng(n * 7 + 1), dt = 0.05;
  let el = 0;
  for (;;) {
    const r = step(f, st, dt, rand); el += dt; f.events.length = 0;
    if (r === "won") return el;
    if (r === "lost") return Infinity;
  }
}

// Offline progress: farm the current wave for `secs` at 60% efficiency.
export function offline(s, secs) {
  secs = Math.min(secs, 8 * 3600);
  if (secs < 30 || s.phase !== "fight") return null;
  const st = stats(s), n = s.wave, ct = clearTime(s, n, st);
  if (!(ct < timeFor(n))) return { secs, waves: 0, scrap: 0 };
  const waves = Math.floor((secs * 0.6) / (ct + 1.5));
  const total = waves * spawn(n).reduce((a, f) => a + f.scrap, 0) * st.scrapX;
  s.scrap += total;
  s.kills += waves * spawn(n).length;
  return { secs, waves, scrap: Math.floor(total) };
}

export const marksFor = (best) => (best < RETIRE_WAVE ? 0 : Math.floor(Math.pow(best - RETIRE_WAVE + 6, 1.3) / 6) + 1);

export function retire(s) {
  const gain = marksFor(s.best);
  if (!gain) return 0;
  const h = headOf(s);
  s.rack.unshift({ name: s.name?.name || "Unnamed", kind: h ? HEADS[h.id].kind : "", parts: s.build.map((m) => m.id), grade: s.peak, best: s.best, at: Date.now() });
  s.rack = s.rack.slice(0, 24);
  s.marks += gain;
  newRun(s);
  return gain;
}

export function buyPerk(s, id) {
  const P = PERKS[id], n = s.perks[id];
  if (n >= P.max || s.marks < P.cost(n)) return false;
  s.marks -= P.cost(n); s.perks[id]++;
  if (s.phase === "build") { // a perk bought at the workbench counts for this weapon too
    if (id === "points") s.points += 3;
  }
  return true;
}

// Fallback name generator for when the local model is off.
const A = ["Model", "Type", "Series", "Unit", "Form", "Line"];
const B = ["Quiet", "Grey", "Even", "Plain", "Exact", "Still", "Level", "True", "Sober", "Clear"];
const C = { Sword: ["Edge", "Rule", "Line", "Margin"], Gun: ["Signal", "Pulse", "Cadence", "Tick"], Spear: ["Needle", "Index", "Pointer", "Vector"], Hammer: ["Mass", "Ballast", "Weight", "Anvil"] };
const E = ["a quiet tool", "the even hand", "made to be used", "no wasted motion", "measured twice", "plain and exact", "the patient instrument", "built to outlast"];
export function fallbackName(s, rand = Math.random) {
  const h = headOf(s), kind = HEADS[h ? h.id : "blade"].kind, pick = (a) => a[Math.floor(rand() * a.length)];
  const name = rand() < .5 ? `${pick(B)} ${pick(C[kind])}` : `${pick(A)} ${String.fromCharCode(65 + Math.floor(rand() * 26))}${Math.floor(rand() * 90 + 10)}`;
  const ids = Object.keys(TRAITS), trait = pick(ids), T = TRAITS[trait];
  return { name, epithet: pick(E), lore: "", trait, value: T.lo + Math.floor(rand() * (T.hi - T.lo + 1)), source: "local" };
}
