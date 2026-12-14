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
import { Big } from "./big.js";
export { Big };
const B0 = () => new Big(0, 0);
// scrap is a Big; anything that set it as a plain number (old saves, tests, sims) is converted on first use
export const scrapOf = (s) => (s.scrap instanceof Big ? s.scrap : (s.scrap = Big.of(s.scrap)));
export const HEADS = {
  blade:  { label: "Blade",  kind: "Sword",  dmg: 6, rate: 1.14, crit: .05, critX: 2,   pierce: 0,   targets: 1, cleave: .5,  note: "Balanced. Cuts the next foe in line." },
  barrel: { label: "Barrel", kind: "Gun",    dmg: 2.49, rate: 5.56, crit: .03, critX: 1.8, pierce: 0,   targets: 0, cleave: 0,   note: "Fast, light shots. Weak against armour." },
  point:  { label: "Point",  kind: "Spear",  dmg: 4.32, rate: 1.4, crit: .108, critX: 2.5, pierce: .6,  targets: 0, cleave: 0,   note: "Finds the gaps. Best on shells and wardens." },
  weight: { label: "Weight", kind: "Hammer", dmg: 13.51, rate: .38, crit: .03, critX: 2,   pierce: .3,  targets: 2, cleave: .45, note: "Slow. Each blow shakes the two behind." },
  // variants, unlocked in the prestige tree (Workshop: New heads). `base` is the head they move like.
  sabre:   { label: "Sabre",   kind: "Sword", base: "blade",  unlock: 1, dmg: 3.73,  rate: 1.55, crit: .1,  critX: 2.3, pierce: 0,  targets: 1, cleave: .35, note: "Quick, light cuts that find weak spots." },
  scatter: { label: "Scatter", kind: "Gun",   base: "barrel", unlock: 1, dmg: 2.11,  rate: 3.4,  crit: .03, critX: 1.8, pierce: 0,  targets: 2, cleave: .7,  note: "Each shot spreads over the front three." },
  cleaver: { label: "Cleaver", kind: "Sword", base: "blade",  unlock: 2, dmg: 7.43,  rate: .7,  crit: .04, critX: 2,   pierce: .1, targets: 2, cleave: .7,  note: "Heavy chops that carry into the line." },
  rifle:   { label: "Rifle",   kind: "Gun",   base: "barrel", unlock: 2, dmg: 6.25,   rate: 1.25, crit: .12, critX: 2.6, pierce: .5, targets: 0, cleave: 0,   note: "Slow, exact shots that punch through plate." },
};
export const HEAD_COST = { blade: 3, barrel: 3, point: 4, weight: 5, sabre: 3, scatter: 3, cleaver: 4, rifle: 4 };
export const baseOf = (id) => HEADS[id]?.base || id; // how a head moves and which rules see it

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

// ---------- frame parts (mech plan, phase 3) ----------
// The frame a weapon stands on. Frame parts have their own build points (framePointsLeft) and take no
// weapon slots. A ring holds one weapon on its end and has three leg sockets underneath; a deck has
// four mounts on top (for rings, or weapons at L and up) and four leg sockets; struts make legs and
// a foot ends one. Ring and deck have levels; struts and feet are plain, but their sizes and how
// they're spread decide how well the frame stands (stanceOf), which is what braces its weapons.
//   carry   kg a steady stand takes off its weapon's mass limit (less on a shaky one)
//   brace   a mounted weapon on a steady stand: damage ×10^(brace·level), the ring's size scaling
//           it. Recoil goes into the stand, so the ring's levels pay like a second head.
//   reactor a deck's power, shared by every weapon, and damage ×10^(reactor·level) for all of them
export const FRAME = {
  ring:  { label: "Turret ring", stage: 1, cost: 2, levels: true, root: true, hold: ["end"], legs: ["leg1", "leg2", "leg3"], carry: 10, brace: 0.003,
    note: "Holds one weapon on its end and turns to aim its legs. Struts and feet underneath make a stand that carries the weapon's weight and takes its recoil." },
  strut: { label: "Strut", stage: 1, cost: 1, chain: ["end"],
    note: "A leg's bone. Each one spreads the leg further out; its size sets how much weight the leg can carry." },
  foot:  { label: "Foot", stage: 1, cost: 1,
    note: "Ends a leg. Its size sets how hard it grips against recoil and how much weight it takes." },
  joint: { label: "Actuator", stage: 3, cost: 2, levels: true, chain: ["end"], legs: ["end"], force: 0.006,
    note: "A leg's joint: hip, knee or ankle. Its levels make the leg stronger, so a steady stand turns into Grounded: crit and crit damage for every weapon. It also lets the leg carry more." },
  head:  { label: "Head", stage: 5, cost: 5, levels: true, sight: 0.002, note: "Sits on the torso's neck. Every weapon on the frame gets more targets and crits more, and its levels add damage. With a deck, actuators, a torso, an arm and a head all fitted, the whole frame is worth far more." },
  torso: { label: "Torso shell", stage: 4, cost: 4, levels: true, root: true, hold: ["back1", "back2"], legs: ["leg1", "leg2"], limbs: ["arm1", "arm2"], neck: ["neck"], carry: 6, pw: 4, reactor: 0.0015,
    note: "Stands on a hub's mount, or on its own two legs. Its reactor feeds every weapon, and two shoulders carry arms: struts and actuators ending in a weapon. An arm's weapon swings through the line and staggers foes for the guns." },
  deck:  { label: "Deck", stage: 2, cost: 3, levels: true, root: true, hold: ["mount1", "mount2", "mount3", "mount4", "waist"], legs: ["leg1", "leg2", "leg3", "leg4", "hip1", "hip2"], limbs: ["side1", "side2"], carry: 6, pw: 4, reactor: 0.0015,
    note: "A platform with four mounts on top, four legs underneath and two sides that carry booms or arms. Its reactor powers every weapon on it." },
};
// A weapon module can be a hub too: a flywheel carries legs on its rim and arms on its sides, so a weapon spine can be the body (the strider, the gunship).
export const MODULE_HUBS = { flywheel: { legs: ["leg1", "leg2", "leg3", "leg4"], limbs: ["near", "far", "top"] }, coil: { legs: [], limbs: ["near", "far"] } }; // a coil is the strider's neck: arms hang off its sides
export const hubOf = (id) => FRAME[id] || MODULE_HUBS[id];
export const FULL_LOG = 0.7, WALK_COST = 0.35, WALK_CARRY = 0.6; // a complete frame is worth ×5; walking takes 35% off Grounded and lends up to 60% overkill carry
export const ARM = { targets: 2, cleave: 0.5, stagger: 0.5, shieldCleave: 0.35 }; // arms: melee reach, Stagger (+50% from the other streams for 1 s), and what cleave alone does to shields
export const FRAME_POINTS = [0, 15, 45, 75, 105, 135]; // by stage
export const isFrame = (id) => !!FRAME[id];
export const hasFrame = (build) => build.some((m) => FRAME[m.id]);
export const framePointsLeft = (s) => FRAME_POINTS[stageNow(s)] - s.build.reduce((a, m) => a + (FRAME[m.id] ? partCost(m.id, sizeOf(m)) : 0), 0);

// ---------- sizes (mech plan, phase 2) ----------
// Every module comes in four sizes, picked when it is bought. Size scales how big it is
// on screen (and its length and sockets), its stats, its mass and its price in build points.
// Power made or drawn scales with the stats. Multipliers are first guesses for the sims.
export const SIZES = {
  S:  { label: "Small",  scale: 0.7, stat: 0.6, kg: 0.4, cost: 0.6 },
  M:  { label: "Medium", scale: 1,   stat: 1,   kg: 1,   cost: 1 },
  L:  { label: "Large",  scale: 1.6, stat: 2.2, kg: 3,   cost: 2.5 },
  XL: { label: "Huge",   scale: 2.5, stat: 4.5, kg: 8,   cost: 6 },
};
export const SIZE_ORDER = ["S", "M", "L", "XL"];
export const sizeOf = (m) => (m && SIZES[m.z] ? m.z : "M");
const sizeRank = (z) => SIZE_ORDER.indexOf(z);
// A module goes on a parent of its own size or one size bigger: a small part can't carry a huge one.
// The butt of the weapon (the hand, later a mount) takes any size.
export const fitsOn = (z, parentZ) => parentZ == null || (sizeRank(z) <= sizeRank(parentZ) && sizeRank(z) >= sizeRank(parentZ) - 1);
// Sizes open with the mech stages, the first time the all-time best wave passes a mark:
// S and L with stage 1 (the mount), XL with stage 3 (legs). Test mode opens all of them (s.allStages).
// Frame parts come in every size as soon as they open: a deck is huge from the start.
export const STAGE_AT = [1000, 2500, 5000, 10000, 20000];
export const stageOf = (s) => STAGE_AT.filter((w) => (s.bestEver || 0) >= w).length;
export const SIZE_STAGE = { S: 1, M: 0, L: 1, XL: 3 };
export const stageNow = (s) => (s.allStages || s.allSizes ? STAGE_AT.length : stageOf(s)); // test mode opens every stage
export const sizeOpen = (s, z) => !!SIZES[z] && stageNow(s) >= SIZE_STAGE[z];
const waveName = (w) => w.toLocaleString("en-GB");
export const sizesOpen = (s) => SIZE_ORDER.filter((z) => sizeOpen(s, z));

// What a stat is worth in build points. A module's price is the sum of its stats, times its size's price.
const WORTH = { dmgP: 10, rateP: 12, crit: 25, critX: 3, pierce: 8, targets: 2, cleave: 4, scrapP: 6, taps: 2 };
const WORTH_MEMO = new Map(); // a module id's stats never change, so its worth is worked out once
const worthOf = (id) => { if (WORTH_MEMO.has(id)) return WORTH_MEMO.get(id); const v = worthOf0(id); WORTH_MEMO.set(id, v); return v; };
const worthOf0 = (id) => { let v = 0; for (const [k, x] of Object.entries(PARTS[id])) if (WORTH[k]) v += x * WORTH[k]; return v; };
export function partCost(id, z = "M") {
  const v = HEADS[id] ? HEAD_COST[id] : FRAME[id] ? FRAME[id].cost : worthOf(id);
  return Math.max(1, Math.ceil(v * SIZES[z].cost - 1e-9));
}
// A module's physical numbers at its size.
export const physOf = (id, z = "M") => { const P = PHYS[id], Z = SIZES[z]; return { kg: P.kg * Z.kg, cm: P.cm * Z.scale, pw: P.pw * Z.stat }; };

// How each stat grows per module level (as a share of its starting value).
const GROW = { dmgP: .4, rateP: .25, crit: .1, critX: .25, pierce: .08, cleave: .1, scrapP: .3, taps: .3 };
export function partAt(id, L, z = "M") {
  const p = PARTS[id], out = {}, f = SIZES[z].stat;
  for (const [k, x] of Object.entries(p)) {
    if (k === "label" || k === "look") continue;
    const v = k === "targets" ? x + (L >= 10) + (L >= 25) : x > 0 ? x * (1 + (GROW[k] || 0) * L) : x;
    out[k] = k === "targets" ? Math.max(1, Math.round(v * f)) : v * f; // targets stay whole, and a small part keeps at least one
  }
  return out;
}

// ---------- module mastery (phase 3b) ----------
// A module's Mark follows its level: Mk I, then II at Lv 10, III at 25, IV at 50, V at 100.
// Reaching a Mark opens a milestone upgrade, bought for scrap, that multiplies the module.
// Past Lv 100 a milestone opens every 100 levels (×1.25 each), so there is no top.
export const MARK_AT = [10, 25, 50, 100];
export const markOf = (lvl) => 1 + MARK_AT.filter((x) => lvl >= x).length;
export const MARK_NAMES = ["", "Mk I", "Mk II", "Mk III", "Mk IV", "Mk V"];
export const milestoneAt = (k) => (k < MARK_AT.length ? MARK_AT[k] : 100 * (k - MARK_AT.length + 2)); // level of the k-th milestone
export const milestoneGain = (k) => (k === 0 ? 1.5 : k < MARK_AT.length ? 2 : 1.25);
export const milestonesOpen = (lvl) => (lvl >= 100 ? 3 + Math.floor(lvl / 100) : MARK_AT.filter((x) => lvl >= x).length); // closed form: no loop over the hundreds of levels
export const milestoneMult = (n) => (n <= 4 ? [1, 1.5, 3, 6, 12][Math.max(0, n)] : 12 * Math.pow(1.25, n - 4));
export const milestoneCost = (m, k = m.ms || 0) => upCost({ id: m.id, z: m.z, lvl: milestoneAt(k) }).mul(8).ceil();
export function canMilestone(s, i) {
  const m = s.build[i];
  if (!m) return "No module";
  const k = m.ms || 0;
  if (k >= milestonesOpen(m.lvl)) return `Next milestone at Lv ${milestoneAt(k)}`;
  if (scrapOf(s).lt(milestoneCost(m))) return "Not enough scrap";
  return null;
}
export function buyMilestone(s, i) {
  if (canMilestone(s, i)) return false;
  const m = s.build[i];
  s.scrap = scrapOf(s).sub(milestoneCost(m)); m.ms = (m.ms || 0) + 1;
  return true;
}

// ---------- overclockers (phase 3b) ----------
// An overclock belongs to a module TYPE, like a gild: every module of that type gets
// +50% per stack, with no cap. Each family also carries a hidden extra, revealed the
// first time one of its overclocks drops, and shown in full from then on.
export const OC_STEP = 0.5;
export const OC_FAMILY = {
  Optics: { ids: ["lens", "prism"],                       label: "Sightline",   note: "+2% crit chance per stack" },
  Drive:  { ids: ["flywheel", "capacitor", "ratchet"],    label: "Overdrive",   note: "+3% attack rate per stack" },
  Field:  { ids: ["coil", "magnet"],                      label: "Harvest",     note: "+4% scrap per stack" },
  Mass:   { ids: ["ballast"],                             label: "Bore",        note: "+3% armour pierce per stack" },
  Grip:   { ids: ["standard", "long", "damped", "servo"], label: "Purchase",    note: "+5% tap strength per stack" },
  Head:   { ids: ["blade", "barrel", "point", "weight", "sabre", "scatter", "cleaver", "rifle"], label: "Warden-breaker", note: "+5% damage to wardens per stack" },
};
export const ocFamily = (id) => Object.keys(OC_FAMILY).find((f) => OC_FAMILY[f].ids.includes(id));
export const ocOf = (s, id) => s.oc?.[id] || 0;
export const ocMult = (s, id) => 1 + OC_STEP * ocOf(s, id);
export const OC_EVERY = 25;                      // milestone wardens: harder, and they always drop one
export const isMilestoneWarden = (n) => n % OC_EVERY === 0;
export const OC_CHANCE = 0;                      // other wardens drop none (was 0.2)
// Called when wave n is cleared. Returns the module type that got a stack, or null.
export function ocDrop(s, n, rand = Math.random) {
  if (!isBoss(n) || n <= (s.bossBest || 0)) return null;   // only the first clear of each warden, per run
  s.bossBest = n;
  if (!isMilestoneWarden(n)) return null; // only milestone wardens (every 25th wave) drop them
  const types = [...new Set(s.build.map((m) => m.id))];
  if (!types.length) return null;
  const id = types[Math.floor(rand() * types.length)];
  const k = ocStacksAt(n); // deeper milestone wardens drop more
  s.oc ||= {}; s.oc[id] = (s.oc[id] || 0) + k;
  s.ocSeen ||= {}; const fam = ocFamily(id), fresh = !s.ocSeen[fam]; s.ocSeen[fam] = true;
  return { id, fam, fresh, k };
}
export const ocStacksAt = (n) => 1 + Math.floor(n / 250);
// Move stacks from one module type to another at the workbench, for marks.
export const OC_MOVE = 2;
export function moveOc(s, from, to, n = 1) {
  if (s.phase !== "build" || from === to || ocOf(s, from) < n || n < 1 || s.marks < OC_MOVE * n) return false;
  if (!PARTS[to] && !HEADS[to]) return false;
  s.marks -= OC_MOVE * n; s.oc[from] -= n; if (!s.oc[from]) delete s.oc[from];
  s.oc[to] = (s.oc[to] || 0) + n;
  return true;
}
// The family extras, summed over every stack held in each family.
export function ocExtras(s) {
  const out = { crit: 0, rateP: 0, scrapP: 0, pierce: 0, taps: 0, warden: 0 };
  for (const [id, n] of Object.entries(s.oc || {})) {
    if (!s.build.some((m) => m.id === id)) continue;     // only types fitted to this weapon count
    const f = ocFamily(id);
    if (f === "Optics") out.crit += 0.02 * n;
    else if (f === "Drive") out.rateP += 0.03 * n;
    else if (f === "Field") out.scrapP += 0.04 * n;
    else if (f === "Mass") out.pierce += 0.03 * n;
    else if (f === "Grip") out.taps += 0.05 * n;
    else if (f === "Head") out.warden += 0.05 * n;
  }
  return out;
}

const STAT_NAMES = { dmgP: "damage", rateP: "rate", crit: "crit chance", critX: "crit ×", pierce: "pierce", targets: "extra targets", cleave: "cleave", scrapP: "scrap", taps: "strikes per tap" };
export function describe(id, L = 0, z = "M") {
  if (FRAME[id]) return FRAME[id].note;
  if (HEADS[id]) return z === "M" ? HEADS[id].note : `${HEADS[id].note} ${SIZES[z].label}: ×${SIZES[z].stat} damage.`;
  return Object.entries(partAt(id, L, z)).map(([k, x]) => {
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

// ---------- prestige tree (paid in marks) ----------
// Four branches of three tiers, and two capstones that need the ends of two
// branches. A node needs the one above it in its branch. Ranks cost about ×1.6
// each. Respec is free at the workbench, so trying a branch is never a trap.
// Ranks are kept in s.perks (the old perks slots/points/edge are nodes here).
const grow = (base) => (n) => Math.ceil(base * Math.pow(1.6, n));
export const TREE = {
  slots:  { branch: "Frame",    tier: 1, label: "Extra joint",   max: 5,  cost: grow(4),  note: (n) => `+${n} module slot${n === 1 ? "" : "s"} on every weapon` },
  alloy:  { branch: "Frame",    tier: 2, label: "Light alloy",   max: 3,  cost: grow(8),  note: (n) => `modules weigh ${8 * n}% less` },
  heavy:  { branch: "Frame",    tier: 3, label: "Heavy frame",   max: 3,  cost: grow(14), note: (n) => `+${25 * n}% mass limit` },
  points: { branch: "Workshop", tier: 1, label: "Stock",         max: 10, cost: grow(2),  note: (n) => `+${3 * n} build points` },
  heads:  { branch: "Workshop", tier: 2, label: "New heads",     max: 3,  cost: grow(8),  note: (n) => n >= 3 ? "all heads, and a second head fused onto the first" : n >= 2 ? "sabre, scatter, cleaver and rifle" : n ? "sabre and scatter heads" : "two new heads per rank, then fusing" },
  start:  { branch: "Workshop", tier: 3, label: "Head start",    max: 3,  cost: grow(14), note: (n) => `modules start at level ${2 * n}` },
  steady: { branch: "Temper",   tier: 1, label: "Steady hand",   max: 3,  cost: grow(3),  note: (n) => `after ${6 - n} misses in a row, the next try can't drop` },
  seals:  { branch: "Temper",   tier: 2, label: "Warden seals",  max: 3,  cost: grow(8),  note: (n) => `wardens drop a seal ${25 * n}% of the time; a seal stops one drop` },
  anneal: { branch: "Temper",   tier: 3, label: "Annealed",      max: 2,  cost: grow(14), note: (n) => `no cracks below +${10 + 5 * n}` },
  edge:   { branch: "Field",    tier: 1, label: "Whetstone",     max: 99, cost: (n) => 1 + n, note: (n) => `+${10 * n}% damage and scrap` },
  shift:  { branch: "Field",    tier: 2, label: "Long shift",    max: 3,  cost: grow(8),  note: (n) => `away time counts up to ${8 + 4 * n} h, at ${60 + 5 * n}%` },
  bounty: { branch: "Field",    tier: 3, label: "Warden bounty", max: 3,  cost: grow(14), note: (n) => `wardens drop ${1 + 0.5 * n}× scrap` },
  resonance:  { branch: "Capstone", needs: ["heavy", "start"],  label: "Resonance",  max: 1, cost: () => 120, note: () => "links are 40% stronger" },
  masterwork: { branch: "Capstone", needs: ["anneal", "bounty"], label: "Masterwork", max: 1, cost: () => 120, note: () => "every weapon starts at +3" },
};
export const BRANCHES = ["Frame", "Workshop", "Temper", "Field"];
export const PERKS = TREE; // old name
const rk = (s, id) => s.perks[id] || 0;
export function nodeOpen(s, id) { // its branch is open down to it
  const N = TREE[id];
  if (N.needs) return N.needs.every((k) => rk(s, k) > 0);
  if (N.tier === 1) return true;
  const above = Object.keys(TREE).find((k) => TREE[k].branch === N.branch && TREE[k].tier === N.tier - 1);
  return rk(s, above) > 0;
}
export function spentOn(s) { let t = 0; for (const id in TREE) for (let n = 0; n < rk(s, id); n++) t += TREE[id].cost(n); return t; }
export const slotsOf = (s) => Math.max(2, 3 + rk(s, "slots") + (s.patents?.joint || 0) - (s.pacts?.narrow ? 2 : 0)); // the Narrow frame pact takes two
export const startPoints = (s) => 10 + 3 * rk(s, "points");

export const RETIRE_WAVE = 25;

export function newRun(s) {
  const g = s.perks.masterwork ? 3 : 0, w = startWave(s);
  Object.assign(s, {
    scrap: B0(), wave: w, best: w, push: true, phase: "build",
    build: [], points: startPoints(s), grade: g, peak: g, name: null, mod: null, fails: 0, bossBest: 0, ab: undefined,
  });
  return s;
}
export function newState() {
  const s = { v: 4, oc: {}, ocSeen: {}, patrons: {}, patronSpent: 0, pacts: {}, mastery: {}, marks: 0, marksEver: 0, perks: { slots: 0, points: 0, edge: 0 }, patents: {}, patentBank: 0, closes: 0, seals: 0, rack: [], kills: 0, seen: Date.now() };
  return newRun(s);
}
// Old saves: count the marks already earned (held plus spent) towards Patents.
export function upgradeSave(s) {
  s.scrap = Big.of(s.scrap || 0); s.patents ||= {}; s.patentBank ||= 0; s.patrons ||= {}; s.patronSpent ||= 0; s.pacts ||= {}; s.mastery ||= {}; s.closes ||= 0; s.seals ||= 0; s.oc ||= {}; s.ocSeen ||= {}; s.bossBest ??= 0; s.v = 4;
  const rackBest = Math.max(0, ...(s.rack || []).map((r) => r.best || 0));
  s.bestEver ??= Math.max(s.best || 0, rackBest); s.wsBest ??= Math.max(s.best || 0, rackBest); s.patentsEver ??= s.patentsTaken || 0;
  if (s.marksEver == null) s.marksEver = s.marks + spentOn(s);
  return s;
}

// ---------- building ----------
export const headOf = (s) => s.build.find((m) => HEADS[m.id]);
// Modules form a tree. Each one hangs off a parent (-1 = the butt of the weapon)
// at a socket: "end" carries on along the parent's line, "top"/"bottom"/"near"/
// "far" sit alongside it, and "field" floats off it, held by a field link.
// A head can only go on the end of the main line (the chain of ends from the butt).
export const SOCKETS = ["end", "top", "bottom", "near", "far", "field"];
// ---------- hybrids ----------
// From New heads rank 3 a second head can go on the first: on a side (fused) or on a field
// link (floating beside it). The pair then attacks two ways at once: the main head as before,
// the second head as its own stream of strikes, at 40% of what it would do on its own (named pairs more) and
// sharing every module bonus. Some pairs have a name and do more (FUSIONS); any pair works.
export const FUSE_RANK = 3;
export const FUSE_SOCKETS = ["top", "bottom", "near", "far", "field"];
export const FUSE_EFF = 0.4;
// match(mainBase, secondBase, socket) → the pair's name and what it adds
export const FUSIONS = [
  { id: "gunblade", label: "Gunblade", match: (a, b, k) => a === "blade" && b === "barrel" && k !== "field",
    note: "A gun on the blade's back: shots at 55%, and each crit cut fires one at once.", eff: 0.55, critShot: true },
  { id: "laser", label: "Laser sword", match: (a, b, k) => a === "blade" && b === "barrel" && k === "field",
    note: "A floating emitter lights the edge: no shots, but every cut reaches two more foes and shrugs off plate.", merge: { targets: 2, cleave: 0.25, pierce: 0.35, rateP: 0.15 } },
  { id: "railspear", label: "Railspear", match: (a, b) => a === "point" && b === "barrel",
    note: "Two forms. Spear: quick thrusts that find crits. Rail: the rails fold out and fire slow charged shots through the whole line." },
  { id: "bayonet", label: "Bayonet", match: (a, b) => a === "barrel" && (b === "blade" || b === "point"),
    note: "A blade under the barrel: cuts at 55% that open guards for the shots.", eff: 0.55, guardBreak: true },
  { id: "breacher", label: "Breacher", match: (a, b) => (a === "weight" && b === "barrel") || (a === "barrel" && b === "weight"),
    note: "Hammer and gun: the second stream hits wardens 50% harder.", eff: 0.5, warden: 0.5 },
];
// ---------- abilities ----------
// Each named hybrid has one: a button (key Q) and an Auto switch that uses it whenever it's ready.
// Runtime state lives in s.ab = { cd, on, form, auto }. Offline time and clear-time estimates ignore them.
export const ABILITIES = {
  railspear: { label: "Transform", cd: 20, dur: 5, note: "Switch forms, and the switch itself strikes. To rail: a charged shot through the whole line at 12×. To spear: 5 s of double-speed thrusts with double crit damage. Auto switches back and forth whenever it is ready." },
  gunblade:  { label: "Overheat", cd: 25, dur: 6, note: "For 6 s the gun fires twice as fast at full strength, and every cut fires a shot too." },
  laser:     { label: "Full beam", cd: 25, dur: 6, note: "For 6 s the blade reaches the whole line and cuts twice as hard." },
  bayonet:   { label: "Fix blades", cd: 25, dur: 6, note: "For 6 s it fires twice as fast and the blade cuts at full strength." },
  breacher:  { label: "Breach round", cd: 15, note: "One huge shot through the front five foes: 80× damage, wardens take half again." },
};
export const abilityOf = (s) => { const f = fusionOf(s.build); return f && ABILITIES[f.id] ? { id: f.id, ...ABILITIES[f.id] } : null; };
const abState = (s) => (s.ab ||= { cd: 0, on: 0, form: "spear", auto: false });
// The stats as they stand this moment, with a running ability folded in.
export function liveStats(s, st) {
  const a = abilityOf(s), ab = s.ab, idle = idleBoost(s);
  if (idle > 1) { st = { ...st, dmg: st.dmg * idle, alt: st.alt && { ...st.alt, dmg: st.alt.dmg * idle } }; } // Oskar: hands off, it hits harder
  if (!a || !ab || !(ab.on > 0)) return st;
  const o = { ...st, alt: st.alt && { ...st.alt } };
  if (a.id === "gunblade" && o.alt) { o.alt.allShot = true; o.alt.rate *= 2; o.alt.dmg /= 0.55; }
  if (a.id === "laser") { o.targets = 99; o.cleave = 1; o.dmg *= 2; }
  if (a.id === "bayonet") { o.rate *= 2; if (o.alt) o.alt.dmg /= 0.55; }
  if (a.id === "railspear" && ab.form === "spear") { o.rate *= 2; o.critX *= 2; } // crit chance is often near its ceiling late, so the flurry doubles what a crit does
  return o;
}
export function canUse(s, f) {
  const a = abilityOf(s);
  if (!a) return "No ability: fuse a named pair";
  if (s.phase !== "fight" || !f) return "Only in a fight";
  return abState(s).cd > 0 ? `Ready in ${Math.ceil(s.ab.cd)} s` : null;
}
// Use it. Returns what happened, for the page to show.
export function useAbility(s, f, st, rand = Math.random) {
  if (canUse(s, f)) return null;
  const a = abilityOf(s), ab = abState(s);
  ab.cd = a.cd * (st.cdX || 1); // a Servo hand recharges it faster
  const ech = echoes(pl(s, "isak"));
  ab.echo = ech.length ? { t: 1, left: ech } : null; // Isak: it fires again, weaker
  if (a.id === "railspear") {
    ab.form = ab.form === "rail" ? "spear" : "rail";
    if (ab.form === "rail") { ab.on = 0; strike(f, st, rand, 12, { ...st, targets: 99, cleave: 1, pierce: Math.max(st.pierce, 0.9) }); return { k: "form", form: "rail", burst: true }; } // unfolding, it fires
    ab.on = a.dur; return { k: "form", form: "spear" }; // folding, it lunges
  }
  if (a.dur) { ab.on = a.dur; return { k: "on", id: a.id }; }
  if (a.id === "breacher" && f.foes.length) { const w = st.alt || st; strike(f, st, rand, 80, { ...w, targets: Math.max(4, w.targets), cleave: Math.max(0.8, w.cleave), pierce: Math.max(0.9, w.pierce), warden: (w.warden || 1) * 1.5 }); return { k: "burst", id: a.id }; }
  return null;
}
// Timers, and Auto.
export function tickAbility(s, f, st, dt, rand = Math.random) {
  const a = abilityOf(s);
  if (!a) return null;
  const ab = abState(s);
  ab.cd = Math.max(0, ab.cd - dt); ab.on = Math.max(0, ab.on - dt);
  if (ab.echo && f?.foes.length && (ab.echo.t -= dt) <= 0) { // Isak's echo
    const e = ab.echo.left.shift();
    ab.echo = ab.echo.left.length ? { t: 1, left: ab.echo.left } : null;
    if (a.id === "breacher") { const w = st.alt || st; strike(f, st, rand, 80 * e, { ...w, targets: Math.max(4, w.targets), cleave: Math.max(0.8, w.cleave), pierce: Math.max(0.9, w.pierce), warden: (w.warden || 1) * 1.5 }); return { k: "burst", id: a.id, echo: true }; }
    if (a.id === "railspear" && ab.form === "rail") { strike(f, st, rand, 12 * e, { ...st, targets: 99, cleave: 1, pierce: Math.max(st.pierce, 0.9) }); return { k: "burst", id: a.id, echo: true }; }
    ab.on += a.dur * e; return { k: "echo", id: a.id }; // a lasting one runs on for longer
  }
  if (!ab.auto || ab.cd > 0 || !f?.foes.length) return null;
  if (a.id === "railspear" && ab.form === "spear" && ab.on > 0) return null; // let a flurry finish before unfolding again
  if (a.id === "breacher" && !f.foes.some((x) => x.type === "warden") && f.n % 5 === 0) return null; // save it for the warden
  return useAbility(s, f, st, rand);
}
export const headsOf = (build) => build.filter((m) => HEADS[m.id]);
export function fusionOf(build) { // a second head fused onto a first (heads on separate weapons don't fuse)
  const b = build.find((m) => HEADS[m.id] && HEADS[build[m.p]?.id]);
  if (!b) return null;
  const a = build[b.p], k = b.k;
  return FUSIONS.find((f) => f.match(baseOf(a.id), baseOf(b.id), k)) || { id: "fused", label: "Fused", note: `The second head strikes on its own at ${FUSE_EFF * 100}%.`, eff: FUSE_EFF };
}
export function mainChain(build) {
  const out = []; let p = -1;
  for (;;) { const i = build.findIndex((m) => m.p === p && m.k === "end"); if (i < 0) return out; out.push(i); p = i; }
}
// z: the size of the module being placed. Only sockets whose parent can carry that size are open.
// One weapon's sockets: its modules form a tree from the butt (-1).
function openIn(build, id, z = "M") {
  const taken = new Set(build.map((m) => m.p + ":" + m.k)), chain = new Set(mainChain(build)), head = id && HEADS[id];
  const out = [], fits = (p) => { const pz = p < 0 ? null : sizeOf(build[p]); return fitsOn(z, pz) || (!!MODULE_HUBS[id] && pz != null && sizeRank(z) === sizeRank(pz) + 1); }; // a hub (a flywheel) may be a size bigger than the line it sits in: it stands on its own legs, as in the strider
  if (!taken.has("-1:end")) out.push({ p: -1, k: "end" });
  // A spine module can always go just behind the head: the head moves forward (if the new module can carry it).
  const hi = build.findIndex((m) => HEADS[m.id]);
  if (!head && hi >= 0 && build[hi].k === "end" && fits(build[hi].p) && fitsOn(sizeOf(build[hi]), z)) out.push({ p: build[hi].p, k: "end", insert: true, head: hi });
  const heads = build.filter((m) => HEADS[m.id]).length;
  build.forEach((m, i) => {
    if (!fits(i)) return;
    if (HEADS[m.id]) { // only a second head attaches to a head, fused on its side or floating by it
      if (head && heads === 1 && i === hi) for (const k of FUSE_SOCKETS) if (!taken.has(i + ":" + k)) out.push({ p: i, k });
      return;
    }
    for (const k of SOCKETS) {
      if (taken.has(i + ":" + k)) continue;
      if (head && (heads || !(k === "end" && chain.has(i)))) continue;
      out.push({ p: i, k });
    }
  });
  return out;
}
// ---------- weapons on a frame (mech plan, phase 3) ----------
// A weapon module on the butt, or straight on a frame part (a ring's end, a deck's mount), starts a
// weapon. Everything hanging off it belongs to that weapon. Each weapon gets its own view of the
// build (sub), re-indexed with its root on the butt, so every rule for one weapon works unchanged.
const isRoot = (build, i) => !FRAME[build[i].id] && (build[i].p < 0 || !!FRAME[build[build[i].p]?.id]);
export function weaponsOf(build) {
  const rootOf = (i) => { while (!isRoot(build, i)) i = build[i].p; return i; };
  return build.map((_, i) => i).filter((i) => isRoot(build, i)).map((r) => {
    const idx = build.map((_, i) => i).filter((i) => !FRAME[build[i].id] && rootOf(i) === r), map = new Map(idx.map((i, n) => [i, n]));
    const sub = idx.map((i) => (i === r ? { ...build[i], p: -1, k: "end" } : { ...build[i], p: map.get(build[i].p) }));
    const h = idx.find((i) => HEADS[build[i].id] && !HEADS[build[build[i].p]?.id]);
    return { root: r, idx, sub, head: h ?? null };
  });
}
// Where a new weapon can start: the butt, a ring's end, a deck's mounts.
// The hub (torso, deck or ring) a limb part hangs from, walking up through struts and actuators, or -1.
// A chain on a hub's leg sockets is a leg, not a limb. A limb carries a weapon: an arm, a boom, a tail.
export function armOf(build, i) {
  for (let g = 0; i >= 0 && g < 50; g++) {
    const m = build[i]; if (m.id !== "strut" && m.id !== "joint") return -1;
    const par = build[m.p]; if (!par) return -1;
    if (par.id === "strut" || par.id === "joint") { i = m.p; continue; }
    return hubOf(par.id)?.limbs?.includes(m.k) ? m.p : -1;
  }
  return -1;
}
// Whether a limb has an actuator in it: only a jointed limb swings through the line like an arm.
export function limbJoint(build, i) { for (let g = 0; i >= 0 && g < 50 && (build[i].id === "strut" || build[i].id === "joint"); g++) { if (build[i].id === "joint") return true; i = build[i].p; } return false; }
function rootSockets(build, z) {
  const taken = new Set(build.map((m) => m.p + ":" + m.k)), out = [];
  if (!taken.has("-1:end")) out.push({ p: -1, k: "end" });
  build.forEach((m, i) => {
    for (const k of FRAME[m.id]?.hold || []) if (!taken.has(i + ":" + k) && fitsOn(z, sizeOf(m))) out.push({ p: i, k });
    if ((m.id === "strut" || m.id === "joint") && armOf(build, i) >= 0 && !taken.has(i + ":end") && fitsOn(z, sizeOf(m))) out.push({ p: i, k: "end" }); // an arm ends in a weapon
  });
  return out;
}
// Frame parts: a ring or a deck at the base (sliding in under what is there: the weapon moves onto
// the ring's end, a ring or weapon onto the deck's first mount), a ring on a deck's mount (under a
// weapon already there), struts and feet on leg sockets and strut ends.
function frameSockets(build, id, z) {
  const taken = new Set(build.map((m) => m.p + ":" + m.k)), out = [], F = FRAME[id];
  const holds = (m) => (m.id === "torso" && id === "deck" ? sizeRank(sizeOf(m)) <= sizeRank(z) + 1 : fitsOn(sizeOf(m), z)) && (id === "ring" || id === "torso" ? !FRAME[m.id] : m.id === "ring" || m.id === "torso" || !FRAME[m.id]); // a deck slides in under a torso too: the torso moves up onto its waist
  if (F.root) {
    const r = build.findIndex((m) => m.p === -1 && m.k === "end");
    if (r < 0) out.push({ p: -1, k: "end" });
    else if (holds(build[r])) out.push({ p: -1, k: "end", under: r });
  }
  build.forEach((m, i) => {
    const G = FRAME[m.id];
    if (!G && MODULE_HUBS[m.id] && fitsOn(z, sizeOf(m)) && (id === "strut" || id === "joint")) for (const k of [...MODULE_HUBS[m.id].legs, ...MODULE_HUBS[m.id].limbs]) if (!taken.has(i + ":" + k)) out.push({ p: i, k }); // a spine's hub carries legs and arms
    if (!G) return;
    const fit = fitsOn(z, sizeOf(m)), under = sizeRank(z) <= sizeRank(sizeOf(m)); // a hub carries anything its size or smaller (the figure's M arms on its XL chest); a chain steps one size at a time
    if ((id === "ring" || id === "torso") && G.hold && under && !(id === "ring" && m.id === "ring")) for (const k of G.hold) {
      const j = build.findIndex((x) => x.p === i && x.k === k);
      if (j < 0) out.push({ p: i, k }); else if (!FRAME[build[j].id] && fitsOn(sizeOf(build[j]), z)) out.push({ p: i, k, under: j });
    }
    if (id === "head" && m.id === "torso" && under && !taken.has(i + ":neck")) out.push({ p: i, k: "neck" });
    if ((id === "strut" || id === "joint") && G.limbs && under) for (const k of G.limbs) if (!taken.has(i + ":" + k)) out.push({ p: i, k }); // an arm or boom hangs from a shoulder or a side
    if ((id === "strut" || id === "joint") && (m.id === "strut" || m.id === "joint") && armOf(build, i) >= 0) { if (fit && !taken.has(i + ":end")) out.push({ p: i, k: "end" }); return; } // and carries on
    if ((id === "strut" || id === "foot" || id === "joint") && ((m.id === "strut" || m.id === "joint") ? fit : m.p === -1 && under)) for (const k of m.id === "strut" || m.id === "joint" ? G.chain : G.legs || []) if (!taken.has(i + ":" + k)) out.push({ p: i, k }); // legs hang from what stands on the floor
  });
  return out;
}
export function openSockets(build, id, z = "M") {
  if (FRAME[id]) return frameSockets(build, id, z);
  if (!hasFrame(build)) return openIn(build, id, z); // a hand weapon: as it always was
  const out = [];
  for (const w of weaponsOf(build)) for (const o of openIn(w.sub, id, z)) {
    if (o.p === -1 && !o.insert) continue;
    const real = o.p === -1 ? { p: build[w.root].p, k: build[w.root].k } : { p: w.idx[o.p], k: o.k };
    out.push(o.insert ? { ...real, insert: true, head: w.idx[o.head] } : real);
  }
  return out.concat(rootSockets(build, z));
}
// Where a module goes when you don't pick a socket: along the main line until
// there is a head, then round the main line, nearest the grip first.
export function autoSocket(build, id, z = "M") {
  const open = openSockets(build, id, z), chain = mainChain(build), tail = chain.length ? chain.at(-1) : -1;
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

// On a frame: which weapon a socket adds to (null: it starts a new one), and whether there is room.
function placeOn(s, id, z, W = weaponsOf(s.build)) {
  const b = s.build, slots = slotsOf(s), cost = partCost(id, z);
  return openSockets(b, id, z).map((o) => {
    const at = o.insert ? o.head : o.p;
    const w = !o.insert && (o.p < 0 || FRAME[b[o.p]?.id]) ? null : W.find((x) => x.idx.includes(at));
    const n = w ? w.idx.length : 0, fresh = !w && W.length > 0;
    let why = null;
    if (n >= slots) why = "No free slot";
    else if (cost > s.points + (fresh ? startPoints(s) : 0)) why = "Not enough points";
    else if (HEADS[id] && w?.head != null && (s.perks.heads || 0) < FUSE_RANK) why = "A second head fuses on in the prestige tree: Workshop, New heads rank 3";
    else if (!HEADS[id] && !(w?.head != null) && n >= slots - 1) why = "Leave a slot for a head";
    return { ...o, w, fresh, why };
  });
}
function frameAuto(build, id, open) {
  const isLeg = (o) => o.p >= 0 && FRAME[build[o.p].id]?.legs?.includes(o.k);
  if (id === "foot") return open.find((o) => o.p >= 0 && (build[o.p].id === "strut" || build[o.p].id === "joint")) || open[0];
  if (id === "joint") return open.find((o) => o.p >= 0 && build[o.p].id === "strut") || open.find(isLeg) || open[0]; // a knee between struts first // a foot ends a strut first
  if (id === "strut") return open.find(isLeg) || open[0];
  return open.find((o) => o.under != null) || open[0];
}
export function canAdd(s, id, at, z = "M") {
  if (!SIZES[z]) return "No such size";
  if (!FRAME[id] && !sizeOpen(s, z)) return SIZES[z] ? `${SIZES[z].label} modules open at wave ${waveName(STAGE_AT[SIZE_STAGE[z] - 1])}` : "No such size";
  if (FRAME[id]) {
    if (stageNow(s) < FRAME[id].stage) return `${FRAME[id].label}s open at wave ${waveName(STAGE_AT[FRAME[id].stage - 1])}`;
    if (partCost(id, z) > framePointsLeft(s)) return "Not enough frame points";
    const open = openSockets(s.build, id, z);
    if (!open.length) return openSockets(s.build, id).length ? `Nothing here can carry a ${SIZES[z].label.toLowerCase()} ${FRAME[id].label.toLowerCase()}` : "No free socket";
    if (at && !open.some((o) => sameSock(o, at))) return "That socket is taken";
    return null;
  }
  if (hasFrame(s.build)) { // on a frame: each weapon has its own slots, and a new one brings its own build points
    if (HEADS[id]?.unlock > (s.perks.heads || 0)) return "Unlocks in the prestige tree: Workshop, New heads";
    const all = placeOn(s, id, z), ok = all.filter((o) => !o.why);
    if (at) { const o = all.find((o) => sameSock(o, at)); return o ? o.why : "That socket is taken"; }
    if (ok.length) return null;
    return all.length ? all[0].why : openSockets(s.build, id).length ? `Nothing here can carry a ${SIZES[z].label.toLowerCase()} module` : "No free socket";
  }
  if (s.build.length >= slotsOf(s)) return "No free slot";
  if (partCost(id, z) > s.points) return "Not enough points";
  if (HEADS[id] && headOf(s)) {
    if ((s.perks.heads || 0) < FUSE_RANK) return "A second head fuses on in the prestige tree: Workshop, New heads rank 3";
    if (s.build.filter((m) => HEADS[m.id]).length >= 2) return "Two heads at most";
  }
  if (HEADS[id]?.unlock > (s.perks.heads || 0)) return "Unlocks in the prestige tree: Workshop, New heads";
  if (!HEADS[id] && !headOf(s) && s.build.length >= slotsOf(s) - 1) return "Leave a slot for a head";
  const open = openSockets(s.build, id, z);
  if (!open.length) return openSockets(s.build, id).length ? `Nothing here can carry a ${SIZES[z].label.toLowerCase()} module` : "No free socket";
  if (at && !open.some((o) => sameSock(o, at))) return "That socket is taken";
  return null;
}
export function add(s, id, at, z = "M") {
  if (canAdd(s, id, at, z)) return false;
  let sock;
  if (FRAME[id]) { const open = openSockets(s.build, id, z); sock = at ? open.find((o) => sameSock(o, at)) : frameAuto(s.build, id, open); }
  else if (hasFrame(s.build)) {
    const ok = placeOn(s, id, z).filter((o) => !o.why);
    if (at) sock = ok.find((o) => sameSock(o, at));
    else { // the weapon with the fewest modules that has room, placed by the usual rule; else a new weapon
      for (const w of weaponsOf(s.build).sort((a, b) => a.idx.length - b.idx.length)) {
        const a = autoSocket(w.sub, id, z); if (!a) continue;
        const real = a.p === -1 ? { p: s.build[w.root].p, k: s.build[w.root].k } : { p: w.idx[a.p], k: a.k };
        sock = ok.find((o) => sameSock(o, real)); if (sock) break;
      }
      sock ||= ok.find((o) => !o.w) || ok[0];
    }
    if (sock?.fresh) s.points += startPoints(s); // a new weapon brings its own build points
  } else sock = at ? openSockets(s.build, id, z).find((o) => sameSock(o, at)) : autoSocket(s.build, id, z);
  if (!FRAME[id]) s.points -= partCost(id, z);
  const lvl = FRAME[id] && !FRAME[id].levels ? 0 : Math.max(2 * (s.perks.start || 0), startLevel(s, id)); // Head start, Running start
  const n = s.build.push({ id, lvl, p: sock.p, k: sock.k, ...(z !== "M" ? { z } : {}) }) - 1;
  if (sock.insert) s.build[sock.head].p = n; // the head moves to the new end
  if (sock.under != null) { const m = s.build[sock.under]; m.p = n; m.k = id === "deck" && m.id === "torso" ? "waist" : FRAME[id].hold[0]; } // what was there moves onto the new part
  return true;
}
// Only at the workbench, before the first fight of a run: a refund in full.
// Taking a module off takes everything hanging from it too. A frame part's weapons go with it, and
// so do the build points each extra weapon brought (if they were spent elsewhere, it stays on).
export function remove(s, index) {
  if (s.phase !== "build" || !s.build[index]) return false;
  const gone = new Set([index]);
  for (let grew = true; grew;) { grew = false; s.build.forEach((m, i) => { if (!gone.has(i) && gone.has(m.p)) { gone.add(i); grew = true; } }); }
  const map = new Map(); let n = 0, back = 0;
  const roots = (b) => b.filter((_, i) => isRoot(b, i)).length;
  s.build.forEach((m, i) => { if (gone.has(i)) { if (!FRAME[m.id]) back += partCost(m.id, sizeOf(m)); } else map.set(i, n++); });
  const next = s.build.filter((_, i) => !gone.has(i)).map((m) => ({ ...m, p: m.p < 0 ? m.p : map.get(m.p) }));
  back -= startPoints(s) * (Math.max(0, roots(s.build) - 1) - Math.max(0, roots(next) - 1));
  if (s.points + back < 0) return false;
  s.points += back; s.build = next;
  return true;
}
export const ready = (s) => !!headOf(s);
// Styles: which of the figure's own parts a strut or actuator is drawn as (looks only, no stats). By default
// it follows the figure: a leg is thigh then shin, hip/knee/ankle; an arm is upper arm then forearm,
// shoulder/elbow/wrist; a joint stacked on a torso or deck reads as the waist. m.v picks one by hand.
export const STYLES = { strut: ["thigh", "shin", "uarm", "farm"], joint: ["hip", "knee", "ankle", "shoulder", "elbow", "wrist", "waist"] };
export function styleOf(build, i) {
  const m = build[i]; if (!m || !STYLES[m.id]) return null;
  if (m.v && STYLES[m.id].includes(m.v)) return m.v;
  const leg = armOf(build, i) < 0, par = build[m.p], onHub = !!par && par.id !== "strut" && par.id !== "joint";
  if (m.id === "strut") { // the first strut of a chain is the upper part, any after a joint the lower
    let n = 0; for (let j = m.p, g = 0; j >= 0 && g < 50 && (build[j].id === "strut" || build[j].id === "joint"); j = build[j].p, g++) if (build[j].id === "joint" && (build[build[j].p]?.id === "strut" || build[build[j].p]?.id === "joint")) n++; // a joint right on the hub is a hip or shoulder, not a knee
    return leg ? (n ? "shin" : "thigh") : (n ? "farm" : "uarm");
  }
  if (onHub) return leg ? "hip" : "shoulder";
  const kid = build.find((c) => c.p === i);
  if (kid?.id === "foot") return "ankle";
  if (kid && !FRAME[kid.id] || !kid && !leg) return "wrist";
  if (!kid) return "ankle";
  return leg ? "knee" : "elbow";
}
export function restyle(s, i) { // the bench's style button: auto, then each style in turn
  const m = s.build[i]; if (s.phase !== "build" || !m || !STYLES[m.id]) return false;
  const L = STYLES[m.id], n = m.v ? L.indexOf(m.v) : -1;
  if (n + 1 >= L.length) delete m.v; else m.v = L[n + 1];
  return true;
}
// Side parts can be turned on their socket in 15° steps, at the bench only: looks, no stats. A torso on a hub tips forward, down to lying flat.
export const canSpin = (m, b) => !!m && (m.id === "ring" && m.p === -1 || m.id === "torso" && m.p >= 0 && !!b && !!FRAME[b[m.p]?.id] || m.k !== "end" && m.p >= 0 && !FRAME[m.id] && !(b && FRAME[b[m.p]?.id])); // a standing ring turns its legs; other frame parts and what stands on them sit square
export function spin(s, i) {
  const m = s.build[i];
  if (s.phase !== "build" || !canSpin(m, s.build)) return false;
  m.r = ((m.r || 0) + 1) % 24;
  return true;
}

// First price, growth per level. A bigger module's levels cost more by its size's price.
const upCurve = (id, z = "M") => (HEADS[id] ? [10 * SIZES[z].cost, 1.16] : [(6 + 4 * partCost(id)) * SIZES[z].cost, 1.18]);
export const upCost = (m) => { const [a, g] = upCurve(m.id, sizeOf(m)); return Big.fromLog(Math.log10(a) + m.lvl * Math.log10(g)).ceil(); };
export const levels = (m) => !!m && (!FRAME[m.id] || !!FRAME[m.id].levels); // struts and feet are plain
export function upgrade(s, index) {
  const m = s.build[index];
  if (!levels(m) || scrapOf(s).lt(upCost(m))) return false;
  s.scrap = scrapOf(s).sub(upCost(m)); m.lvl++;
  return true;
}

// Buying several levels at once: n levels (or as many as the scrap allows, n = Infinity).
// Returns { n, cost } for what would be bought; with n levels unaffordable, n is 0 and cost is their price.
// Prices grow geometrically, so past a few hundred levels the sum comes from the series formula, not a loop.
export function bulkUp(s, index, n) {
  const m = s.build[index]; if (!levels(m)) return { n: 0, cost: B0() };
  const [, g] = upCurve(m.id, sizeOf(m)), c0 = upCost(m);
  if (n === Infinity) { // how many the scrap covers: c0 (g^k - 1) / (g - 1) <= scrap
    const x = scrapOf(s).mul(g - 1).div(c0), lx = x.e > 15 ? x.log10() : Math.log10(x.toNumber() + 1);
    const k = Math.max(0, Math.floor(lx / Math.log10(g) + 1e-9));
    if (k > 300) return { n: k, cost: c0.mul(Big.fromLog(k * Math.log10(g)).sub(1)).div(g - 1) };
  }
  let k = 0, cost = B0(), lvl = m.lvl;
  const cap = n === Infinity ? 301 : n;
  while (k < cap) { const c = upCost({ id: m.id, z: m.z, lvl }); if (cost.add(c).gt(scrapOf(s))) break; cost = cost.add(c); lvl++; k++; }
  if (n !== Infinity && k < n) { let all = cost; for (let l = lvl; l < m.lvl + n; l++) all = all.add(upCost({ id: m.id, z: m.z, lvl: l })); return { n: 0, cost: all }; }
  return { n: k, cost };
}
export function upgradeN(s, index, n) {
  const b = bulkUp(s, index, n);
  if (!b.n) return 0;
  s.scrap = scrapOf(s).sub(b.cost).max(0); s.build[index].lvl += b.n;
  return b.n;
}

// Enhancing: the whole weapon has a grade (+N). Each attempt costs scrap and draws one
// outcome; the odds get worse as the grade climbs, and from +10 the weapon can crack.
export const GRADE_MAX = 100;
// Each grade costs more than the last by a growing step, so the cap is a long climb, not a first-hour job.
export const ENH = { base: 40, grow: 1.45, curve: 1.012 };
export const enhanceCost = (g) => Big.fromLog(Math.log10(ENH.base) + g * Math.log10(ENH.grow) + g * g * Math.log10(ENH.curve)).ceil();
export const gradeMult = (g) => Math.pow(1.13, g);
export function odds(g, s) {
  const fine = Math.max(0.3, 0.9 - 0.035 * g);           // +1
  const great = g < GRADE_MAX - 1 ? Math.max(0.02, 0.08 - 0.003 * g) : 0; // +2
  let slip = g < 3 ? 0 : Math.min(0.3, 0.025 * (g - 2)); // -1
  let crack = g < 10 ? 0 : Math.min(0.08, 0.008 * (g - 9)); // drops to half
  if (s && g < 10 + 5 * (s.perks.anneal || 0)) crack = 0;  // Annealed: no cracks below +15 (+20)
  if (s && pityReady(s)) slip = crack = 0;                  // Steady hand
  const hold = Math.max(0, 1 - fine - great - slip - crack);
  return { fine, great, hold, slip, crack };
}
// Steady hand: after a run of misses (no gain), the next try can't drop.
export const pityAt = (s) => (s.perks.steady ? 6 - s.perks.steady : Infinity);
export const pityReady = (s) => (s.fails || 0) >= pityAt(s);
export function enhance(s, rand = Math.random) {
  const g = s.grade;
  if (g >= GRADE_MAX || scrapOf(s).lt(enhanceCost(g))) return null;
  s.scrap = scrapOf(s).sub(enhanceCost(g));
  const jp = jackpotOf(pl(s, "bram"));
  if (jp && rand() < jp) { // Bram: a jackpot skips the table
    s.grade = Math.min(GRADE_MAX, g + jackpotJump(pl(s, "bram"))); s.fails = 0; s.peak = Math.max(s.peak, s.grade);
    return { out: "jackpot", from: g, to: s.grade, sealed: false };
  }
  const o = odds(g, s), r = rand();
  let out;
  if (r < o.fine) out = "fine";
  else if (r < o.fine + o.great) out = "great";
  else if (r < o.fine + o.great + o.hold) out = "hold";
  else if (r < o.fine + o.great + o.hold + o.slip) out = "slip";
  else out = "crack";
  let sealed = false;
  if ((out === "slip" || out === "crack") && s.seals > 0 && s.useSeals !== false) { s.seals--; sealed = out; out = "hold"; } // a warden seal stops the drop
  s.grade = { fine: g + 1, great: Math.min(GRADE_MAX, g + 2), hold: g, slip: g - 1, crack: Math.floor(g / 2) }[out];
  s.fails = s.grade > g ? 0 : (s.fails || 0) + 1;
  s.peak = Math.max(s.peak, s.grade);
  return { out, from: g, to: s.grade, sealed };
}

// ---------- reforge ----------
// Scrap rolls one modifier from a fixed list, shown in front of the weapon's name.
// No model call. Rarer modifiers are better; each roll replaces the last.
export const MODS = {
  rough:     { label: "Rough",     w: 26, dmg: -0.05 },
  light:     { label: "Light",     w: 22, rate: 0.08, dmg: -0.04 },
  heavy:     { label: "Heavy",     w: 22, dmg: 0.08, rate: -0.04 },
  keen:      { label: "Keen",      w: 12, crit: 0.04 },
  balanced:  { label: "Balanced",  w: 10, rate: 0.03, crit: 0.03 },
  tuned:     { label: "Tuned",     w: 6,  dmg: 0.05, rate: 0.05, crit: 0.05 },
  exemplary: { label: "Exemplary", w: 2,  dmg: 0.08, crit: 0.05 },
};
export const rarityOf = (id) => { const w = MODS[id].w; return w >= 20 ? "Common" : w >= 10 ? "Uncommon" : w >= 5 ? "Rare" : "Very rare"; };
export const reforgeCost = (s) => { const h = headOf(s); return h ? Big.fromLog(Math.log10(20) + h.lvl * Math.log10(1.16)).add(scrapOf(s).mul(0.02)).ceil() : B0(); };
export function reforge(s, rand = Math.random) {
  const c = reforgeCost(s);
  if (s.phase !== "fight" || c.zero || scrapOf(s).lt(c)) return null;
  s.scrap = scrapOf(s).sub(c);
  const ids = Object.keys(MODS), total = ids.reduce((a, k) => a + MODS[k].w, 0);
  let r = rand() * total, pick = ids[0];
  for (const k of ids) { r -= MODS[k].w; if (r < 0) { pick = k; break; } }
  s.mod = pick;
  return pick;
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
    find: (b) => b.flatMap((m, i) => baseOf(m.id) !== "barrel" ? [] : neighbours(b, i).filter((j) => b[j].id === "capacitor").slice(0, 1).map((j) => ({ members: [j, i], add: { rateM: 0.15 } }))) },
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
export function synergies(build, boost = 1) {
  const out = [], seen = new Set();
  // Hedda: a grafted module is two types at once, so the rules also see it as its second type
  const views = [build, ...build.flatMap((m, i) => m.g ? [build.map((x, j) => (j === i ? { ...x, id: x.g } : x))] : [])];
  for (const r of RULES) for (const v of views) for (const inst of r.find(v)) {
    const key = r.id + ":" + inst.members.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    const x = { rule: r, ...inst };
    if (boost !== 1 && !r.cost) { // Resonance: bonus links grow stronger
      if (x.mods) x.mods = x.mods.map(([i, k, f]) => [i, k, 1 + (f - 1) * boost]);
      if (x.add) x.add = Object.fromEntries(Object.entries(x.add).map(([k, v]) => [k, v * boost]));
    }
    out.push(x);
  }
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
  sabre: { kg: 0.9, cm: 65, pw: 0 }, scatter: { kg: 1.8, cm: 40, pw: -1 }, cleaver: { kg: 2.0, cm: 50, pw: 0 }, rifle: { kg: 1.9, cm: 75, pw: -1.5 },
  standard: { kg: 0.4, cm: 18, pw: 0 }, long: { kg: 0.6, cm: 30, pw: 0 }, damped: { kg: 0.7, cm: 20, pw: 0 }, servo: { kg: 0.5, cm: 18, pw: -1 },
  flywheel: { kg: 1.4, cm: 12, pw: 2 }, ballast: { kg: 2.5, cm: 10, pw: 0 }, capacitor: { kg: 0.6, cm: 12, pw: 3 }, ratchet: { kg: 0.7, cm: 8, pw: -1 },
  lens: { kg: 0.3, cm: 10, pw: -0.5 }, prism: { kg: 0.4, cm: 10, pw: -0.5 }, coil: { kg: 0.9, cm: 12, pw: -1.5 }, magnet: { kg: 0.6, cm: 10, pw: 0 },
  ring: { kg: 8, cm: 0, pw: 0 }, strut: { kg: 3, cm: 60, pw: 0 }, joint: { kg: 4, cm: 0, pw: 0 }, foot: { kg: 2, cm: 0, pw: 0 }, deck: { kg: 25, cm: 0, pw: 0 }, torso: { kg: 20, cm: 0, pw: 0 }, head: { kg: 6, cm: 0, pw: 0 }, // frame parts: their weight anchors the stand
};
export const massLimit = (s) => (6 + 1.5 * slotsOf(s)) * (1 + 0.25 * (s.perks.heavy || 0)); // the frame's limit, kg
export const alloyOf = (s) => 1 - 0.08 * (s?.perks?.alloy || 0); // Light alloy: every module weighs less
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
export function physics(build, s) {
  const kgX = alloyOf(s);
  const chain = mainChain(build), onSpine = new Set(chain);
  // position of each spine module's centre along the spine, from the butt
  const at = new Map(); let x = 0;
  for (const i of chain) { const c = physOf(build[i].id, sizeOf(build[i])).cm; at.set(i, x + c / 2); x += c; }
  const length = x;
  const spineOf = (i) => { while (i >= 0 && !onSpine.has(i)) i = build[i].p; return i; };
  let mass = 0, moment = 0;
  build.forEach((m, i) => { const k = physOf(m.id, sizeOf(m)).kg * kgX, j = spineOf(i); mass += k; moment += k * (j >= 0 ? at.get(j) : 0); });
  const balance = mass && length ? clampN(moment / mass / length, 0, 1) : 0.5;
  // power: joints between each module and the head, along the tree
  const head = build.findIndex((m) => HEADS[m.id]);
  const up = (i) => { const out = []; while (i >= 0) { out.push(i); i = build[i].p; } return out; };
  const headPath = head >= 0 ? up(head) : [];
  const hops = (path, n) => path.slice(0, n).filter((k) => build[k].k !== "field").length; // field links carry charge without loss
  const joints = (i) => { const a = up(i), common = a.find((k) => headPath.includes(k)); return common === undefined ? hops(a, a.length) + hops(headPath, headPath.length) : hops(a, a.indexOf(common)) + hops(headPath, headPath.indexOf(common)); };
  let supply = s?._pw || 0, demand = 0; // a deck's reactor share arrives without loss
  build.forEach((m, i) => { const p = physOf(m.id, sizeOf(m)).pw; if (p > 0) supply += p * Math.pow(0.9, joints(i)); else demand -= p; });
  const net = supply - demand;
  // effects
  const tilt = balance - 0.5;
  const fx = {
    dmg: clampN(1 + 0.05 * (mass - 4), 0.85, 1.3) * (tilt > 0 ? 1 + 0.3 * tilt : 1),
    rate: clampN(1 - 0.03 * (mass - 4), s?._carry > 0 ? 1 : 0.8, 1.12) * (tilt < 0 ? 1 - 0.24 * tilt : 1) * (net > 0 ? 1 + Math.min(0.16, 0.04 * net) : 1),
    crit: tilt < 0 ? -0.06 * tilt : 0,
    pierce: clampN((length - 100) / 1000, 0, 0.15),
    mods: net < 0 ? Math.max(0.7, 1 + 0.06 * net) : 1, // how much of each module's bonus gets through
  };
  return { mass, length, balance, supply, demand, net, fx };
}

const bend = (x, knee, slope) => (x <= knee ? x : knee + (x - knee) * slope); // slower past the knee
const ease = (x, knee, top) => (x <= knee ? x : knee + (top - knee) * (1 - Math.exp(-(x - knee) / (top - knee)))); // towards a ceiling it never reaches
// Over the frame's mass limit the weapon still works, it just swings slower: −5% rate per kg over.
export const overweight = (s) => hasFrame(s.build) ? benchWeapons(s).reduce((a, w) => a + overweight(w.s), 0) : Math.max(0, s.build.reduce((a, m) => a + physOf(m.id, sizeOf(m)).kg, 0) * alloyOf(s) - massLimit(s) - (s._carry || 0));
// One weapon's numbers. On a frame, stats() calls this once per weapon with that weapon's view of
// the build and what the frame gives it: _carry (kg taken off), _pw (reactor power), _dmgLog (brace, reactor).
function weaponStats(s) {
  const hm = headOf(s), h = HEADS[hm ? hm.id : "blade"], L = hm ? hm.lvl : 0;
  const t = s.name, tv = (id) => (t && t.trait === id ? t.value / 100 : 0);
  const sum = { dmgP: 0, rateP: 0, crit: 0, critX: 0, pierce: 0, targets: 0, cleave: 0, scrapP: 0, taps: 0 };
  const ph = physics(s.build, s), fx = ph.fx, syn = synergies(s.build, s.perks.resonance ? 1.4 : 1), add = { rateM: 0, dmgM: 0, critX: 0, targets: 0, rateP: 0 };
  const mult = new Map();
  for (const x of syn) {
    for (const [i, k, f] of x.mods || []) { const m = mult.get(i) || {}; m[k] = (m[k] || 1) * f; mult.set(i, m); }
    for (const [k, v] of Object.entries(x.add || {})) add[k] += v;
  }
  const ev = evoShares(s), gr = 1 + GRAFT_BONUS * pl(s, "hedda");
  s.build.forEach((m, i) => {
    if (!PARTS[m.id]) return;
    const mm = mult.get(i) || {};
    // a rule shrinks a cost (a negative stat) by scaling it down, and grows a bonus by scaling it up
    const boost = milestoneMult(m.ms || 0) * ocMult(s, m.id); // milestones and overclocks grow the bonuses, never the costs
    const put = (id, share) => { for (const [k, x0] of Object.entries(partAt(id, m.lvl, sizeOf(m)))) {
      const x = id === "ballast" && k === "rateP" ? x0 * (1 - Math.min(1, ev.ballast || 0)) : x0; // a gimbal weight swings free
      sum[k] += share * x * (x > 0 && k !== "targets" ? boost : 1) * fx.mods * (k === "targets" || k === "taps" ? 1 : mm["*"] || 1) * (mm[k] || 1); // whole-number stats stay whole
    } };
    if (m.g && PARTS[m.g]) { put(m.id, gr); put(m.g, GRAFT_SHARE * gr); } else put(m.id, 1); // Hedda's graft: its second type at half
  });
  sum.rateP += add.rateP; sum.critX += add.critX; sum.targets += add.targets;
  const ox = ocExtras(s);
  sum.crit += ox.crit; sum.rateP += ox.rateP; sum.scrapP += ox.scrapP; sum.pierce += ox.pierce; sum.taps += ox.taps;
  const md = MODS[s.mod] || {}, twinN = s.patents?.twin || 0, senL = seniorityLog(s);
  const fu = fusionOf(s.build), h2m = fu ? headsOf(s.build)[1] : null;
  if (fu?.merge) for (const [k, v] of Object.entries(fu.merge)) sum[k] += v; // the second head joins the first
  // One head's strikes, with every module bonus. Soft caps, never walls: past a knee a stat
  // keeps growing, just more slowly, so pushing a build idea always pays off a little more.
  const strikes = (hm, h, extra = {}) => {
    const L = hm ? hm.lvl : 0, headBoost = hm ? milestoneMult(hm.ms || 0) * ocMult(s, hm.id) * SIZES[sizeOf(hm)].stat : 1; // a bigger head hits harder
    // Damage can pass 1e308, so its size is kept as a power of ten (dmgExp) and dmg is the rest:
    // the real figure is dmg × 10^dmgExp. Everything after this line multiplies dmg as usual.
    const dLog = Math.log10(h.dmg * (1 + 0.35 * L) * Math.max(0.2, 1 + sum.dmgP) * fx.dmg) + L * Math.log10(1.07) + Math.log10(headBoost)
      + senL.dmg + twinN * Math.log10(2) + s.grade * Math.log10(1.13) + (s._dmgLog || 0);
    const dmgExp = Math.floor(dLog);
    let dmg = Math.pow(10, dLog - dmgExp);
    let rate = h.rate * Math.max(0.2, 1 + sum.rateP) * fx.rate * (1 + add.rateM);
    dmg *= (1 + 0.1 * (s.perks.edge || 0)) * (1 + tv("heavy")) * (1 + (md.dmg || 0)) * (1 + 0.1 * (ev.ballast || 0));
    rate *= (1 + tv("quick")) * (1 + (md.rate || 0)) / (1 + 0.05 * overweight(s) * Math.max(0, 1 - (ev.flywheel || 0))); // a gyroscope carries the weight
    rate *= (1 + 0.15 * (ev.flywheel || 0)) * (1 + 0.1 * (ev.damped || 0));
    const rawCrit = h.crit + sum.crit + tv("keen") + fx.crit + (md.crit || 0) + (0.05 + 0.01 * Math.floor((s.wave || 0) / 20)) * (ev.standard || 0);
    const crit = ease(rawCrit, 0.75, 0.95);
    const critX = h.critX + bend(sum.critX, 3, 0.5) + 5 * Math.max(0, rawCrit - 0.75) * (ev.prism || 0); // a halo refractor turns spare crit chance into crit damage
    const pierce = ease(h.pierce + sum.pierce + tv("biting") + fx.pierce + (extra.pierce || 0) + 0.2 * (ev.long || 0), 0.9, 0.99);
    const targets = Math.floor(bend(h.targets + Math.floor(sum.targets) + (extra.targets || 0), 3, 0.5));
    const cleave = targets ? ease((h.targets ? h.cleave : 0) + sum.cleave + tv("sweeping") + (extra.cleave || 0), 0.8, 1) : 0;
    return { dmg, dmgExp, rate, crit, critX, pierce, targets, cleave, hz: hm ? SIZES[sizeOf(hm)].stat : 1 };
  };
  // scrap per foe, like damage: scrapX × 10^scrapExp
  const sLog = Math.log10((1 + sum.scrapP) * (1 + 0.1 * (s.perks.edge || 0)) * (1 + tv("greedy"))) + twinN * Math.log10(2) + senL.scrap, scrapExp = Math.floor(sLog), scrapX = Math.pow(10, sLog - scrapExp);
  const out = { ...strikes(hm, h), taps: 0.5 + sum.taps, scrapX, scrapExp, scrapSum: sum.scrapP,
    bounty: 1 + 0.5 * (s.perks.bounty || 0), sealP: 0.25 * (s.perks.seals || 0), warden: 1 + ox.warden };
  if (fu) out.fusion = fu.id;
  // evolved modules (and mastered types) add rules of their own
  if (ev.capacitor) out.pulse = { every: 12, power: 20 * ev.capacitor };
  if (ev.ratchet) out.every4 = 1 + 2 * ev.ratchet;
  const spray = [];
  if (ev.lens) spray.push({ n: 2, p: 0.4 * ev.lens });
  if (ev.coil) spray.push({ n: 2, p: 0.3 * ev.coil });
  if (spray.length) out.spray = spray;
  if (ev.magnet) out.wardenT = 4 * ev.magnet;
  if (ev.servo) out.cdX = 1 / (1 + 0.33 * ev.servo);
  if (ev.damped) out.calm = Math.min(1, ev.damped);
  const kc = carryOf(pl(s, "kestrel")); if (kc) out.carry = kc;
  const gh = ghostOf(s); if (gh) out.ghost = gh;
  if (fu?.id === "railspear") { // two forms, switched with Transform: no second stream, one or the other
    out.form = s.ab?.form === "rail" ? "rail" : "spear";
    if (out.form === "rail") { // the rails fold out round the tip and fire it: slow, charged, through the line
      const r = strikes(h2m, HEADS[h2m.id], { pierce: 0.5, targets: 4, cleave: 0.8 });
      Object.assign(out, r, { dmg: r.dmg * 3.6, rate: r.rate * 0.2, gun: true });
    } else { out.crit = ease(out.crit + 0.08, 0.75, 0.95); out.dmg *= 1.25; } // the folded rails stiffen the shaft
    return out;
  }
  if (fu && !fu.merge) { // the second head: its own stream of strikes
    const a = strikes(h2m, HEADS[h2m.id], fu.alt || {});
    a.dmg *= fu.eff;
    out.alt = { ...a, head: baseOf(h2m.id), warden: out.warden + (fu.warden || 0), critShot: !!fu.critShot, guardBreak: !!fu.guardBreak };
  }
  return out;
}

// How well a frame stands. Not a count of feet: three numbers, each set by different parts.
//   footprint  how far the centre of the weight sits inside the outline of the feet, leaning back
//              under a gun's recoil and forward with a blade's swing (spread the legs with struts,
//              turn the ring so a leg sits on the side it leans to)
//   load       each leg carries a share of the weight, most for the legs nearest its centre; a leg's
//              smallest strut or foot sets what it can carry (bigger struts and feet, not more legs)
//   footing    the feet's grip, which grows with the whole frame's weight, against the weapons'
//              recoil (guns kick harder than blades, and every head kicks harder as it levels;
//              bigger feet grip harder, and a heavier frame holds better)
// stance = footprint × load × footing. Fewer than three feet, or feet all on one side: no footprint.
// Sizes in cm, on the floor (x towards the foes, z across), matching the 3D layout.
// An actuator's strength: its size and its levels (a joint's rate is FRAME.joint.force per level, ×10^ in Grounded)
export const jointForce = (m) => SIZES[sizeOf(m)].stat * (1 + 0.04 * (m.lvl || 0));
export const STANCE = { hubR: 22, assist: 2.2, hip: 24, jointCarry: 0.25, groundF0: 2, groundCrit: 0.25, ringR: 24, ringHold: -13.5, strut: 60, splay: 24, pad: 14, deck: [110, 160], mountX: -0.12, mountZ: [0.16, -0.16, 0.47, -0.47],
  soft: 25, cap: 40, footCap: 60, grip: { S: 0.55, M: 0.7, L: 0.85, XL: 1 }, kick: 1, swing: 0.5, lean: 120, full: 0.5, from: 0.2, rate: 0.3 };
const legAngle = (m, k) => Math.PI / 2 + (+k.slice(3) - 1) * Math.PI * 2 / 3 + (m.r || 0) * Math.PI / 12; // a ring turns in 15° steps
export function stanceOf(s, W = weaponsOf(s.build)) {
  const b = s.build, root = b.findIndex((m) => m.p === -1 && FRAME[m.id]);
  const legStart = (m) => (m.id === "strut" || m.id === "joint") && !!b[m.p] && b[m.p].id !== "strut" && b[m.p].id !== "joint" && !!hubOf(b[m.p].id)?.legs?.includes(m.k);
  if (root < 0 && !b.some(legStart)) return null;
  const R = root >= 0 ? b[root] : null, sc = (m) => SIZES[sizeOf(m)].scale, kg = (m) => physOf(m.id, sizeOf(m)).kg, S = STANCE;
  const reach = S.strut * Math.sin(S.splay * Math.PI / 180);
  const legAt = (h, k) => {
    const H = b[h], at = hubAt(h);
    if (H.id === "ring") { const a = legAngle(H, k), r = S.ringR * sc(H); return { x: at.x + Math.cos(a) * r, z: at.z + Math.sin(a) * r, ox: Math.cos(a), oz: Math.sin(a) }; }
    if (H.id === "torso") { const sz = k === "leg1" ? 1 : -1; return { x: at.x, z: at.z + sz * S.hip * sc(H), ox: 0, oz: sz }; } // two hips side by side
    if (!FRAME[H.id]) { const n = +k.slice(3), sd = n % 2 ? 1 : -1, fo = n > 2 ? 0.55 : -0.55, l = Math.hypot(fo, 1); return { x: at.x + fo * S.hubR * sc(H), z: at.z + sd * S.hubR * sc(H), ox: fo / l, oz: sd / l }; } // a spine's hub: legs out of its sides, leg1/leg2 reaching back, leg3/leg4 forward
    if (k.startsWith("hip")) { const sz = k === "hip1" ? 1 : -1; return { x: at.x, z: at.z + sz * S.hip * sc(H), ox: 0, oz: sz }; } // the pelvis's own hips, side by side
    const n = +k.slice(3) - 1, sx = n < 2 ? 1 : -1, sz = n % 2 ? -1 : 1, [w, d] = S.deck, x = sx * 0.4 * w * sc(H), z = sz * 0.4 * d * sc(H), l = Math.hypot(x, z);
    return { x: at.x + x, z: at.z + z, ox: x / l, oz: z / l };
  };
  const feet = []; let force = 0;
  b.forEach((m, i) => {
    if (!legStart(m)) return;
    const at = legAt(m.p, m.k); let j = i, out = 0, cap = Infinity, frameKg = 0, boost = 1;
    for (let g = 0; j >= 0 && g < 50; g++) {
      const x = b[j]; frameKg += kg(x);
      if (x.id === "foot") { const pad = S.pad * sc(x); cap = Math.min(cap, S.footCap * SIZES[sizeOf(x)].kg) * boost; feet.push({ x: at.x + at.ox * out, z: at.z + at.oz * out, out, pad, cap, grip: S.grip[sizeOf(x)], leg: m.k }); break; }
      if (x.id === "joint") { const f = jointForce(x); boost += S.jointCarry * f; force += f; j = b.findIndex((c) => c.p === j && c.k === "end"); continue; } // an actuator: no length, but a stronger leg
      if (x.id !== "strut") break;
      out += reach * sc(x); cap = Math.min(cap, S.cap * SIZES[sizeOf(x)].kg);
      j = b.findIndex((c) => c.p === j && c.k === "end");
    }
  });
  // what the legs carry: every weapon at its centre of mass, and the ring or deck and anything on it
  let mass = 0, mx = 0, mz = 0, kick = 0, all = 0, push = 0;
  function holdAt(h) { // where a holder puts what it carries, on the floor plan
    const H = b[h];
    if (h === root) return H.id === "ring" ? { x: S.ringHold * sc(H), z: 0 } : H.id === "torso" ? { x: 0, z: 0 } : null;
    if (H.id === "torso" && b[H.p]?.id === "deck" && H.k === "waist") return { x: 0, z: 0 }; // the chest on the pelvis, over the hips
    if (H.id === "torso" && b[H.p]?.id === "deck") { const k = +H.k.slice(5) - 1; return { x: S.mountX * S.deck[0] * sc(b[H.p]), z: S.mountZ[k] * S.deck[1] * sc(b[H.p]) }; }
    if (H.id === "ring" && b[H.p]?.id === "deck") { const k = +b[h].k.slice(5) - 1; return { x: S.mountX * S.deck[0] * sc(b[H.p]) + S.ringHold * sc(H), z: S.mountZ[k] * S.deck[1] * sc(b[H.p]) }; }
    return null;
  }
  // where a hub stands on the floor plan: a frame hub by its mount, a weapon hub (a spine's flywheel) along its weapon
  function hubAt(h) {
    const H = b[h];
    if (FRAME[H.id]) return h === root ? { x: 0, z: 0 } : holdAt(h) || { x: 0, z: 0 };
    const chain = []; let j = h;
    while (j >= 0 && !FRAME[b[j].id]) { chain.push(j); j = b[j].p; }
    const anchor = j >= 0 ? holdAt(j) || { x: 0, z: 0 } : { x: 0, z: 0 };
    let x = 0; chain.reverse();
    for (const c of chain) { const cm = physOf(b[c].id, sizeOf(b[c])).cm; if (c === h) { x += cm / 2; break; } x += cm; }
    return { x: anchor.x + x, z: anchor.z };
  }
  const add = (k, x, z) => { mass += k; mx += k * x; mz += k * z; };
  b.forEach((m, i) => { if (FRAME[m.id]) { all += kg(m); if (m.id === "ring" || m.id === "deck") { const p = i === root ? { x: 0, z: 0 } : holdAt(i) || { x: 0, z: 0 }; add(kg(m), p.x - (i === root ? 0 : S.ringHold * sc(m)), p.z); } else if (m.id === "torso") { const p = i === root ? { x: 0, z: 0 } : holdAt(i) || { x: 0, z: 0 }; add(kg(m), p.x, p.z); } else if ((m.id === "strut" || m.id === "joint") && armOf(b, i) >= 0) { const p = holdAt(armOf(b, i)) || { x: 0, z: 0 }; add(kg(m), p.x, p.z); } } });
  for (const w of W) {
    const h = b[w.root].p, ph = physics(w.sub, s); all += ph.mass;
    const ta = h >= 0 ? armOf(b, h) : -1; // an arm's weapon hangs about where its torso stands
    let p = ta >= 0 ? holdAt(ta) : h >= 0 ? holdAt(h) : null;
    if (!p && h >= 0 && b[h].id === "deck") { const k = +b[w.root].k.slice(5) - 1; p = { x: S.mountX * S.deck[0] * sc(b[h]), z: (S.mountZ[k] || 0) * S.deck[1] * sc(b[h]) }; }
    p ||= { x: 0, z: 0 };
    add(ph.mass, p.x + ph.balance * ph.length, p.z);
    const hd = w.head != null ? b[w.head] : null;
    const gun = hd && baseOf(hd.id) === "barrel";
    kick += ph.mass * (gun ? S.kick : S.swing) * (1 + 0.5 * Math.log10(1 + (hd?.lvl || 0))); // harder as the head levels
    push += ph.mass * (gun ? -S.kick : S.swing); // guns kick back, blades swing through forward
  }
  const com = mass ? { x: mx / mass + (all ? S.lean * push / all : 0), z: mz / mass } : { x: 0, z: 0 }; // where the weight leans while it fights
  // footprint: the centre's distance inside the outline of the feet (a convex hull), pads included
  let margin = -Infinity, hull = [];
  if (feet.length >= 3) {
    const P = feet.map((f) => [f.x, f.z]).sort((a, c) => a[0] - c[0] || a[1] - c[1]), cr = (o, a, c) => (a[0] - o[0]) * (c[1] - o[1]) - (a[1] - o[1]) * (c[0] - o[0]);
    const lo = [], hi = [];
    for (const p of P) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of P.slice().reverse()) { while (hi.length >= 2 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    hull = lo.slice(0, -1).concat(hi.slice(0, -1)); const pad = feet.reduce((a, f) => a + f.pad, 0) / feet.length;
    if (hull.length >= 3) {
      margin = Infinity;
      for (let i = 0; i < hull.length; i++) { const a = hull[i], c = hull[(i + 1) % hull.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; margin = Math.min(margin, cr(a, c, [com.x, com.z]) / L); }
      margin += pad;
    }
  }
  if (feet.length === 2) { // a biped: the line between its feet. Balance assist (gyro-held body, feet that shuffle) widens what counts as standing.
    const pad = feet.reduce((q, f) => q + f.pad, 0) / 2 * S.assist, lx = (feet[0].x + feet[1].x) / 2, zs = feet.map((f) => f.z), over = Math.max(0, Math.min(...zs) - com.z, com.z - Math.max(...zs));
    margin = pad - Math.hypot(com.x - lx, over);
  }
  const footprint = margin > 0 ? margin / (margin + S.soft) : 0;
  // load: shares by nearness to the centre; the most overloaded leg sets it
  let load = feet.length ? 1 : 0;
  if (feet.length) {
    const wt = feet.map((f) => 1 / (Math.hypot(f.x - com.x, f.z - com.z) + 20)), tw = wt.reduce((a, c) => a + c, 0); // everything above the feet
    feet.forEach((f, i) => { f.share = (all * wt[i]) / tw; load = Math.min(load, f.cap / f.share); });
  }
  const grip = feet.length ? feet.reduce((a, f) => a + f.grip, 0) / feet.length : 0, footing = kick ? Math.min(1, (grip * all) / kick) : 1;
  const stance = footprint * Math.min(1, load) * footing;
  const braced = clampN((stance - S.from) / (S.full - S.from), 0, 1);
  const reachMean = feet.length ? feet.reduce((a, f) => a + f.out, 0) / feet.length : 0;
  return { root: R?.id || "spine", feet, hull, com, mass: all, margin, footprint, load: Math.min(1, load), footing, stance, braced, kick, force, reach: reachMean, gripMean: grip };
}
// What the frame gives each weapon: the stand under its ring or deck carries its weight, a steady
// stand braces it, and each deck's reactor feeds every weapon on the frame.
export function frameOf(s, W = weaponsOf(s.build)) {
  const b = s.build, st = stanceOf(s, W);
  // a part's levels grow its effect like a head's: ×10^(rate·size·level), with milestones and overclocks on top
  const grow = (m, rate) => rate * SIZES[sizeOf(m)].stat * m.lvl + Math.log10(milestoneMult(m.ms || 0) * ocMult(s, m.id));
  let pw = 0, react = 0, gl = 0;
  for (const m of b) if (m.id === "deck") { pw += FRAME.deck.pw * SIZES[sizeOf(m)].stat; react += grow(m, FRAME.deck.reactor); }
  else if (m.id === "torso") { pw += FRAME.torso.pw * SIZES[sizeOf(m)].stat; react += grow(m, FRAME.torso.reactor); } // the torso's reactor adds to the deck's
  else if (m.id === "joint" && armOf(b, b.indexOf(m)) < 0) gl += grow(m, FRAME.joint.force); // every actuator's levels, as a power of ten of crit damage
  // Grounded (stage 3): a steady stand with strong legs steadies every shot: more crits, and each crit hits much harder.
  // It scales with how well the stand holds (stance) and how much the actuators add up to, so more legs alone don't pay.
  let ground = st ? clampN(st.stance, 0, 1) * (st.force / (st.force + STANCE.groundF0)) : 0;
  // Head (stage 5): more targets and crit for every weapon, and levels that pay. Walking: long strong legs on small feet stride; a stride carries overkill on into the next waves and costs steadiness.
  const hd = b.find((m) => m.id === "head"), hz = hd ? SIZES[sizeOf(hd)].stat : 0;
  const sight = hd ? { targets: Math.round(hz / 2.2), crit: Math.min(0.4, 0.1 + 0.001 * hd.lvl * hz) } : null;
  const inArm = (m) => armOf(b, b.indexOf(m)) >= 0, legJ = b.some((m) => m.id === "joint" && !inArm(m));
  const walk = st && legJ ? clampN(st.reach / (STANCE.strut * 2), 0, 1) * (st.force / (st.force + STANCE.groundF0)) * (1.3 - 0.6 * (st.gripMean || 0)) : 0;
  const full = !!(hd && b.some((m) => m.id === "deck") && b.some((m) => m.id === "torso") && b.some((m) => m.id === "joint" && inArm(m)) && legJ); // a complete frame
  if (hd) react += grow(hd, FRAME.head.sight) + (full ? FULL_LOG : 0);
  ground *= 1 - WALK_COST * walk;
  return W.map((w) => {
    let h = b[w.root].p; const ta = h >= 0 ? armOf(b, h) : -1, lj = ta >= 0 && limbJoint(b, h); if (ta >= 0) h = ta; // an arm's weapon is held by its torso
    const H = h >= 0 ? b[h] : null, out = { arm: lj,  carry: 0, dmgLog: react, pw: W.length ? pw / W.length : 0, stance: st, brace: 0, braced: false, rateX: 1, ground, groundLog: ground * gl, sight, walk, full };
    if (!st || (!H && !st.feet.length)) return out;
    const Hb = H || b[w.root]; // a spine body stands on its own legs: it is its own holder
    out.brace = st.braced; out.braced = st.braced >= 1; // the whole frame's stance holds every weapon on it
    out.carry = (FRAME[Hb.id]?.carry ?? 6) * SIZES[sizeOf(Hb)].kg * st.braced; // a deck mount carries a little; a ring carries more
    out.rateX = 1 + STANCE.rate * st.stance; // recoil into the stand, back out as rate
    if (Hb.id === "ring" && st.braced > 0) out.dmgLog += st.braced * grow(Hb, FRAME.ring.brace);
    if (false && Hb.id === "ring" && st.braced > 0) out.dmgLog += st.braced * grow(H, FRAME.ring.brace);
    return out;
  });
}
// Each weapon on a frame as the bench shows it: its own view of the build (w.s, with what the frame
// gives it), where it stands (w.fr) and its real indices (w.idx).
export function benchWeapons(s) {
  const W = weaponsOf(s.build), fr = frameOf(s, W);
  return W.map((w, k) => ({ ...w, fr: fr[k], s: { ...s, build: w.sub, _carry: fr[k].carry, _pw: fr[k].pw, _dmgLog: fr[k].dmgLog } }));
}
// The numbers fights use. A hand weapon: its own. On a frame, each weapon with a head fires its own
// stream: the first one's numbers come back as usual, the rest in .streams, each like a weapon of its own.
export function stats(s) {
  if (!hasFrame(s.build)) return weaponStats(s);
  const W = weaponsOf(s.build), fr = frameOf(s, W);
  const outs = W.map((w, k) => {
    const o = weaponStats({ ...s, build: w.sub, _carry: fr[k].carry, _pw: fr[k].pw, _dmgLog: fr[k].dmgLog });
    o.brace = fr[k].brace; o.braced = fr[k].braced; o.rate *= fr[k].rateX;
    if (fr[k].walk > 0) o.carry = Math.min(0.95, (o.carry || 0) + WALK_CARRY * fr[k].walk); // a stride carries overkill on
    if (fr[k].arm) { o.arm = true; o.targets = Math.max(o.targets, ARM.targets); o.cleave = Math.max(o.cleave, ARM.cleave); if (o.alt) o.alt.arm = true; } // an arm swings through the line
    if (fr[k].sight) for (const w of o.alt ? [o, o.alt] : [o]) { w.targets += fr[k].sight.targets; if (fr[k].sight.targets) w.cleave = Math.max(w.cleave, 0.4); w.crit = w.crit + (1 - w.crit) * fr[k].sight.crit; w.sight = true; } // the head
    if (o.alt) { o.alt.brace = o.brace; o.alt.braced = o.braced; o.alt.rate *= fr[k].rateX; }
    if (fr[k].ground > 0) for (const w of o.alt ? [o, o.alt] : [o]) { w.crit = w.crit + (1 - w.crit) * STANCE.groundCrit * fr[k].ground; w.critLog = (w.critLog || 0) + fr[k].groundLog; w.ground = fr[k].ground; } // Grounded
    return o;
  });
  const armed = W.map((_, k) => k).filter((k) => W[k].head != null);
  if (!armed.length) return outs[0] || weaponStats({ ...s, build: [] });
  const main = outs[armed[0]];
  main.streams = armed.slice(1).map((k, j) => { const o = outs[k]; o.stream = o.sid = j + 1; if (o.alt) o.alt.sid = j + 1; return o; });
  const tot = outs.reduce((a, o) => a + (o.scrapSum || 0), 0), sLog = Math.log10(main.scrapX) + main.scrapExp + Math.log10((1 + tot) / (1 + (main.scrapSum || 0))); // magnets on any weapon count
  main.scrapExp = Math.floor(sLog); main.scrapX = Math.pow(10, sLog - main.scrapExp);
  main.frame = fr[armed[0]];
  return main;
}

// ---------- monsters ----------
export const FOES = {
  crawler: { label: "Crawler", hp: 1,   armour: .1,  scrap: 1,   r: 17 },
  shell:   { label: "Shell",   hp: 1.7, armour: 1.2, scrap: 1.6, r: 21 },
  mite:    { label: "Mite",    hp: .38, armour: 0,   scrap: .45, r: 10 },
  warden:  { label: "Warden",  hp: 14,  armour: 1.4, scrap: 12,  r: 40 },
  // from wave 15: a brute soaks damage but wears no plate; a bulwark's guard
  // turns aside its first few blows whole, so fast weapons get through first.
  brute:   { label: "Brute",   hp: 4.2, armour: 0,   scrap: 3.2, r: 30 },
  bulwark: { label: "Bulwark", hp: 1.2, armour: .5,  scrap: 2,   r: 24, guard: 4 },
};
// Past each stage's mark the foes ask for what that stage's parts give. A hit that doesn't answer the
// trait loses a share that grows with the square of the waves past the mark (`per`: log10 per wave²),
// so it starts gentle and soon outruns anything levels and Patents can buy. It stays soft: nothing is
// refused, the hits just shrink (2 waves past: −21%, 10 waves: ×1/316, 40 waves: ×10^-40).
// Stage 1, Heavy: only a braced weapon (on a frame that stands well, stanceOf) hits at full weight.
// Stage 2, Cover: swarms shield each other; only crossfire (another weapon hit the same foe in the last second) breaks it.
export const FOE_TRAITS = [
  { at: STAGE_AT[0], id: "heavy", label: "Heavy foes", per: 0.025, answer: "Braced" },
  { at: STAGE_AT[1], id: "cover", label: "Swarms in cover", per: 0.025, answer: "Crossfire" },
  { at: STAGE_AT[2], id: "plate", label: "Plated foes", per: 0.025, answer: "An XL head, or Grounded" },
  { at: STAGE_AT[3], id: "shield", label: "Shielded foes", per: 0.025, answer: "An arm's blow, or Stagger" },
  { at: STAGE_AT[4], id: "siege", label: "Siege walkers", per: 0.025, answer: "A head, and crits" },
];
export const traitLog = (k, n) => { const T = FOE_TRAITS[k]; return T && n > T.at ? T.per * (n - T.at) ** 2 : 0; };
export const hpAt = (n) => 8 * Math.pow(1.19, n - 1);
// In a fight, foes' health, armour and scrap are counted in units of the wave's own scale
// (10^hpLog, 10^scrapLog), so a wave past 4,000 never needs a number above 1e308.
export const hpLog = (n) => Math.log10(8) + (n - 1) * Math.log10(1.19);
// Past wave 100 scrap per foe climbs faster (fully by 500), so the scrap a deep wave pays, spent on
// levels, keeps most of the pace with foe health. The climb is then mostly bought, and what a close
// gives (Seniority) sets where the buying runs out, rather than carrying the weapon by itself.
export const SCRAP_DEEP = { from: 100, full: 500, extra: 0.04 }; // extra log10 per wave once full
const deepScrap = (n) => { const { from, full, extra } = SCRAP_DEEP, k = full - from;
  return n <= from ? 0 : n <= full ? extra * (n - from) ** 2 / (2 * k) : extra * (k / 2 + n - full); };
export const scrapLog = (n) => Math.log10(0.6) + (n - 1) * Math.log10(1.1) + deepScrap(n);
export const armourAt = (n) => 0.06 * hpAt(n);
export const scrapAt = (n) => 0.6 * Math.pow(1.1, n - 1);
export const isBoss = (n) => n % 5 === 0;
export const timeFor = (n) => (isBoss(n) ? (n % 25 === 0 ? 40 : 30) : 24);

// Deterministic per wave, so a wave you fall back to looks the same.
function rng(seed) { let x = seed * 2654435761 >>> 0 || 1; return () => ((x ^= x << 13, x ^= x >>> 17, x ^= x << 5) >>> 0) / 4294967296; }

// Past stage 2's mark (wave 2,500) swarms come: twice the foes, each with 60% of the health and scrap.
export const SWARM = { from: STAGE_AT[1], count: 2, hp: 0.6 };
export function waveFoes(n) {
  if (isBoss(n)) return [{ type: "warden" }, { type: "crawler" }, { type: "crawler" }];
  const r = rng(n), count = Math.min(14, 6 + Math.floor(n / 4)) * (n > SWARM.from ? SWARM.count : 1), out = [];
  const shellP = Math.min(.45, .05 + n * .012), swarmP = n > 3 ? .2 : 0;
  const bruteP = n >= 15 ? Math.min(.12, .03 + (n - 15) * .002) : 0, guardP = n >= 20 ? Math.min(.12, .03 + (n - 20) * .002) : 0;
  while (out.length < count) {
    const q = r(), q2 = r();
    if (q2 < bruteP) out.push({ type: "brute" });
    else if (q2 < bruteP + guardP) out.push({ type: "bulwark" });
    else if (q < shellP) out.push({ type: "shell" });
    else if (q < shellP + swarmP) out.push({ type: "mite" }, { type: "mite" }, { type: "mite" });
    else out.push({ type: "crawler" });
  }
  return out;
}

export function spawn(n) { // in wave units: health 1 = hpAt(n), scrap 1 = scrapAt(n)
  return waveFoes(n).map((f) => {
    const F = FOES[f.type], hard = f.type === "warden" && isMilestoneWarden(n), sw = n > SWARM.from && f.type !== "warden" ? SWARM.hp : 1, hp = F.hp * (hard ? 2.2 : 1) * sw;
    return { type: f.type, hp, max: hp, armour: 0.06 * F.armour * (hard ? 1.4 : 1), scrap: F.scrap * (hard ? 2 : 1) * sw, guard: F.guard || 0, hard };
  });
}

// Damage one hit does to a foe, after armour.
export const hitOn = (dmg, foe, pierce) => Math.max(dmg * 0.12, dmg - foe.armour * (1 - pierce));

// ---------- combat ----------
// One wave in progress. The page calls step() every frame; offline progress and the
// "clear time" readout run the same rules faster, with a seeded random source.
// `o` (from fightOpts) carries what the workshop changes about a wave: Pacts, Rush waves, a lodestone.
export function newFight(n, o = {}) {
  const rush = !!o.rush && isRush(n);
  const foes = rush ? [].concat(spawn(n), spawn(n), spawn(n)) : spawn(n);
  const t = timeFor(n) * (o.time || 1) * (rush ? 1.25 : 1) + (rush ? o.rush : 0) + (isBoss(n) ? o.wardenT || 0 : 0);
  return { n, foes, t, cd: 0.4, gained: B0(), events: [], rush, hits: 0, hl: hpLog(n) + Math.log10(o.hp || 1), sl: scrapLog(n), heavy: traitLog(0, n), cover: traitLog(1, n), plate: traitLog(2, n), shield: traitLog(3, n), siege: traitLog(4, n) };
}
export function fightOpts(s, st) {
  return { hp: s.pacts?.hard ? PACT_HP : 1, time: s.pacts?.swift ? PACT_TIME : 1, rush: pl(s, "ludo") ? 1 + pl(s, "ludo") : 0, wardenT: st?.wardenT || 0 };
}

function killFoe(f, st, rand, i) {
  const foe = f.foes[i];
  f.foes.splice(i, 1);
  const bounty = foe.type === "warden" ? st.bounty || 1 : 1; // Warden bounty
  const got = Big.fromLog(Math.log10(foe.scrap * st.scrapX * bounty) + (st.scrapExp || 0) + (f.sl || 0));
  f.gained = Big.of(f.gained || 0).add(got);
  if (!f.quiet) f.events.push({ k: "kill", foe, scrap: got });
  if (foe.type === "warden" && st.sealP && rand() < st.sealP) f.events.push({ k: "seal" }); // Warden seals
}
// Kestrel: what a kill had left over runs on into the next foe, and on down the line.
// When it outlives the whole wave, the rest is kept as a surge (log10, in absolute health)
// that breaks over the next wave as it starts, and can clear wave after wave on its own.
function runOn(f, st, rand, spill, alt = false) {
  while (spill > 0 && f.foes.length) {
    const nx = f.foes[0];
    nx.hp -= spill;
    !f.quiet && f.events.push({ k: "hit", foe: nx, dealt: spill, crit: false, main: false, alt, carry: true });
    spill = nx.hp <= 0 ? -nx.hp * st.carry : 0;
    if (nx.hp <= 0) killFoe(f, st, rand, 0);
  }
  if (spill > 0 && isFinite(spill)) {
    const lg = Math.log10(spill) + (f.hl || 0);
    f.surge = f.surge == null ? lg : Math.max(f.surge, lg) + Math.log10(1 + Math.pow(10, -Math.abs(f.surge - lg)));
  }
}
// Let a surge carried from the last wave break over this one. Returns "won" if it cleared it.
export function applySurge(f, st, surge, rand = Math.random) {
  if (surge == null || !st.carry || !f.foes.length) return null;
  f.events.push({ k: "surge", log: surge });
  runOn(f, st, rand, Math.pow(10, Math.min(300, surge - (f.hl || 0))));
  if (f.foes.length) return null;
  f.swept = true;
  return "won";
}

// `w` is the head striking: the stats themselves, or st.alt for a hybrid's second head.
// On a frame, `w` can also be another weapon's stream (w.stream), which brings its own extras.
export const CROSSFIRE = 0.25; // each other weapon that hit a foe in the last second: +25% on it
function strike(f, st, rand, power = 1, w = st) {
  const front = f.foes[0];
  if (!front) return;
  const alt = w !== st && !w.stream, crit = rand() < w.crit, sid = w.sid || 0;
  if (!alt && w.every4) { const c = sid ? ((f.hs ||= [])[sid] = (f.hs[sid] || 0) + 1) : ++f.hits; if (c % 4 === 0) power *= w.every4; } // an escapement: every 4th strike lands hard
  let n = 0; // Crossfire: weapons that hit the same foe open it up for each other
  if (st.streams?.length) {
    const by = (front.by ||= {}), now = f.el || 0; by[sid] = now;
    for (const k in by) if (+k !== sid && now - by[k] <= 1) n++;
    power *= 1 + CROSSFIRE * n;
  }
  const arm = !!(w.arm || (alt && st.arm)), now = f.el || 0, stag = front.stag != null && now - front.stag <= 1; // Stagger: an arm's blow opens the foe for the guns
  if (arm) front.stag = now; else if (stag) power *= 1 + ARM.stagger;
  const siegeCut = f.siege ? f.siege * (1 - siegeAnswer(crit, w.sight ?? st.sight)) : 0; // a head and a crit are the two ways through armour this big
  const cut = siegeCut + (f.shield ? f.shield * (1 - shieldAnswer(w.targets * w.cleave, arm, stag)) : 0) + (f.heavy ? f.heavy * (1 - ((alt ? st.brace : w.brace) || 0)) : 0) + (f.cover && !n ? f.cover : 0) + (f.plate ? f.plate * (1 - plateAnswer(w.hz ?? st.hz, w.ground ?? st.ground)) : 0); // foe traits past the marks: a shaky stand braces only partly
  const dmg = Math.min(1e300, w.dmg * power * (crit ? w.critX : 1) * Math.pow(10, (w.dmgExp || 0) + (crit ? w.critLog || 0 : 0) - (f.hl || 0) - cut)); // Grounded's crit damage is a power of ten (critLog), so it can't overflow // in this wave's units
  const hit = (foe, d, main) => {
    if (foe.guard > 0) { foe.guard = alt && w.guardBreak ? 0 : foe.guard - 1; !f.quiet && f.events.push({ k: "hit", foe, dealt: 0, crit: false, main, guarded: true, alt }); return; } // the guard takes it
    const dealt = hitOn(foe.type === "warden" ? d * (w.warden || 1) : d, foe, w.pierce);
    foe.hp -= dealt;
    if (!f.quiet) f.events.push({ k: "hit", foe, dealt, crit: crit && main, main, alt, ghost: !!w.ghost, stream: sid });
  };
  hit(front, dmg, true);
  for (let i = 1; i <= w.targets && i < f.foes.length; i++) hit(f.foes[i], dmg * w.cleave, false);
  if (!alt) for (const c of w.spray || []) for (let i = 1; i <= c.n && i < f.foes.length; i++) hit(f.foes[i], dmg * c.p, false); // prism array, arc coil
  let spill = 0;
  for (let i = f.foes.length - 1; i >= 0; i--) if (f.foes[i].hp <= 0) { spill += -f.foes[i].hp * (st.carry || 0); killFoe(f, st, rand, i); }
  runOn(f, st, rand, spill, alt);
  if (!alt && (w.alt?.allShot || (crit && w.alt?.critShot))) strike(f, st, rand, 1, w.alt); // Gunblade: a crit cut (or any, overheated) fires a shot at once
}

// Plated foes (stage 3): small hits glance off. Two things answer it, and either one is enough in part: a bigger head
// (an M head not at all, an L head about half, an XL head in full) or a Grounded stand (in full from 50%), whose steady, well-aimed hits punch through.
export const plateAnswer = (hz, ground = 0) => 1 - (1 - clampN(Math.log(Math.max(1, hz || 1)) / Math.log(SIZES.XL.stat), 0, 1)) * (1 - clampN((ground || 0) / 0.5, 0, 1));
// Shielded foes (stage 4): a shield breaks under an arm's blow, and stays broken a second for every stream (Stagger). Cleave alone opens it only a little.
export const shieldAnswer = (reach, arm, stag) => arm || stag ? 1 : ARM.shieldCleave * clampN(reach || 0, 0, 1);
// Siege walkers (stage 5): a crit takes half the armour off, a head the other half.
export const siegeAnswer = (crit, sight) => (crit ? 0.5 : 0) + (sight ? 0.5 : 0);
export const STRIKE_CAP = 60;
// Advance a fight. Returns "won", "lost" or null while it runs.
export function step(f, st, dt, rand = Math.random) {
  if (!f.foes.length) return "won";
  f.t -= dt; f.cd -= dt;
  // Past STRIKE_CAP strikes a second, strikes are grouped: fewer, each carrying several hits' damage.
  // The same damage per second, without thousands of strikes a frame at very high rates.
  const per = (w) => Math.max(1, w.rate / STRIKE_CAP);
  while (f.cd <= 0 && f.foes.length) { strike(f, st, rand, per(st)); f.cd += per(st) / st.rate; }
  if (st.alt) { f.cd2 = (f.cd2 ?? 0.25) - dt; while (f.cd2 <= 0 && f.foes.length) { strike(f, st, rand, per(st.alt), st.alt); f.cd2 += per(st.alt) / st.alt.rate; } }
  if (st.ghost) { f.cd3 = (f.cd3 ?? 0.6) - dt; while (f.cd3 <= 0 && f.foes.length) { strike(f, st, rand, 1, st.ghost); f.cd3 += 1 / st.ghost.rate; } } // Ottilie's echo
  if (st.pulse) { f.pt = (f.pt ?? st.pulse.every) - dt; if (f.pt <= 0 && f.foes.length) { strike(f, st, rand, st.pulse.power); f.pt += st.pulse.every; f.events.push({ k: "pulse" }); } } // a cell bank lets go
  (st.streams || []).forEach((w, j) => { // the other weapons on a frame, each on its own clock
    const c = (f.cs ||= []), c2 = (f.cs2 ||= []), pt = (f.pts ||= []);
    c[j] = (c[j] ?? 0.12 + 0.09 * j) - dt;
    while (c[j] <= 0 && f.foes.length) { strike(f, st, rand, per(w), w); c[j] += per(w) / w.rate; }
    if (w.alt) { c2[j] = (c2[j] ?? 0.25) - dt; while (c2[j] <= 0 && f.foes.length) { strike(f, st, rand, per(w.alt), w.alt); c2[j] += per(w.alt) / w.alt.rate; } }
    if (w.pulse) { pt[j] = (pt[j] ?? w.pulse.every) - dt; if (pt[j] <= 0 && f.foes.length) { strike(f, st, rand, w.pulse.power, w); pt[j] += w.pulse.every; f.events.push({ k: "pulse", stream: j + 1 }); } }
  });
  f.el = (f.el || 0) + dt;
  if (!f.foes.length) return "won";
  return f.t <= 0 ? "lost" : null;
}

// A tap on the arena: an extra strike of `taps` power (Servo grips raise it).
export const tap = (f, st, rand = Math.random) => strike(f, st, rand, st.taps);

// Seconds the weapon needs for wave n with no tapping, or Infinity if it stalls.
export function clearTime(s, n, st = stats(s)) {
  const f = newFight(n, fightOpts(s, st)), rand = rng(n * 7 + 1), dt = 0.05;
  let el = 0;
  for (;;) {
    const r = step(f, st, dt, rand); el += dt; f.events.length = 0;
    if (r === "won") return el;
    if (r === "lost") return Infinity;
  }
}

// Offline progress: farm the current wave for `secs` at 60% efficiency.
export function offline(s, secs) {
  const shift = s.perks.shift || 0; // Long shift: a longer cap, a better rate
  secs = Math.min(secs, (8 + 4 * shift) * 3600);
  if (secs < 30 || s.phase !== "fight") return null;
  if (s.pacts?.dark) return { secs, waves: 0, scrap: 0, dark: true }; // the Lights out pact
  const st = liveStats({ ...s, idle: true, ab: null }, stats(s)), n = s.wave, ct = clearTime(s, n, st), o = fightOpts(s, st);
  if (!(ct < newFight(n, o).t)) return { secs, waves: 0, scrap: 0 };
  const waves = Math.floor((secs * offlineRate(s)) / (ct + 1.5));
  const foes = newFight(n, o).foes, total = waves ? Big.fromLog(Math.log10(waves * foes.reduce((a, f) => a + f.scrap, 0) * st.scrapX) + (st.scrapExp || 0) + scrapLog(n)) : B0();
  s.scrap = scrapOf(s).add(total);
  s.kills += waves * foes.length;
  const ups = clearedWaves(s, waves);
  return { secs, waves, scrap: total.floor(), ups };
}

export const marksFor = (best) => (best < RETIRE_WAVE ? 0 : Math.floor(Math.pow(best - RETIRE_WAVE + 6, 1.3) / 6) + 1);

export function retire(s) {
  const gain = marksFor(s.best);
  if (!gain) return 0;
  const h = headOf(s), st = stats(s);
  s.rack.unshift({ name: s.name?.name || "Unnamed", kind: h ? HEADS[h.id].kind : "", parts: s.build.map((m) => m.id), build: s.build.map((m) => ({ id: m.id, p: m.p, k: m.k, r: m.r, lvl: m.lvl, z: m.z })),
    grade: s.peak, best: s.best, at: Date.now(), dmg: st.dmg, dmgExp: st.dmgExp, rate: st.rate, crit: st.crit, critX: st.critX }); // its numbers, for Ottilie's echo
  s.rack = s.rack.slice(0, 24);
  s.marks += gain; s.marksEver = (s.marksEver || 0) + gain;
  newRun(s);
  return gain;
}

export function buyPerk(s, id) {
  const P = TREE[id], n = rk(s, id);
  if (!P || n >= P.max || s.marks < P.cost(n) || !nodeOpen(s, id)) return false;
  s.marks -= P.cost(n); s.perks[id] = n + 1;
  if (s.phase === "build") { // a node bought at the workbench counts for this weapon too
    if (id === "points") s.points += 3;
    if (id === "start") for (const m of s.build) m.lvl = Math.max(m.lvl, 2 * s.perks.start);
    if (id === "masterwork") s.grade = s.peak = Math.max(s.grade, 3);
  }
  return true;
}
// Free respec at the workbench, before anything is fitted: every mark comes back.
export function respec(s) {
  if (s.phase !== "build" || s.build.length) return false;
  s.marks += spentOn(s);
  for (const id in TREE) s.perks[id] = 0;
  newRun(s);
  return true;
}

// ---------- Patents: closing the workshop ----------
// A deeper reset above retiring, and the game's long loop. Closing pays Patents for the
// furthest wave this workshop reached; then marks, the tree, seals and overclocks are wiped.
// Retired weapons stay on the rack. Every Patent ever earned makes all later weapons stronger
// (SENIOR), whether or not it is spent, so each close should carry the player past their old
// record, and a few closes make today's furthest wave easy. Spent Patents buy upgrades on top.
export const patentsFor = (wave) => (wave < RETIRE_WAVE ? 0 : Math.floor(Math.pow(wave / RETIRE_WAVE, 1.3)));
// Charter: every close makes the next ones pay more Patents for the same wave, the first most of all.
export const CHARTER = { first: 1, each: 0.35 };
export const charterMult = (s) => { const c = s.closes || 0; return c ? 1 + CHARTER.first + CHARTER.each * (c - 1) : 1; };
export const pendingPatents = (s) => { const w = Math.max(s.wsBest || 0, s.best || 0); return w < RETIRE_WAVE ? 0 : Math.floor(Math.pow(w / RETIRE_WAVE, 1.3) * pactMult(s) * charterMult(s)); };
// Seniority mostly multiplies SCRAP, which only turns into power when it is spent on levels, Marks
// and grades; its straight damage grows slowly (a power of the Patent count, not exponential).
// So a close lifts every later run a long way, but past the start of a run the weapon only gets
// further by being upgraded: idle strength alone never carries it past the record.
export const SENIOR = { dmgPow: 2, scrap: 2, scrapE: 0.85 }; // damage ×(1+P)^2; scrap ×2^(P^0.85)
// Seniority counts Patents ever earned only up to what buys every Patent upgrade and every Patron
// level (PATENT_ALL): past that, closing no longer makes weapons stronger, and the climb levels off.
export const PATENT_ALL = () => Object.values(PATENTS).reduce((a, P) => { let t = 0; for (let n = 0; n < P.max; n++) t += P.cost(n); return a + t; }, 0)
  + Object.keys(PATRONS).reduce((a, id) => { let t = 0; for (let n = 0; n < PATRON_MAX; n++) t += patronCost(id, n); return a + t; }, 0);
let patentAll = 0;
export const seniorityLog = (s) => { const P = Math.min(s.patentsEver || 0, patentAll ||= PATENT_ALL()); return { dmg: SENIOR.dmgPow * Math.log10(1 + P), scrap: Math.pow(P, SENIOR.scrapE) * Math.log10(SENIOR.scrap) }; };
export const seniority = (s) => { const L = seniorityLog(s); return { dmg: Math.pow(10, L.dmg), scrap: Math.pow(10, L.scrap) }; }; // for display; Infinity past 1e308
// The real damage as a Big, for display and for comparing two weapons.
export const dmgBig = (w) => Big.fromLog(Math.log10(w.dmg) + (w.dmgExp || 0));
export const dmgLog = (w) => Math.log10(w.dmg) + (w.dmgExp || 0);
// Every wave reached counts towards the run, the workshop and the all-time record.
export function noteWave(s) {
  if (s.wave > s.best) s.best = s.wave;
  s.wsBest = Math.max(s.wsBest || 0, s.best); s.bestEver = Math.max(s.bestEver || 0, s.best);
}
export const PATENTS = {
  twin:   { label: "Twin dies",     max: 12, cost: (n) => 3 * Math.pow(2, n), note: (n) => `×${Math.pow(2, n)} damage and scrap` },
  joint:  { label: "Standing joint", max: 3, cost: (n) => 8 + 8 * n,     note: (n) => `+${n} module slot${n === 1 ? "" : "s"}, kept through every close` },
  rework: { label: "Rework",        max: 1,  cost: () => 10,             note: () => "take a forged weapon back to the bench to rearrange it, for scrap" },
  start:  { label: "Running start", max: 3,  cost: (n) => 10 + 10 * n,   note: (n) => `weapons start at ${[0, 25, 40, 55][n]}% of your furthest wave, modules levelled to match` },
};
// Running start: a share of the furthest wave ever reached, and modules bought at a level that can fight there.
const START_SHARE = [0, 0.25, 0.4, 0.55];
export const startWave = (s) => Math.max(1, Math.floor((s.bestEver || 0) * START_SHARE[Math.min(3, s.patents?.start || 0)]));
// Modules start at the level the scrap from a few hundred foes at the start wave would buy.
export const startLevel = (s, id = "standard") => {
  if (!s.patents?.start) return 0;
  const [a, g] = upCurve(id), w = startWave(s);
  return Math.max(0, Math.floor((scrapLog(w) + seniorityLog(s).scrap + 2.5 - Math.log10(a)) / Math.log10(g)));
};
export function closeWorkshop(s) {
  const gain = pendingPatents(s);
  if (!gain) return 0;
  s.patentBank += gain; s.patentsTaken = (s.patentsTaken || 0) + gain; s.patentsEver = (s.patentsEver || 0) + gain; s.closes = (s.closes || 0) + 1;
  s.wsBest = 0;
  s.patentBank += s.patronSpent || 0; s.patronSpent = 0; s.patrons = {}; s.pacts = {}; // Patrons step back to be placed again; Pacts end with the workshop
  s.marks = 0; s.seals = 0; s.oc = {};   // overclocks go with the workshop; what each family does stays known
  for (const id in TREE) s.perks[id] = 0;
  newRun(s);
  return gain;
}
export function buyPatent(s, id) {
  const P = PATENTS[id], n = s.patents[id] || 0;
  if (!P || n >= P.max || s.patentBank < P.cost(n)) return false;
  s.patentBank -= P.cost(n); s.patents[id] = n + 1;
  if (id === "start" && s.phase === "build") { s.wave = s.best = Math.max(s.best, startWave(s)); for (const m of s.build) if (levels(m)) m.lvl = Math.max(m.lvl, startLevel(s, m.id)); }
  return true;
}
// Rework (a Patent): a forged weapon goes back to the bench. Levels stay with the
// modules; the grade stays; the run's wave stays. Costs a share of scrap.
export const reworkCost = (s) => scrapOf(s).mul(0.25).add(50).ceil();
export function rework(s) {
  if (!s.patents?.rework || s.phase !== "fight" || scrapOf(s).lt(reworkCost(s))) return false;
  s.scrap = scrapOf(s).sub(reworkCost(s)); s.phase = "build"; s.reworking = true;
  return true;
}

// ---------- Patrons ----------
// Backers of the workshop, bought with Patents. Each adds a rule to the game rather than a
// percentage; levels make the rule stronger. No caps: where a rule could break the game it
// bends past a knee instead. Every close hands back all Patents spent on them, to place again.
export const PATRONS = {
  ottilie: { name: "Ottilie Marr", trade: "Ghost-smith", rule: "Your last retired weapon comes back as a frosted echo and fights beside you.",
    per: (n) => `the echo hits for ${n * 5}% of that weapon's final damage` },
  kestrel: { name: "Kestrel Dunne", trade: "Breaker", rule: "Overkill carries: what a kill had left over hits the next foe, runs on down the wave, and breaks over the next wave when this one is gone.",
    per: (n) => `${Math.round(carryOf(n) * 100)}% of overkill carries` },
  bram:    { name: "Bram Kettle", trade: "Gambler", rule: "Enhance can hit a jackpot that skips the odds table.",
    per: (n) => `${(jackpotOf(n) * 100).toFixed(1)}% jackpot chance, +${jackpotJump(n)} grades` },
  isak:    { name: "Isak Wren", trade: "Echo-caller", rule: "Abilities echo: a second after one, it fires again, weaker. Lasting ones run on for longer.",
    per: (n) => `echo${echoes(n).length > 1 ? "es" : ""} at ${echoes(n).map((e) => Math.round(e * 100) + "%").join(", ")}` },
  morrow:  { name: "Morrow Pike", trade: "Pact-keeper", rule: "Before a workshop's first wave, sign Pacts that make it harder. Each one multiplies the Patents its close pays.",
    per: (n) => `each Pact +${Math.round(pactEach(n) * 100)}% Patents` },
  hedda:   { name: "Hedda Lark", trade: "Grafter", rule: "Graft a module so it is two types at once: it gives the second type's bonus at half, and counts as both for links and mastery.",
    per: (n) => `${graftsOf(n)} graft${graftsOf(n) > 1 ? "s" : ""}, grafted modules +${Math.round(GRAFT_BONUS * n * 100)}%` },
  ludo:    { name: "Ludo Venn", trade: "Clockmaker", rule: "Every wave ending in 8 is a Rush: three waves' worth of foes at once, and a scrap jackpot if you clear it.",
    per: (n) => `Rush pays ×${rushPay(n)} its scrap, timer +${1 + n} s` },
  oskar:   { name: "Oskar Brandt", trade: "Night watchman", rule: "Idle pays: time away runs closer to live speed, and after a minute with your hands off the weapon hits harder.", flat: true,
    per: (n) => `away at ${Math.round(offlineRateAt(n, 0) * 100)}% speed, idle damage +${n * 5}%` },
};
export const pl = (s, id) => s.patrons?.[id] || 0;
// Like outsiders: level n+1 costs 2(n+1) Patents (Oskar a flat 2), so a Patron's total grows with the square of its level.
export const PATRON_MAX = 25; // every Patron tops out, so Patents run out of things to buy
export const patronCost = (id, n) => (PATRONS[id].flat ? 2 : 2 * (n + 1));
export function buyPatron(s, id) {
  if (!PATRONS[id]) return false;
  const n = pl(s, id), c = patronCost(id, n);
  if (n >= PATRON_MAX || s.patentBank < c) return false;
  s.patentBank -= c; s.patronSpent = (s.patronSpent || 0) + c; (s.patrons ||= {})[id] = n + 1;
  return true;
}
export const carryOf = (n) => (n ? ease(0.1 * n, 0.7, 1) : 0);
export const jackpotOf = (n) => (n ? ease(0.01 * n, 0.1, 0.2) : 0);
export const jackpotJump = (n) => (n >= 10 ? 10 : 5);
export function echoes(n) { const out = []; let x = 0.1 * n; while (x > 0 && out.length < 3) { out.push(Math.min(1, x)); x = (x - 1) * 0.5; } return out; }
export const GRAFT_SHARE = 0.5, GRAFT_BONUS = 0.02;
export const graftsOf = (n) => (n ? 1 + Math.floor(n / 5) : 0);
export const rushPay = (n) => 2 + 0.5 * n;
export const isRush = (n) => n % 10 === 8;
export const offlineRateAt = (oskar, shift) => ease(0.6 + 0.05 * shift + 0.04 * oskar, 0.85, 1);
export const offlineRate = (s) => offlineRateAt(pl(s, "oskar"), s.perks?.shift || 0);
export const IDLE_AFTER = 60;
export const idleBoost = (s) => (s.idle && pl(s, "oskar") ? 1 + 0.05 * pl(s, "oskar") : 1);
export function ghostOf(s) { // Ottilie: the last weapon on the rack, as an echo
  const n = pl(s, "ottilie"), r = s.rack?.[0];
  if (!n || !r || !r.dmg) return null;
  return { dmg: r.dmg * 0.05 * n, dmgExp: r.dmgExp || 0, rate: Math.min(r.rate || 1, 8), crit: r.crit || 0, critX: r.critX || 2, pierce: 0.5, targets: 0, cleave: 0, warden: 1, ghost: true };
}
// Rush: a cleared Rush wave pays its scrap again, and more.
export const rushBonus = (s, f) => (f?.rush ? Big.of(f.gained).mul(rushPay(pl(s, "ludo")) - 1) : B0());
// A hit's damage in real figures, for the numbers floating over foes.
export const realDealt = (f, dealt) => Big.fromLog(Math.log10(dealt) + (f?.hl || 0));
// Pacts, signed with Morrow before a workshop's first wave; they end at the next close.
export const PACTS = {
  swift:  { label: "Swift foes",   note: "every wave timer is 30% shorter" },
  hard:   { label: "Hardened",     note: "foes have 60% more health" },
  narrow: { label: "Narrow frame", note: "two fewer module slots" },
  dark:   { label: "Lights out",   note: "nothing happens while you are away" },
};
export const PACT_TIME = 0.7, PACT_HP = 1.6;
export const pactEach = (n) => 0.2 + 0.05 * n;
export const pactsOpen = (s) => pl(s, "morrow") > 0 && !(s.wsBest > 0); // only before the workshop's first wave is cleared
export const pactMult = (s) => { const k = Object.values(s.pacts || {}).filter(Boolean).length; return k && pl(s, "morrow") ? Math.pow(1 + pactEach(pl(s, "morrow")), k) : 1; };
export function signPact(s, id, on = !s.pacts?.[id]) {
  if (!PACTS[id] || !pactsOpen(s)) return false;
  (s.pacts ||= {})[id] = !!on;
  return true;
}
// Hedda's grafts
export const graftCount = (s) => s.build.filter((m) => m.g).length;
export function graft(s, i, id) {
  const m = s.build[i];
  if (!m || !PARTS[m.id]) return false;
  if (!id) { delete m.g; return true; }
  if (!PARTS[id] || id === m.id || (!m.g && graftCount(s) >= graftsOf(pl(s, "hedda")))) return false;
  m.g = id; return true;
}

// ---------- evolution and mastery ----------
// A Mk V module that has fought for long enough can evolve into a rare variant, for the rest
// of the run. While an evolved module fights, its type gains mastery, and mastery is kept for
// good: each level gives every module of that type more of the variant's rule (20%, 36%, ...,
// never quite all of it), and makes the next evolution come sooner.
export const EVOLVE = {
  flywheel:  { label: "Gyroscope",      note: "+15% rate, and extra weight no longer slows the weapon" },
  lens:      { label: "Prism array",    note: "every strike splits: two more foes take 40% of it" },
  coil:      { label: "Arc coil",       note: "hits arc on to two more foes at 30%" },
  capacitor: { label: "Cell bank",      note: "stores charge and lets go a 20× pulse every 12 s" },
  ratchet:   { label: "Escapement",     note: "every 4th strike hits ×3" },
  ballast:   { label: "Gimbal weight",  note: "no rate cost, and +10% damage" },
  prism:     { label: "Halo refractor", note: "crit chance past 75% becomes crit damage, ×5" },
  magnet:    { label: "Lodestone",      note: "+4 s on warden timers" },
  standard:  { label: "Moulded grip",   note: "+5% crit chance, and 1% more every 20 waves" },
  long:      { label: "Pole haft",      note: "+20% pierce" },
  damped:    { label: "Gel core",       note: "+10% rate, and no recoil shake" },
  servo:     { label: "Servo hand",     note: "abilities recharge 25% faster" },
};
export const EVOLVE_AT = 100;
// Mastery points come only from new waves (past the run's best), not from farming or time away.
export const MASTERY_BASE = 500, MASTERY_GROW = 1.6;
export const masteryNeed = (L) => MASTERY_BASE * (Math.pow(MASTERY_GROW, L) - 1) / (MASTERY_GROW - 1); // points for level L: 500, 1300, 2580, ...
export const masteryLevel = (pts) => (pts > 0 ? Math.floor(Math.log(pts * (MASTERY_GROW - 1) / MASTERY_BASE + 1) / Math.log(MASTERY_GROW) + 1e-9) : 0);
export const masteryShare = (L) => 1 - Math.pow(0.8, L);
export const masteryOf = (s, id) => masteryLevel(s.mastery?.[id] || 0);
export const attuneNeed = (s, id) => Math.round(20 + 40 * Math.pow(0.95, masteryOf(s, id)));
export const evoCount = (s) => s.build.filter((m) => m.evo).length;
export const evolveCost = (s, m) => upCost({ id: m.id, z: m.z, lvl: Math.max(EVOLVE_AT, m.lvl) }).mul(8 * Math.pow(1.25, evoCount(s))).ceil();
export function canEvolve(s, i) {
  const m = s.build[i];
  if (!m || !EVOLVE[m.id]) return FRAME[m?.id] ? "Frame parts don't evolve" : "Heads don't evolve";
  if (m.evo) return "Already evolved";
  if (m.lvl < EVOLVE_AT) return `Evolves from Mk V (Lv ${EVOLVE_AT})`;
  if ((m.att || 0) < attuneNeed(s, m.id)) return `${attuneNeed(s, m.id) - Math.floor(m.att || 0)} more waves`;
  if (scrapOf(s).lt(evolveCost(s, m))) return "Not enough scrap";
  return null;
}
export function evolve(s, i) {
  if (canEvolve(s, i)) return false;
  const m = s.build[i];
  s.scrap = scrapOf(s).sub(evolveCost(s, m)); m.evo = true;
  return true;
}
// How much of each variant's rule the weapon has: 1 for an evolved module (a quarter more per
// extra evolved copy), else the mastery share, for each type on the weapon.
export function evoShares(s) {
  const out = {};
  for (const m of s.build) for (const id of [m.id, m.g]) {
    if (!id || !EVOLVE[id]) continue;
    const L = masteryOf(s, id);
    if (L && !(id in out)) out[id] = masteryShare(L);
  }
  const evo = {};
  for (const m of s.build) if (m.evo) evo[m.id] = (evo[m.id] || 0) + 1;
  for (const [id, c] of Object.entries(evo)) out[id] = 1 + 0.25 * (c - 1);
  return out;
}
// Waves cleared: Mk V modules attune, evolved ones grow their type's mastery.
// Returns the mastery levels gained and the modules that just became ready to evolve.
export function clearedWaves(s, k = 1, fresh = 0) {
  if (!(k > 0)) return [];
  const ups = [], evo = {};
  for (const m of s.build) {
    if (!EVOLVE[m.id]) continue;
    if (m.evo) { evo[m.id] = (evo[m.id] || 0) + 1; if (m.g && EVOLVE[m.g]) evo[m.g] = (evo[m.g] || 0) + 1; continue; }
    if (m.lvl >= EVOLVE_AT) { const need = attuneNeed(s, m.id), was = m.att || 0; m.att = was + k; if (was < need && m.att >= need) ups.push({ k: "ready", id: m.id }); }
  }
  s.mastery ||= {};
  for (const [id, c] of Object.entries(evo)) {
    const was = masteryOf(s, id);
    if (!fresh) continue;
    s.mastery[id] = (s.mastery[id] || 0) + fresh * (1 + 0.5 * (c - 1));
    const now = masteryOf(s, id);
    if (now > was) ups.push({ k: "mastery", id, level: now });
  }
  return ups;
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

// ---------- symmetry: the builder's mirror toggles ----------
// Each axis swaps socket names: left-right (z) swaps the sides, front-back (x) swaps the front legs for the back
// ones, top-bottom (y) swaps top and bottom. A part's mirror is found by mirroring every socket on its path from
// the floor: a path that maps onto itself is on the centre line, so the part stays single.
export const MIRROR = {
  z: { hip1: "hip2", arm1: "arm2", side1: "side2", back1: "back2", mount1: "mount2", mount3: "mount4", leg1: "leg2", leg3: "leg4", near: "far" },
  x: { leg1: "leg3", leg2: "leg4" },
  y: { top: "bottom" },
};
const mirrorKey = (pid, k, ax) => { if (pid === "ring") return k; const M = MIRROR[ax]; for (const [a, b] of Object.entries(M)) { if (k === a) return b; if (k === b) return a; } return k; };
function pathOf(build, i) { const path = []; for (let j = i, g = 0; j >= 0 && g < 200; j = build[j].p, g++) path.unshift(j); return path; }
// The part at the mirror of part i across the given axes (an array like ["z"]), or -1 if there is none yet.
export function mirrorOf(build, i, axes) {
  if (i < 0) return i;
  let cur = -1;
  for (const j of pathOf(build, i)) {
    const m = build[j], pid = m.p >= 0 ? build[m.p].id : null;
    let k = m.k; for (const ax of axes) k = mirrorKey(pid, k, ax);
    const next = build.findIndex((x) => x.p === cur && x.k === k);
    if (next < 0) return -1;
    cur = next;
  }
  return cur;
}
// Every mirror image of a socket {p, k} for the axes turned on, without the socket itself or repeats.
export function mirrorSockets(build, sock, axes) {
  const out = [], seen = new Set([sock.p + ":" + sock.k]);
  const subsets = [[]]; for (const a of axes) for (const s of subsets.slice()) subsets.push([...s, a]);
  for (const sub of subsets) {
    if (!sub.length) continue;
    const p = mirrorOf(build, sock.p, sub); if (p === -1 && sock.p !== -1) continue;
    let k = sock.k; for (const ax of sub) k = mirrorKey(p >= 0 ? build[p].id : null, k, ax);
    const key = p + ":" + k; if (seen.has(key)) continue; seen.add(key); out.push({ p, k });
  }
  return out;
}
