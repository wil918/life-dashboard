// Leaving checklists: the activities, their lists, and how several lists merge into one.
// Pure logic, no DOM, so test_lists.mjs can run it under node.

export const COLOURS = [
  { id: "green", hex: "#3f8a4f" },
  { id: "orange", hex: "#e2561c" },
  { id: "blue", hex: "#3a6ea5" },
  { id: "yellow", hex: "#d9a521" },
  { id: "plum", hex: "#7a4e7e" },
  { id: "grey", hex: "#6f6c65" },
];

// minutes: roughly how long you're out, so a two-minute bin run doesn't get coat advice
// worked out for the whole evening.
export const DEFAULTS = {
  always: ["Phone"],
  activities: [
    { id: "shops", name: "Shops", colour: "green", minutes: 60, items: ["Shopping bags", "Wallet", "Earphones"] },
    { id: "gym", name: "Gym", colour: "orange", minutes: 90, items: ["Straps", "Water bottle", "Earphones"] },
    { id: "laundry", name: "Laundry", colour: "blue", minutes: 10, items: ["Laundry", "Washing pod", "Earphones", "Wallet / keycard"] },
    { id: "bins", name: "Bins", colour: "yellow", minutes: 5, items: ["Keycard", "Bins"] },
  ],
};

export const hex = (colour) => (COLOURS.find((c) => c.id === colour) || COLOURS[COLOURS.length - 1]).hex;

/** "Water bottles " -> "water bottle", so the same thing written twice counts once. */
export function key(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean)
    .map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w)).join(" ");
}

/** "Wallet / keycard" or "wallet or keycard" -> ["wallet", "keycard"]; a plain item -> null. */
export function alternatives(text) {
  const parts = String(text).split(/\s*\/\s*|\s+or\s+/i).map(key).filter(Boolean);
  return parts.length > 1 ? parts : null;
}

/**
 * One list for everything you've picked. Each thing appears once, with the activities that
 * need it. An either/or item ("wallet / keycard") is dropped when one of its options is
 * already on the list for something else.
 */
export function merge(activities, selected, always = []) {
  const picked = selected.map((id) => activities.find((a) => a.id === id)).filter(Boolean);
  const out = [], byKey = new Map();
  const add = (text, from) => {
    const k = key(text);
    if (!k) return;
    let item = byKey.get(k);
    if (!item) {
      item = { key: k, text: String(text).trim(), from: [], alt: alternatives(text) };
      byKey.set(k, item);
      out.push(item);
    }
    if (from && !item.from.includes(from)) item.from.push(from);
  };
  for (const t of always) add(t, null);
  for (const a of picked) for (const t of a.items) add(t, a.id);
  const plain = new Set(out.filter((i) => !i.alt).map((i) => i.key));
  return out.filter((i) => {
    if (!i.alt) return true;
    const hit = i.alt.find((k) => plain.has(k));
    if (!hit) return true;
    const cover = byKey.get(hit);
    for (const f of i.from) if (!cover.from.includes(f)) cover.from.push(f);  // the wallet now also serves laundry
    return false;
  });
}

/** "Shops + Gym", "Shops, Gym + Bins". */
export function title(activities, selected) {
  const names = selected.map((id) => activities.find((a) => a.id === id)?.name).filter(Boolean);
  if (names.length <= 1) return names[0] || "";
  return names.slice(0, -1).join(", ") + " + " + names[names.length - 1];
}

/** Minutes out in total; short trips get clothes for right now, longer ones for the hours ahead. */
export function minutesOut(activities, selected) {
  return selected.reduce((s, id) => s + (Number(activities.find((a) => a.id === id)?.minutes) || 0), 0);
}

export const QUICK_MINUTES = 15;

/**
 * What to wear, from /api/weather. Short trips use `quick` (how it feels this minute);
 * otherwise the coldest it will feel in the next hours (`layers`).
 */
export function wear(weather, minutes) {
  if (!weather || !weather.layers) return null;
  const quick = minutes > 0 && minutes <= QUICK_MINUTES && weather.quick;
  const l = quick ? weather.quick : weather.layers;
  return {
    quick: !!quick,
    count: l.count,
    items: l.items.slice(),
    extras: l.extras.slice(),
    feels: weather.now?.feels,
    low: weather.later?.feels_min,
    until: weather.later?.until,
    rain: weather.later?.rain_chance,
    sky: weather.now?.sky || "",
  };
}

let n = 0;
export const newId = (name) => (key(name).replace(/\s+/g, "-") || "list") + "-" + Date.now().toString(36) + (n++).toString(36);

/** Fill gaps in saved state so an old or hand-edited save still loads. */
export function normalise(saved) {
  const s = saved && typeof saved === "object" ? saved : {};
  const activities = Array.isArray(s.activities) ? s.activities.filter((a) => a && a.id && a.name).map((a) => ({
    id: String(a.id), name: String(a.name), colour: COLOURS.some((c) => c.id === a.colour) ? a.colour : "grey",
    minutes: Math.max(0, Number(a.minutes) || 0), items: (a.items || []).map(String).filter((t) => t.trim()),
  })) : structuredClone(DEFAULTS.activities);
  const ids = new Set(activities.map((a) => a.id));
  let always = Array.isArray(s.always) ? s.always.map(String).filter((t) => t.trim()) : DEFAULTS.always.slice();
  // v2: the phone joined "every time" (user ask 2026-12-17); add it once to saves from before
  if ((Number(s.v) || 1) < 2 && !always.some((t) => key(t) === "phone")) always = ["Phone", ...always];
  return {
    v: 2,
    activities,
    always,
    selected: (Array.isArray(s.selected) ? s.selected : []).filter((id) => ids.has(id)),
    ticked: s.ticked && typeof s.ticked === "object" ? s.ticked : {},
    tickedAt: Number(s.tickedAt) || 0,
  };
}

// Ticks are for this trip only: after a while away they clear themselves.
export const TICK_HOURS = 3;
export function expireTicks(state, now = Date.now()) {
  if (state.tickedAt && now - state.tickedAt > TICK_HOURS * 3600e3) return { ...state, ticked: {}, tickedAt: 0, selected: [] };
  return state;
}
