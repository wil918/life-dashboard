// Forge: game rules with no DOM, so they can be tested and simulated in Node.
// A weapon is three slots (head, core, grip). Each slot has one level that you
// upgrade with scrap; the module fitted in a slot decides what that level does.
// Swapping modules is free once a module is unlocked, so you rebuild for the waves ahead.

export const MODULES = {
  head: {
    blade:  { label: "Blade",  kind: "Sword",  unlock: 0,    dmg: 5,   rate: 1.5,  crit: .05, critX: 2,   pierce: 0,   cleave: [1, .5], note: "Balanced. Cuts the next foe in line." },
    barrel: { label: "Barrel", kind: "Gun",    unlock: 120,  dmg: 2,   rate: 5,    crit: .03, critX: 1.8, pierce: 0,   cleave: [0, 0],  note: "Fast, light shots. Weak against armour." },
    point:  { label: "Point",  kind: "Spear",  unlock: 900,  dmg: 6,   rate: 1.4,  crit: .18, critX: 2.5, pierce: .6,  cleave: [0, 0],  note: "Finds the gaps. Ignores most armour. Best on shells and wardens." },
    weight: { label: "Weight", kind: "Hammer", unlock: 6000, dmg: 15,  rate: .5,   crit: .03, critX: 2,   pierce: .3,  cleave: [2, .45], note: "Slow. Each blow shakes the two behind." },
  },
  core: {
    flywheel:  { label: "Flywheel",  unlock: 0,    note: "+12% damage per level" },
    capacitor: { label: "Capacitor", unlock: 300,  note: "+6% attack rate per level" },
    prism:     { label: "Prism",     unlock: 2500, note: "+1% crit chance and +0.06× crit per level" },
    coil:      { label: "Coil",      unlock: 15000, note: "+4% cleave per level, one more target at 10 and 25" },
  },
  grip: {
    standard: { label: "Standard", unlock: 0,    note: "+6% damage, +2% rate per level" },
    long:     { label: "Long",     unlock: 500,  note: "+2.5% armour pierce per level" },
    servo:    { label: "Servo",    unlock: 1800, note: "Taps strike harder: +0.15 strikes per level" },
    damped:   { label: "Damped",   unlock: 9000, note: "+0.12× crit damage per level" },
  },
};

// Temper traits: the local model picks one when it names a weapon (values clamped server-side too).
export const TRAITS = {
  keen:     { label: "Keen",     stat: "crit chance",   lo: 1, hi: 5 },
  heavy:    { label: "Heavy",    stat: "damage",        lo: 3, hi: 10 },
  quick:    { label: "Quick",    stat: "attack rate",   lo: 3, hi: 10 },
  biting:   { label: "Biting",   stat: "armour pierce", lo: 2, hi: 8 },
  greedy:   { label: "Greedy",   stat: "scrap found",   lo: 5, hi: 15 },
  sweeping: { label: "Sweeping", stat: "cleave damage", lo: 5, hi: 15 },
};

export const SLOT_COST = { head: [10, 1.16], core: [30, 1.175], grip: [22, 1.175] };
export const RETIRE_WAVE = 25;

export function newState() {
  return {
    v: 1, scrap: 0, wave: 1, best: 1, push: true,
    fit: { head: "blade", core: "flywheel", grip: "standard" },
    lvl: { head: 0, core: 0, grip: 0 },
    owned: ["blade", "flywheel", "standard"],
    name: null, // { name, epithet, lore, trait, value, source }
    marks: 0, rack: [], kills: 0, seen: Date.now(),
  };
}

export const cost = (slot, L) => Math.ceil(SLOT_COST[slot][0] * Math.pow(SLOT_COST[slot][1], L));

export function stats(s) {
  const h = MODULES.head[s.fit.head], L = s.lvl, t = s.name ? s.name : null;
  const tv = (id) => (t && t.trait === id ? t.value / 100 : 0);
  let dmg = h.dmg * (1 + 0.35 * L.head) * Math.pow(1.07, L.head);
  let rate = h.rate, crit = h.crit, critX = h.critX, pierce = h.pierce;
  let targets = h.cleave[0], cleave = h.cleave[1], taps = 0.5;
  switch (s.fit.core) {
    case "flywheel": dmg *= 1 + 0.12 * L.core; break;
    case "capacitor": rate *= 1 + 0.06 * L.core; break;
    case "prism": crit += 0.01 * L.core; critX += 0.06 * L.core; break;
    case "coil": cleave += 0.04 * L.core; targets += (L.core >= 10) + (L.core >= 25); if (!h.cleave[0]) cleave = Math.max(cleave, .25 + .04 * L.core); break;
  }
  switch (s.fit.grip) {
    case "standard": dmg *= 1 + 0.06 * L.grip; rate *= 1 + 0.02 * L.grip; break;
    case "long": pierce += 0.025 * L.grip; break;
    case "servo": taps += 0.15 * L.grip; break;
    case "damped": critX += 0.12 * L.grip; break;
  }
  dmg *= (1 + 0.1 * s.marks) * (1 + tv("heavy"));
  rate *= 1 + tv("quick");
  crit = Math.min(0.6, crit + tv("keen"));
  pierce = Math.min(0.9, pierce + tv("biting"));
  cleave = Math.min(1, cleave + (targets ? tv("sweeping") : 0));
  const scrapX = (1 + 0.1 * s.marks) * (1 + tv("greedy"));
  return { dmg, rate, crit, critX, pierce, targets, cleave, taps, scrapX };
}

// ---------- monsters ----------
export const FOES = {
  crawler: { label: "Crawler", hp: 1,   armour: .1, scrap: 1,   r: 17 },
  shell:   { label: "Shell",   hp: 1.7, armour: 1.2, scrap: 1.6, r: 21 },
  mite:    { label: "Mite",    hp: .38, armour: 0,  scrap: .45, r: 10 },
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
  if (secs < 30) return null;
  const st = stats(s), n = s.wave, ct = clearTime(s, n, st);
  if (!(ct < timeFor(n))) return { secs, waves: 0, scrap: 0 };
  const waves = Math.floor((secs * 0.6) / (ct + 1.5));
  const perWave = spawn(n).reduce((a, f) => a + f.scrap, 0) * st.scrapX;
  const scrap = Math.floor(waves * perWave);
  s.scrap += scrap;
  s.kills += waves * spawn(n).length;
  return { secs, waves, scrap };
}

export const marksFor = (best) => (best < RETIRE_WAVE ? 0 : Math.floor(Math.pow(best - RETIRE_WAVE + 6, 1.3) / 6) + 1);

export function retire(s) {
  const gain = marksFor(s.best);
  if (!gain) return 0;
  s.rack.unshift({ name: s.name?.name || "Unnamed", kind: MODULES.head[s.fit.head].kind, fit: { ...s.fit }, best: s.best, at: Date.now() });
  s.rack = s.rack.slice(0, 24);
  const keep = { marks: s.marks + gain, rack: s.rack, owned: s.owned, kills: s.kills };
  Object.assign(s, newState(), keep, { owned: keep.owned });
  return gain;
}

// Fallback name generator for when the local model is off.
const A = ["Model", "Type", "Series", "Unit", "Form", "Line"];
const B = ["Quiet", "Grey", "Even", "Plain", "Exact", "Still", "Level", "True", "Sober", "Clear"];
const C = { Sword: ["Edge", "Rule", "Line", "Margin"], Gun: ["Signal", "Pulse", "Cadence", "Tick"], Spear: ["Needle", "Index", "Pointer", "Vector"], Hammer: ["Mass", "Ballast", "Weight", "Anvil"] };
const E = ["a quiet tool", "the even hand", "made to be used", "no wasted motion", "measured twice", "plain and exact", "the patient instrument", "built to outlast"];
export function fallbackName(s, rand = Math.random) {
  const kind = MODULES.head[s.fit.head].kind, pick = (a) => a[Math.floor(rand() * a.length)];
  const style = rand();
  const name = style < .5 ? `${pick(B)} ${pick(C[kind])}` : `${pick(A)} ${String.fromCharCode(65 + Math.floor(rand() * 26))}${Math.floor(rand() * 90 + 10)}`;
  const ids = Object.keys(TRAITS), trait = pick(ids), T = TRAITS[trait];
  return { name, epithet: pick(E), lore: "", trait, value: T.lo + Math.floor(rand() * (T.hi - T.lo + 1)), source: "local" };
}
