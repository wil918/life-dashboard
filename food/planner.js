import { withExtras, withExtraProducts, presetsFor, presetForWeek } from "./presets.js";
import { planWater, planLaundry, planBins, awayTimes, placeRun, isLaundryWeek, groceryKg, RUN_MINUTES, CHORE_DEFAULTS } from "./chores.js";
export { PACK_TEXT } from "./presets.js";

// Weekly food and gym planner: the pure part (no DOM, no fetch), so node can test it.
//
// A week runs Sunday to Saturday, like the Food project's plans. Days are 0 (Sun) .. 6
// (Sat), times are minutes from midnight, and day -1 is the Saturday before the week:
// that is when the big food shop happens, ready for the Sunday cook.
//
// planWeek() takes the week's choices (normal or busy, any swapped meals) and what is
// already in the timetable, and returns the events to show (work, gym, cooking,
// shopping), the meals of each day and the shopping list.

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LONG_DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const MEAL_SLOTS = ["breakfast", "lunch", "dinner"];

// How full the gym is (0..100) by hour of day. Nobody has measured the user's gym, so
// this is the typical pattern the Food project wrote down: packed on weekdays 17:00 to
// 19:30 (Mondays and Tuesdays worst), busy late morning at weekends, quiet before 7:30,
// after 20:30 and on weekday early afternoons.
export const DEFAULT_BUSYNESS = {
  weekday: [0, 0, 0, 0, 0, 0, 20, 30, 45, 35, 30, 35, 45, 30, 30, 35, 55, 85, 95, 75, 40, 25, 15, 0],
  sat: [0, 0, 0, 0, 0, 0, 0, 0, 30, 55, 80, 85, 70, 55, 45, 40, 35, 30, 25, 20, 0, 0, 0, 0],
  sun: [0, 0, 0, 0, 0, 0, 0, 0, 25, 45, 70, 75, 65, 55, 45, 40, 40, 35, 30, 25, 0, 0, 0, 0],
  monTueExtra: 10, // added on Mon and Tue evenings, 17:00-20:00
};

export const DEFAULT_SETTINGS = {
  people: 1,
  gymTravel: 15, // minutes each way
  gymChange: 15, // shower and change after, before the next thing
  gymHours: { weekday: [360, 1320], sat: [480, 1200], sun: [480, 1200] },
  earliest: 420, // nothing starts before 7:00
  dinnerAt: 1170, // 19:30 on a normal day
  weekendCookFrom: 900, // Sunday cook from 15:00
  shopAt: 540, shopMinutes: 75, // Saturday 9:00, there and back
  busyness: DEFAULT_BUSYNESS,
  // routine (guesses until the user sets them in Library)
  termHours: [600, 1020], // term time: 10:00 to 17:00 blocked on weekdays
  terms: null, // [{start, end}] to override the terms found in the timetable
  commute: 30, // minutes each way to uni or work
  morningPrep: 60, // alarm to out of the door
  sleepHours: 8,
  freeWake: 510, // 8:30 on a morning with nothing on
  autoAlarm: false, autoAlarmAt: 1260, // set tomorrow's alarm by itself at 21:00
  ...CHORE_DEFAULTS, // water and laundry (chores.js)
};


export const WORK = { start: 600, end: 1200 }; // busy week: 10am to 8pm, at least
export const WORK_DAYS = [1, 2, 3, 4, 5]; // Mon..Fri, also the term-time days

// ---------- dates ----------
/** The Sunday that starts the week holding `d`. */
export function weekStartOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - x.getDay());
  return x;
}
export function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function hm(min) { return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`; }
export function toMin(s) { const [h, m] = String(s).split(":").map(Number); return h * 60 + (m || 0); }
/** Local ISO datetime for day d of the week starting `start`, at `min` minutes. */
export function isoAt(start, d, min) { return `${isoDate(addDays(start, d))}T${hm(min)}:00`; }

/** Timetable commitments (ISO local datetimes) -> blocks {day, start, end} inside the week (day -1..6). */
export function commitmentsToBlocks(list, start) {
  const out = [];
  for (const c of list || []) {
    const s = new Date(c.start), e = new Date(c.end);
    if (isNaN(s) || isNaN(e) || e <= s) continue;
    for (let d = -1; d < 7; d++) { // split anything that runs over midnight
      const day0 = addDays(start, d), day1 = addDays(start, d + 1);
      if (e <= day0 || s >= day1) continue;
      const a = Math.max(0, Math.round((s - day0) / 60000)), b = Math.min(1440, Math.round((e - day0) / 60000));
      if (b > a) out.push({ day: d, start: a, end: b, title: c.title || "Busy", kind: "class" });
    }
  }
  return out;
}

// ---------- free time ----------
function overlaps(blocks, day, a, b) {
  return blocks.some((x) => x.day === day && x.start < b && x.end > a);
}
const dow = (day) => ((day % 7) + 7) % 7;
function hoursFor(settings, day) {
  const d = dow(day);
  return d === 6 ? settings.gymHours.sat : d === 0 ? settings.gymHours.sun : settings.gymHours.weekday;
}
/** Crowd level 0..100 at minute t of a day. */
function crowdAt(settings, day, t) {
  const b = settings.busyness || DEFAULT_BUSYNESS, d = dow(day), h = Math.floor(t / 60);
  // your gym's own readings (The Gym Group, sampled every 15 min) win where there are enough
  const own = b.byDow && b.byDow[d] && b.byDow[d][h];
  if (typeof own === "number") return own;
  const c = d === 6 ? b.sat : d === 0 ? b.sun : b.weekday;
  let v = c[h] ?? 50;
  if ((d === 1 || d === 2) && h >= 17 && h < 20) v += b.monTueExtra || 0;
  return v;
}
/** Average crowd level over [a, b) minutes on that day. */
export function crowd(settings, day, a, b) {
  let sum = 0, n = 0;
  for (let t = a; t < b; t += 15) { sum += crowdAt(settings, day, t); n++; }
  return n ? sum / n : 0;
}

/** Quietest free gym slot of `minutes` on one day, or null. */
export function bestGymSlot(settings, blocks, day, minutes) {
  const [open, close] = hoursFor(settings, day);
  const tr = settings.gymTravel, after = tr + (settings.gymChange || 0);
  let best = null;
  for (let s = Math.max(open, settings.earliest + tr); s + minutes <= close; s += 15) {
    if (overlaps(blocks, day, s - tr, s + minutes + after)) continue;
    let score = crowd(settings, day, s, s + minutes);
    if (s < 480) score += 5; // an early alarm is a small cost
    if (s + minutes > 1290) score += 8; // finishing after 21:30 costs sleep
    if (!best || score < best.score) best = { day, start: s, end: s + minutes, score };
  }
  return best;
}

function combos(n, k, start = 0, acc = [], out = []) {
  if (acc.length === k) { out.push(acc.slice()); return out; }
  for (let i = start; i < n; i++) { acc.push(i); combos(n, k, i + 1, acc, out); acc.pop(); }
  return out;
}
const isLower = (s) => /lower|leg/i.test(s.name || "");

/**
 * Days and times for the sessions, in their order: quiet times, spread through the week,
 * never two lower-body days back to back.
 */
export function scheduleGym(settings, blocks, sessions) {
  if (!sessions.length) return [];
  const longest = Math.max(...sessions.map((s) => s.minutes));
  const perDay = [];
  for (let d = 0; d < 7; d++) perDay.push(bestGymSlot(settings, blocks, d, longest));
  const days = perDay.map((s, d) => (s ? d : -1)).filter((d) => d >= 0);
  const k = Math.min(sessions.length, days.length);
  let best = null;
  for (const c of combos(days.length, k)) {
    const pick = c.map((i) => days[i]);
    let score = pick.reduce((t, d) => t + perDay[d].score, 0);
    for (let i = 1; i < pick.length; i++) {
      const gap = pick[i] - pick[i - 1];
      if (gap === 1) score += isLower(sessions[i]) && isLower(sessions[i - 1]) ? 1000 : 12;
      else if (gap === 2 && k <= 2) score += 6; // two sessions a week: further apart is better
    }
    if (!best || score < best.score) best = { pick, score };
  }
  if (!best) return [];
  return best.pick.map((d, i) => {
    const s = sessions[i], slot = bestGymSlot(settings, blocks, d, s.minutes);
    return { kind: "gym", day: d, start: slot.start, end: slot.end, title: s.short || s.name, crowd: Math.round(crowd(settings, d, slot.start, slot.end)), session: s };
  });
}

/** First free slot of `minutes` on `day`, searching from `from` towards `to` (either direction). */
export function freeSlot(blocks, day, minutes, from, to) {
  const step = from <= to ? 15 : -15;
  for (let s = from; step > 0 ? s + minutes <= to : s >= to; s += step) {
    if (!overlaps(blocks, day, s, s + minutes)) return { day, start: s, end: s + minutes };
  }
  return null;
}

// ---------- meals ----------
const PORTION = / \(portion of batch recipe\)$/i;
const norm = (s) => String(s || "").toLowerCase().replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();

/** The meals of each day: the plan's, with the week's swaps on top. */
export function weekMeals(plan, overrides = {}) {
  const out = [];
  for (let d = 0; d < 7; d++) {
    const base = (plan.days || []).find((x) => x.day === d) || {};
    const o = (overrides || {})[d] || {};
    out.push({
      day: d,
      breakfast: o.breakfast ?? base.breakfast ?? null,
      lunch: o.lunch ?? base.lunch ?? null,
      dinner: o.dinner ?? base.dinner ?? null,
      snacks: o.snacks ?? base.snacks ?? [],
    });
  }
  return out;
}

/** Batch recipes a dish is built from ("Chilli with rice" -> the chilli pot and the rice). */
export function batchesOf(recipe, byName) {
  return (recipe.ingredients || []).filter((g) => g.unit === "portion" || PORTION.test(g.item))
    .map((g) => byName[norm(g.item.replace(PORTION, ""))]).filter(Boolean);
}

/**
 * Cook sessions for the week: the plan's, plus any batch a swapped-in dish needs that the
 * plan doesn't cook (added to the Sunday cook).
 */
export function weekCooks(plan, meals, recipes) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const byName = Object.fromEntries(recipes.map((r) => [norm(r.name), r]));
  const cooks = (plan.cooks || []).map((c) => ({ ...c, recipes: c.recipes.filter((id) => byId[id]) }));
  const cooked = new Set(cooks.flatMap((c) => c.recipes));
  for (const m of meals) {
    for (const id of [m.breakfast, m.lunch, m.dinner, ...(m.snacks || [])]) {
      const r = byId[id];
      if (!r) continue;
      for (const b of batchesOf(r, byName)) {
        if (cooked.has(b.id)) continue;
        let c = cooks.find((x) => x.day === 0);
        if (!c) { c = { day: 0, recipes: [] }; cooks.unshift(c); }
        c.recipes.push(b.id); cooked.add(b.id);
      }
    }
  }
  // Batch cooking first (the Food project's way): a packed lunch can't be cooked at uni, so
  // whatever it needs cooking (the penne for a pasta pot) is made in the last cook before
  // it, for every day that eats it. Boxing the packed lunches up counts in that cook too.
  const pack = plan.pack || {};
  const batch = new Set(cooked); // the plan's own batches (and what they need)
  const before = (d) => cooks.filter((c) => c.day < d).sort((a, b) => b.day - a.day)[0];
  for (const m of meals) {
    if (!pack[m.day] || !m.lunch || m.off) continue;
    const r = byId[m.lunch];
    const c = before(m.day);
    if (!c) continue; // no cook before it this week: it stays a dish of its own
    c.box = (c.box || 0) + 1;
    if (!r || !needsCooking(r) || batch.has(r.id)) continue;
    c.fresh = { ...(c.fresh || {}), [r.id]: true };
    if (!c.recipes.includes(r.id)) c.recipes.push(r.id);
    c.mult = { ...(c.mult || {}), [r.id]: ((c.mult && c.mult[r.id]) || 0) + 1 / Math.max(1, Number(r.servings) || 1) };
  }
  return cooks.filter((c) => c.recipes.length);
}

/** A dish with real cooking in it, not just a reheat or putting things together. */
export const needsCooking = (r) => (Number(r.minutes) || 0) >= 8;

/** Minutes for a fresh dish made at mealtime (0: nothing worth a slot on the timetable). */
export const freshMinutes = (r) => (r && (Number(r.minutes) || 0) >= 6 ? Number(r.minutes) : 0);

/**
 * Servings of each recipe a set of dishes takes, through the batches they're made from
 * (a frittata slice uses frittata, and the frittata uses roast veg).
 */
export function portionUse(ids, recipes) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const byName = Object.fromEntries(recipes.map((r) => [norm(r.name), r]));
  const used = {};
  const eat = (id, n, depth = 0) => {
    const r = byId[id];
    if (!r || depth > 4) return;
    used[id] = (used[id] || 0) + n;
    const per = n / Math.max(1, Number(r.servings) || 1);
    for (const g of r.ingredients || []) {
      if (!(g.unit === "portion" || PORTION.test(g.item || ""))) continue;
      const b = byName[norm(String(g.item).replace(PORTION, ""))];
      if (b) eat(b.id, (Number(g.qty) || 1) * per, depth + 1);
    }
  };
  for (const id of ids) if (byId[id]) eat(id, 1);
  return used;
}

/**
 * Meals marked as missed (ate out, or something else) on top of the plan.
 * skip: { "day:slot": "skip" | "push" }. "skip" drops the meal; "push" moves that slot's
 * meals one day later from there, so the food still gets eaten (the last one falls off).
 * Returns the dishes no longer eaten this week.
 */
export function applySkips(meals, skip) {
  const list = Object.entries(skip || {}).map(([k, mode]) => { const [d, slot] = k.split(":"); return { day: +d, slot, mode }; })
    .filter((x) => MEAL_SLOTS.includes(x.slot)).sort((a, b) => a.day - b.day);
  const dropped = [];
  for (const s of list) {
    const m = meals.find((x) => x.day === s.day);
    if (!m) continue;
    m.skipped = { ...(m.skipped || {}), [s.slot]: s.mode };
    const id = m[s.slot];
    m.missedIds = { ...(m.missedIds || {}), [s.slot]: id };
    m[s.slot] = null;
    if (!id) continue;
    if (s.mode !== "push") { dropped.push({ day: s.day, slot: s.slot, id }); continue; }
    let carry = id;
    for (let d = s.day + 1; d < 7 && carry; d++) {
      const n = meals.find((x) => x.day === d);
      if (!n || n.off || (n.skipped && n.skipped[s.slot])) continue;
      const t = n[s.slot]; n[s.slot] = carry; n.pushed = { ...(n.pushed || {}), [s.slot]: true }; carry = t;
    }
    if (carry) dropped.push({ day: 7, slot: s.slot, id: carry, fellOff: true });
  }
  return dropped;
}

/**
 * Cooks for a week that starts on day `from`: the plan's cooks before it move to that day,
 * and each cooked recipe is made only for the portions the days left eat (mult = share of
 * the recipe), so nothing runs over into the next week. A recipe nothing eats is dropped.
 */
export function startCooks(plan, meals, recipes, from) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const byName = Object.fromEntries(recipes.map((r) => [norm(r.name), r]));
  const moved = (plan.cooks || []).map((c) => ({ ...c, day: Math.max(from, c.day) }));
  const merged = [];
  for (const c of moved) {
    const m = merged.find((x) => x.day === c.day);
    if (m) m.recipes.push(...c.recipes.filter((id) => !m.recipes.includes(id))); else merged.push({ day: c.day, recipes: c.recipes.slice() });
  }
  const cooks = weekCooks({ cooks: merged, pack: plan.pack }, meals, recipes).map((c) => ({ ...c, day: Math.max(from, c.day) }));
  // portions the days left eat, per cooked recipe
  const used = portionUse(meals.filter((m) => m.day >= from).flatMap((m) => [m.breakfast, m.lunch, m.dinner, ...(m.snacks || [])]).filter(Boolean), recipes);
  for (const c of cooks) {
    c.mult = {};
    c.recipes = c.recipes.filter((id) => used[id] > 0);
    for (const id of c.recipes) {
      const n = Math.max(1, Number(byId[id].servings) || 1);
      c.mult[id] = c.fresh && c.fresh[id] ? used[id] / n : Math.min(1, Math.ceil(used[id] - 1e-9) / n);
    }
  }
  return cooks.filter((c) => c.recipes.length).sort((a, b) => a.day - b.day);
}

/** One cook session's length: dishes share the oven and hob, so not simply the sum. */
export function cookMinutes(recipes) {
  const m = recipes.map((r) => Number(r.minutes) || 20);
  if (!m.length) return 0;
  const sum = m.reduce((a, b) => a + b, 0);
  return Math.max(15, Math.ceil(Math.max(Math.max(...m), sum * 0.6) / 15) * 15);
}

/**
 * Shopping: every cooked recipe in full, plus one serving of each dish eaten that isn't
 * cooked in a session (porridge, snacks, the extras on a reheated portion), all scaled
 * by the plan's factor. Portions of batch recipes aren't bought, the batch is.
 * Cupboard staples aren't dropped: they come last, flagged "staple", to check at home.
 */
export function shoppingList(cooks, meals, recipes, scale = 1, staples = [], products = null, topupFrom = 4, carry = {}) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  // fresh dishes made in a cook (packed lunches) cover only those portions; the rest of that
  // dish's meals are made at mealtime and bought one by one as usual
  const freshLeft = {};
  for (const c of cooks) for (const id of Object.keys(c.fresh || {})) if (byId[id]) freshLeft[id] = (freshLeft[id] || 0) + (c.mult && c.mult[id] != null ? c.mult[id] : 1) * Math.max(1, Number(byId[id].servings) || 1);
  const cooked = new Set(cooks.flatMap((c) => c.recipes.filter((id) => !(c.fresh && c.fresh[id]))));
  const map = new Map();
  const add = (r, mult, day) => {
    for (const g of r.ingredients || []) {
      if (g.unit === "portion" || PORTION.test(g.item || "")) continue;
      const item = String(g.item || "").trim();
      if (!item) continue;
      const unit = g.unit || "";
      const key = norm(item) + "|" + unit;
      const cur = map.get(key) || { key, item, unit, qty: 0, aisle: (g.aisle || "other").toLowerCase(), for: new Set(), firstUsed: 7, cupboard: !!g.cupboard };
      cur.qty += (Number(g.qty) || 0) * mult * scale;
      cur.firstUsed = Math.min(cur.firstUsed, day);
      cur.for.add(r.name);
      map.set(key, cur);
    }
  };
  for (const c of cooks) for (const id of c.recipes) if (byId[id]) add(byId[id], c.mult && c.mult[id] != null ? c.mult[id] : 1, c.day);
  for (const m of meals) {
    for (const id of [m.breakfast, m.lunch, m.dinner, ...(m.snacks || [])]) {
      const r = byId[id];
      if (!r || cooked.has(id)) continue;
      if (freshLeft[id] > 1e-6) { freshLeft[id] -= 1; continue; } // made in a cook, bought there
      add(r, 1 / Math.max(1, Number(r.servings) || 1), m.day);
    }
  }
  const st = staples.map(norm).filter(Boolean);
  const isStaple = (it) => { const n = norm(it); return st.some((s) => n === s || n.startsWith(s + " ") || s.startsWith(n + " ")); };
  const order = ["veg", "fruit", "meat", "fish", "dairy", "bakery", "dry", "tins", "frozen", "other"];
  const list = [...map.values()].map((x) => {
    const product = products ? findProduct(x.item, products) : null;
    const staple = x.cupboard ? true : product ? !!product.cupboard_staple : isStaple(x.item);
    return { ...x, exact: x.qty, qty: roundQty(x.qty, x.unit), for: [...x.for], staple, product };
  });
  // what's left from earlier weeks' packs comes off first
  for (const x of list) {
    const c = carry[x.key] ? Number(carry[x.key].qty) || 0 : 0;
    if (c > 0 && !x.staple) { x.fromCarry = Math.min(c, x.qty); x.need = x.qty - x.fromCarry; } else x.need = x.qty;
  }
  if (products) assignStores(list, topupFrom);
  for (const x of list) if (x.need === 0) x.covered = true;
  const rank = (x) => (x.staple ? 100 : 0) + ((order.indexOf(x.aisle) + 100) % 100);
  list.sort((a, b) => rank(a) - rank(b) || a.item.localeCompare(b.item));
  return list;
}
// ---------- products and stores (the Food project's extras file) ----------
const stem = (w) => w.replace(/(oes|es|s)$/, (m) => (m === "oes" ? "o" : ""));
const words = (s) => norm(s).replace(/[^a-z0-9% ]/g, " ").split(/\s+/).filter(Boolean).map(stem);
/** The product an ingredient is bought as: every word of the shorter name is in the longer one. */
export function findProduct(item, products) {
  const a = words(item);
  let best = null;
  for (const p of products) {
    const b = words(p.name);
    const [short, long] = a.length <= b.length ? [a, b] : [b, a];
    if (short.length && short.every((w) => long.includes(w)) && (!best || b.length < best.n)) best = { p, n: b.length };
  }
  return best ? best.p : null;
}
const lidlStocks = (p) => /^stocked/i.test(String(p.lidl || ""));
/**
 * Where each item is bought, as the Food project does it: Lidl for the big Saturday shop;
 * perishables first eaten Thursday or later from the Co-op on a Wednesday top-up, so
 * nothing goes off; what Lidl doesn't stock from Sainsbury's. Packs and prices from the
 * product's pack size (Sainsbury's prices stand in for Lidl's, which aren't online).
 */
export function assignStores(list, topupFrom = 4) {
  for (const x of list) {
    const p = x.product;
    if (!p) { x.store = "Lidl"; continue; }
    if (p.perishable && x.firstUsed >= topupFrom && p.coop) x.store = "Co-op";
    else if (lidlStocks(p)) x.store = "Lidl";
    else x.store = "Sainsbury's";
    // the store's pack: Co-op's for Co-op, else Sainsbury's (Lidl's packs and prices are
    // noted as "about the same as Sainsbury's"); whichever exists if the first doesn't
    const src = (x.store === "Co-op" ? p.coop || p.sainsburys : p.sainsburys || p.coop) || null;
    x.packFrom = src ? (src === p.coop ? "Co-op" : "Sainsbury's") : null;
    let pack = src && Number(src.pack_g_or_ml);
    if (pack && x.unit === "egg") pack = Math.round(pack / 58); // egg boxes are listed in grams (58 g an egg)
    else if (pack && !(x.unit === "g" || x.unit === "ml")) pack = 0;
    const need = x.need ?? x.qty;
    if (pack && need > 0) {
      // a few % short is fine: up to 8% of a pack, or 5% of what the week needs
      x.packs = Math.max(1, Math.ceil(Math.min(need / pack - 0.08, (need * 0.95) / pack) - 1e-9));
      const price = Number(src.price_gbp) || Number((String(src.price || "").match(/£([\d.]+)/) || [])[1]);
      if (price) x.price = Math.round(price * x.packs * 100) / 100;
      x.priceGuess = x.store === "Lidl"; // Lidl's own shelf price isn't in the data
      x.packSize = pack;
      x.buy = x.packs * pack;
      x.left = Math.max(0, x.buy - need);
    }
  }
}
export const STORE_ORDER = ["Lidl", "Sainsbury's", "Co-op"];

function roundQty(q, unit) {
  if (!q) return 0;
  if (unit === "g" || unit === "ml") return q >= 100 ? Math.ceil(q / 10) * 10 : Math.ceil(q);
  return Math.ceil(q - 0.05); // eggs, tins, jars: whole ones
}

export function qtyText(x) {
  if (!x.qty) return "";
  if ((x.unit === "g" || x.unit === "ml") && x.qty >= 1000) return `${Math.round(x.qty / 100) / 10} ${x.unit === "g" ? "kg" : "l"}`;
  // "9 egg large free range eggs" reads badly: leave the unit out when the item names it
  const unit = !x.unit || words(x.item).includes(stem(x.unit.toLowerCase())) ? "" : (x.unit.length > 2 ? " " : "") + x.unit;
  return `${x.qty}${unit}`;
}
export function listText(items) {
  return items.map((x) => `- ${x.packs ? `${x.packs} × ${packText(x)}` : qtyText(x)} ${x.item}${x.price ? ` (£${x.price.toFixed(2)})` : ""}`.replace(/^- {2}/, "- ")).join("\n");
}

/** One pack's size in words: "400 g", "1 kg", "2.27 l", "12 eggs". */
export function packText(x) {
  const n = x.packSize;
  if (x.unit === "egg") return `${n} eggs`;
  if (x.unit === "g" || x.unit === "ml") return n >= 1000 ? `${Math.round(n / 10) / 100} ${x.unit === "g" ? "kg" : "l"}` : `${n} ${x.unit}`;
  return `${n}`;
}

/**
 * After the shop the list is what was bought: each line keeps its packs, what the week
 * still needs sets the spare, and anything new the plan now needs is "still to get".
 * bought: { key: { item, unit, packs, packSize, buy, price, store, product } }
 */
export function boughtList(list, bought) {
  const out = [];
  const seen = new Set();
  for (const x of list) {
    const b = bought[x.key];
    seen.add(x.key);
    if (!b) { if (!x.staple && !x.covered) out.push({ ...x, extra: true }); else out.push(x); continue; }
    const buy = b.buy ?? b.qty ?? 0, need = x.need ?? x.qty;
    out.push({ ...x, packs: b.packs, packSize: b.packSize, buy, price: b.price, store: b.store || x.store, have: true, bought: true, left: Math.max(0, buy - need), extra: need > buy + 1e-6 });
  }
  for (const [key, b] of Object.entries(bought)) {
    if (seen.has(key)) continue;
    const buy = b.buy ?? b.qty ?? 0;
    out.push({ key, item: b.item, unit: b.unit, qty: 0, need: 0, for: [], aisle: "other", packs: b.packs, packSize: b.packSize, buy, price: b.price, store: b.store, product: b.product || null, have: true, bought: true, left: buy, firstUsed: 7 });
  }
  return out;
}

/** A snapshot of the list as bought, for week.bought. */
export function snapshotBought(list) {
  const out = {};
  for (const x of list) {
    if (x.staple || x.covered) continue;
    out[x.key] = { item: x.item, unit: x.unit, packs: x.packs || null, packSize: x.packSize || null, buy: x.buy ?? x.need ?? x.qty, price: x.price || null, store: x.store || null, product: x.product || null };
  }
  return out;
}

export const STRETCH = 1.5; // the most a recipe's amount of something is stretched to use up a pack
const keepsDays = (p) => (!p ? 0 : !p.perishable ? 56 : Number(p.keeps_days) || 0);

/**
 * Spare that won't keep to next week (perishable, under two weeks): how much, what it's
 * worth, and the factor to stretch this week's recipes by so the whole pack is used.
 */
export function wasteOf(shopping) {
  const items = [];
  let value = 0;
  for (const x of shopping) {
    if ((x.have && !x.bought) || x.staple || !x.left || !x.product || keepsDays(x.product) >= 14) continue;
    const need = x.need ?? x.qty;
    const v = x.price && x.buy ? (x.left / x.buy) * x.price : 0;
    value += v;
    items.push({ key: x.key, item: x.item, unit: x.unit, left: x.left, value: Math.round(v * 100) / 100, factor: need > 0 ? Math.min(STRETCH, x.buy / need) : 1, stretched: need > 0 && x.buy / need <= STRETCH });
  }
  return { items, value: Math.round(value * 100) / 100 };
}

/**
 * How much more of each ingredient this week's recipes use so a pack that won't keep is
 * finished: { "salmon fillets|g": { factor: 1.48, buy: 480, ... } }. Only while that stays
 * within STRETCH. Ticking an item off the list doesn't change it: the pack is still there.
 */
export function stretchOf(shopping) {
  const out = {};
  for (const x of shopping) {
    const need = (x.exact ?? x.qty) - (x.fromCarry || 0); // before rounding, so it adds up to the pack
    if (x.staple || !x.left || !x.product || !(need > 0) || keepsDays(x.product) >= 14) continue;
    const factor = x.buy / need;
    if (factor > 1 && factor <= STRETCH) out[x.key] = { factor, buy: x.buy, item: x.item, product: x.product };
  }
  return out;
}
/** The stretch that applies to one ingredient, if any. */
export const stretchFor = (g, stretch) => (stretch && stretch[norm(g.item) + "|" + (g.unit || "")]) || null;

/** One ingredient's amount in words at `mult` times the recipe, whole packs used up. */
export function amountText(g, mult, stretch) {
  const s = stretchFor(g, stretch), grams = g.unit === "g" || g.unit === "ml";
  const q = (Number(g.qty) || 0) * mult * (s ? s.factor : 1);
  return `${qtyText({ item: g.item, unit: g.unit, qty: grams ? Math.round(q / 5) * 5 : Math.round(q * 10) / 10 })} ${g.item}`.trim();
}

/** The same amount as amountText as a number, so real cooking amounts compare with what was shown. */
export function amountQty(g, mult, stretch) {
  const s = stretchFor(g, stretch), q = (Number(g.qty) || 0) * mult * (s ? s.factor : 1);
  return g.unit === "g" || g.unit === "ml" ? Math.round(q / 5) * 5 : Math.round(q * 10) / 10;
}

const PER = { kcal: "kcal_kcal", protein: "pro_g", carbs: "carb_g", fat: "fat_g", fibre: "fib_g" };
/** Macros in one unit (1 g, 1 ml, 1 egg) of an ingredient as it's weighed for the recipe, or null. */
export function unitMacros(g, products) {
  const p = products ? findProduct(g.item, products) : null, per = p && p.per_100;
  const grams = g.unit === "g" || g.unit === "ml" ? 1 : g.unit === "egg" ? 58 : 0;
  if (!per || !grams) return null;
  const y = /^cooked/i.test(p.label_basis || "") ? Number(p.cooked_yield) || 1 : 1; // the label counts the cooked weight
  return Object.fromEntries(Object.entries(PER).map(([k, f]) => [k, ((Number(per[f]) || 0) * y * grams) / 100]));
}

/** What the bigger amounts add to one portion's macros, batch portions in it included. */
export function stretchMacros(r, recipes, scale, stretch) {
  const add = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
  const n = Math.max(1, Number(r.servings) || 1);
  for (const g of r.ingredients || []) {
    if (g.unit === "portion" || PORTION.test(g.item || "")) {
      const b = recipes.find((x) => x !== r && norm(x.name) === norm(String(g.item).replace(PORTION, "")));
      if (b) { const m = stretchMacros(b, recipes, scale, stretch); for (const k in add) add[k] += m[k] * (Number(g.qty) || 1); }
      continue;
    }
    const s = stretchFor(g, stretch), per = s && s.product.per_100;
    if (!per || !(g.unit === "g" || g.unit === "ml")) continue;
    // labels for cooked meat count the cooked weight
    const y = /^cooked/i.test(s.product.label_basis || "") ? Number(s.product.cooked_yield) || 1 : 1;
    const extra = ((Number(g.qty) || 0) * scale * (s.factor - 1) * y) / n / 100;
    for (const k in add) add[k] += extra * (Number(per[PER[k]]) || 0);
  }
  return add;
}

/**
 * Fresh meat and fish: the day it should be cooked or frozen by, counted from the day the
 * plan shops for it. { recipeId: [{ item, shop, by, late }] }, dates "YYYY-MM-DD"; late when
 * the plan itself cooks it after that. The date on the pack always wins.
 */
export function useByFor(start, shopping, cooks, meals, recipes, shopDayOf) {
  const out = {};
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const dayOf = {};
  const seen = (id, d) => { if (byId[id]) dayOf[id] = Math.min(dayOf[id] ?? 9, d); };
  for (const c of cooks) for (const id of c.recipes) seen(id, c.day);
  const cooked = new Set(Object.keys(dayOf));
  for (const m of meals) for (const id of [m.breakfast, m.lunch, m.dinner]) if (id && !cooked.has(id)) seen(id, m.day);
  for (const [id, day] of Object.entries(dayOf)) {
    for (const g of byId[id].ingredients || []) {
      const x = shopping.find((i) => i.key === norm(g.item) + "|" + (g.unit || ""));
      const keep = x && x.product && x.product.perishable ? Number(x.product.keeps_days) : 0;
      if (!keep || keep > 5 || !/^(meat|fish)$/.test(x.aisle)) continue;
      const shop = shopDayOf(x);
      (out[id] ||= []).push({ item: x.item, shop: isoDate(addDays(start, shop)), by: isoDate(addDays(start, shop + keep)), late: day > shop + keep });
    }
  }
  return out;
}

/**
 * Single meal swaps that waste less: each slot tried with every dish of the same meal type
 * whose calories are within 15%, scored by the spare left over (in £). Best few returned.
 */
export function suggestSwaps({ plan, meals, recipes, cooksFor, listFor, base, max = 3 }) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const kcal = (id) => (byId[id] && byId[id].macros ? Number(byId[id].macros.kcal) || 0 : 0);
  // batch pots (what other dishes take portions of) aren't meals on their own
  const bases = new Set();
  const byName = Object.fromEntries(recipes.map((r) => [norm(r.name), r.id]));
  const byNameR = Object.fromEntries(recipes.map((r) => [norm(r.name), r]));
  for (const r of recipes) for (const g of r.ingredients || []) if (g.unit === "portion" || PORTION.test(g.item || "")) { const b = byName[norm(String(g.item).replace(PORTION, ""))]; if (b) bases.add(b); }
  const out = [];
  // a dish cooked in a session has a set number of servings: one more of it isn't free
  const cooked = new Set(cooksFor(meals).flatMap((c) => c.recipes));
  for (const m of meals) {
    if (m.off) continue;
    for (const slot of ["breakfast", "lunch", "dinner"]) {
      const cur = m[slot];
      if (!cur || !byId[cur] || cooked.has(cur)) continue;
      for (const r of recipes) {
        if (r.id === cur || r.meal !== byId[cur].meal || bases.has(r.id) || cooked.has(r.id)) continue;
        // don't leave a batch portion uneaten: the new dish needs every batch the old one did
        const need = batchesOf(byId[cur], byNameR).map((b) => b.id), got = batchesOf(r, byNameR).map((b) => b.id);
        if (need.some((id) => !got.includes(id))) continue;
        const k0 = kcal(cur), k1 = kcal(r.id);
        if (!k0 || !k1 || Math.abs(k1 - k0) / k0 > 0.15) continue;
        const trial = meals.map((x) => (x.day === m.day ? { ...x, [slot]: r.id } : x));
        const list = listFor(cooksFor(trial), trial);
        const w = wasteOf(list), cost = list.reduce((a, x) => a + (x.have || x.staple ? 0 : x.price || 0), 0);
        const save = base.value - w.value;
        if (save >= 0.3 && cost <= base.cost + 0.5) out.push({ day: m.day, slot, from: cur, to: r.id, save: Math.round(save * 100) / 100, cost: Math.round((cost - base.cost) * 100) / 100, uses: base.items.filter((i) => !w.items.some((j) => j.key === i.key && j.left >= i.left)).map((i) => i.item) });
      }
    }
  }
  out.sort((a, b) => b.save - a.save);
  // the same swap on several days is one suggestion, listing the days
  const groups = [];
  for (const s of out) {
    const g = groups.find((x) => x.slot === s.slot && x.from === s.from && x.to === s.to && Math.abs(x.save - s.save) < 0.01);
    if (g) { if (!g.days.includes(s.day)) g.days.push(s.day); } else groups.push({ ...s, days: [s.day] });
  }
  const seen = new Set(), best = [];
  for (const g of groups) { const k = g.slot + g.days.join(); if (g.days.some((d) => seen.has(d + g.slot)) || best.some((b) => b.to === g.from || b.from === g.to)) continue; g.days.forEach((d) => seen.add(d + g.slot)); best.push(g); if (best.length >= max) break; }
  return best;
}

/**
 * What's left after the week, to come off the next week's list: the spare of every pack
 * that keeps (not perishable, or keeps two weeks or more), plus older spare not used yet,
 * dropped once it's past its keeping time.
 */
export function leftoversOf(shopping, carry = {}) {
  const out = {};
  const keeps = keepsDays;
  for (const x of shopping) {
    if ((x.have && !x.bought) || x.staple) continue;
    const k = keeps(x.product);
    if (k < 14) continue;
    const old = carry[x.key];
    const oldLeft = old ? Math.max(0, (Number(old.qty) || 0) - (x.fromCarry || 0)) : 0;
    const left = (x.left || 0) + oldLeft;
    const age = x.left ? 0 : (old ? old.age + 7 : 0);
    if (left > 0 && age + 7 <= k) out[x.key] = { qty: left, age, item: x.item, unit: x.unit, keepsDays: k };
  }
  for (const [k, v] of Object.entries(carry)) {
    if (out[k] || shopping.some((x) => x.key === k)) continue;
    const p = v.keepsDays ?? 56;
    if (v.age + 7 + 7 <= p) out[k] = { ...v, age: v.age + 7 };
  }
  return out;
}

// ---------- the whole week ----------
// ---------- term time ----------
/**
 * Terms from the imported timetable: weeks (Mon-Fri) with at least two lessons are term
 * weeks; runs of them with at most one empty week between (reading week) make a term.
 * Returns [{ start: "YYYY-MM-DD" (a Monday), end: "YYYY-MM-DD" (a Friday) }].
 */
export function detectTerms(commitments) {
  const weeks = new Map();
  for (const c of commitments || []) {
    const s = new Date(c.start);
    if (isNaN(s) || s.getDay() === 0 || s.getDay() === 6) continue;
    const mon = addDays(weekStartOf(s), 1);
    const k = isoDate(mon);
    weeks.set(k, (weeks.get(k) || 0) + 1);
  }
  const term = [...weeks.entries()].filter(([, n]) => n >= 2).map(([k]) => k).sort();
  const out = [];
  for (const k of term) {
    const last = out[out.length - 1];
    const mon = new Date(k + "T00:00:00");
    if (last && (mon - new Date(last.lastMon + "T00:00:00")) / 86400000 <= 14) last.lastMon = k;
    else out.push({ firstMon: k, lastMon: k });
  }
  return out.map((t) => ({ start: t.firstMon, end: isoDate(addDays(new Date(t.lastMon + "T00:00:00"), 4)) }));
}
export function inTerm(date, terms) {
  const k = isoDate(date);
  return (terms || []).some((t) => t.start <= k && k <= t.end);
}

/**
 * week: { busy, workStart, workEnd, meals: {day: {slot: id}}, have: {key: true},
 *         custom: [{ id, kind: "busy" | "out", day, start, end, title }] }
 *   A night out's end can run past midnight (end > 1440 means the next morning).
 * library: { recipes, plans: { normal, busy }, gym: { normal, busy }, staples }
 * commitments: timetable entries (already without this planner's own)
 */
export function planWeek({ start, week, library, commitments, settings }) {
  settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  const busy = !!week.busy;
  const mode = busy ? "busy" : "normal";
  const recipes = withExtras(library.recipes || []);
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const events = [];
  const blocks = commitmentsToBlocks(commitments, start);
  const terms = settings.terms && settings.terms.length ? settings.terms : detectTerms(commitments);
  const term = [1, 2, 3, 4, 5].some((d) => inTerm(addDays(start, d), terms));
  const presets = presetsFor(library);
  const { preset, auto } = presetForWeek(presets, week, term);
  const fplan = preset || { cooks: [], days: [], scale: 1, pack: {} };
  const commute = settings.commute;

  // the fixed frame of each day: work on a busy week, otherwise 10 to 5 at uni in term time
  for (const d of WORK_DAYS) {
    if (busy) {
      const ws = Math.min(WORK.start, week.workStart ?? WORK.start), we = Math.max(WORK.end, week.workEnd ?? WORK.end);
      events.push({ kind: "work", day: d, start: ws, end: we, title: "Work" });
    } else if (inTerm(addDays(start, d), terms)) {
      events.push({ kind: "uni", day: d, start: settings.termHours[0], end: settings.termHours[1], title: "Uni" });
    }
  }
  // what the user added: busy time, and nights out (which can run into the next morning)
  for (const c of week.custom || []) {
    const base = { kind: c.kind === "out" ? "out" : "busy", title: c.title || (c.kind === "out" ? "Going out" : "Busy"), custom: c.id };
    events.push({ ...base, day: c.day, start: c.start, end: Math.min(1440, c.end) });
    if (c.end > 1440 && c.day < 7) events.push({ ...base, day: c.day + 1, start: 0, end: c.end - 1440, tail: true });
  }
  // travel to and from the day out: around the first and last of work, uni and lessons
  const away = (d) => blocks.filter((b) => b.day === d && !b.hidden).concat(events.filter((e) => e.day === d && (e.kind === "work" || e.kind === "uni")));
  const span = {};
  for (let d = 0; d < 7; d++) {
    const a = away(d).filter((x) => x.end > 300); // ignore anything ending before 5am (a night out's tail)
    if (!a.length) continue;
    const s0 = Math.min(...a.map((x) => x.start)), e0 = Math.max(...a.map((x) => x.end));
    span[d] = [s0, e0];
    if (commute) {
      events.push({ kind: "travel", day: d, start: Math.max(0, s0 - commute), end: s0, title: "Travel" });
      events.push({ kind: "travel", day: d, start: e0, end: Math.min(1440, e0 + commute), title: "Travel" });
    }
  }

  // sleep: home time after a night out, and the earliest the day can start
  const homeAt = {}; // day -> minutes after midnight that morning
  for (const c of week.custom || []) {
    if (c.kind !== "out") continue;
    const next = c.day + 1, at = c.end > 1440 ? c.end - 1440 : c.end >= 1200 ? 0 : null;
    if (at != null) homeAt[next] = Math.max(homeAt[next] ?? 0, at);
  }
  const sleepMin = settings.sleepHours * 60;
  const needUp = (d) => { // latest wake that still makes the first fixed thing of the day
    const first = [...away(d), ...events.filter((e) => e.day === d && e.kind === "busy")].filter((x) => x.end > 300)
      .sort((x, y) => x.start - y.start)[0];
    if (!first) return null;
    const out = first.kind === "busy" ? 0 : commute;
    return first.start - out - settings.morningPrep;
  };
  const lieIn = (d) => Math.max(settings.freeWake, homeAt[d] != null ? homeAt[d] + sleepMin : 0);
  // nothing is planned before you're up: after a night out a free morning stays free
  for (let d = 0; d < 7; d++) {
    const need = needUp(d);
    const up = need == null ? (homeAt[d] != null ? lieIn(d) : settings.earliest) : Math.min(need, homeAt[d] != null ? lieIn(d) : settings.earliest);
    blocks.push({ day: d, start: 0, end: Math.max(settings.earliest, up + settings.morningPrep / 2), kind: "asleep", hidden: true });
  }

  const taken = () => blocks.concat(events);
  const dayEnd = (d) => (span[d] ? span[d][1] + (commute || 0) : null);

  // starting the week's cooking part way through: the days before are off the plan, the
  // cooks before move to the start day, and every batch shrinks to the days that are left
  const from = Math.max(0, Math.min(6, week.startDay | 0));
  const fromAt = from && week.startAt != null ? week.startAt : 0;
  const meals = weekMeals(fplan, week.meals);
  if (from) for (const m of meals) if (m.day < from) Object.assign(m, { breakfast: null, lunch: null, dinner: null, snacks: [], off: true });
  // meals missed before the shop just aren't bought; after it, their food is spare
  const pre = week.bought ? week.skipBeforeShop || {} : week.skip || {};
  const split = (want) => Object.fromEntries(Object.entries(week.skip || {}).filter(([k]) => want === (k in pre)));
  const droppedPre = applySkips(meals, split(true));
  const planned = meals.map((m) => ({ ...m, snacks: (m.snacks || []).slice(), skipped: m.skipped && { ...m.skipped }, missedIds: m.missedIds && { ...m.missedIds } }));
  const droppedPost = week.bought ? applySkips(meals, split(false)) : [];
  const dropped = droppedPre.concat(droppedPost);
  // once bought, the cooks stay as shopped for; before, they follow what's eaten
  const cookMeals = week.bought ? planned : meals;
  const cooks = from ? startCooks(fplan, cookMeals, recipes, from) : weekCooks(fplan, cookMeals, recipes);
  // what the missed meals would have eaten of each cook: made smaller, unless already bought
  const missedUse = portionUse(droppedPre.map((x) => x.id), recipes);
  if (!from) {
    for (const c of cooks) {
      for (const id of c.recipes) {
        if (!missedUse[id] || (c.fresh && c.fresh[id])) continue; // fresh dishes already count only what's eaten
        const n = Math.max(1, Number(byId[id].servings) || 1), base = (c.mult && c.mult[id] != null ? c.mult[id] : 1) * n;
        c.mult = { ...(c.mult || {}), [id]: Math.max(0, base - Math.round(missedUse[id] * 100) / 100) / n };
      }
      c.recipes = c.recipes.filter((id) => !c.mult || c.mult[id] == null || c.mult[id] > 0.01);
    }
  }
  // after the shop, the missed meals' food is spare: batch portions to freeze or eat later
  const spareDishes = droppedPost;

  // the big shop: the Saturday before, first thing (quiet, and fresh for the Sunday cook);
  // when the week starts late, on the start day, before that day's cook
  const shopDay = from ? from : -1;
  const shopFrom = Math.max(settings.shopAt, fromAt);
  const shop = freeSlot(taken(), shopDay, settings.shopMinutes, shopFrom, 1260) || (from ? null : freeSlot(taken(), -1, settings.shopMinutes, settings.shopAt, settings.earliest));
  if (shop) events.push({ kind: "shop", ...shop, title: "Food shop" });

  const carry = (week && week.ignoreCarry) ? {} : (arguments[0].carry || {});
  let shopping = shoppingList(cooks.filter((c) => c.recipes.length), meals, recipes, fplan.scale || 1, library.staples || [], withExtraProducts(library.products) || null, from ? from + 3 : 4, carry);
  for (const x of shopping) x.have = !!(week.have && week.have[x.key]);
  if (week.bought) shopping = boughtList(shopping, week.bought);
  // spare that won't keep: stretched into this week's recipes, and swaps that use it up
  const waste = wasteOf(shopping);
  const listFor = (cs, ms) => {
    const l = shoppingList(cs, ms, recipes, fplan.scale || 1, library.staples || [], withExtraProducts(library.products) || null, from ? from + 3 : 4, carry);
    for (const x of l) x.have = !!(week.have && week.have[x.key]);
    return l;
  };
  const cooksFor = (ms) => (from ? startCooks(fplan, ms, recipes, from) : weekCooks(fplan, ms, recipes));
  const swaps = library.products && waste.value > 0.3 && !arguments[0].noSwaps && !week.bought
    ? suggestSwaps({ meals, recipes, cooksFor, listFor, base: { ...waste, cost: shopping.reduce((a, x) => a + (x.have || x.staple ? 0 : x.price || 0), 0) } })
    : [];

  for (const c of cooks) {
    const rs = c.recipes.map((id) => byId[id]);
    const mins = cookMinutes(rs) + (c.box ? Math.ceil((c.box * 3) / 15) * 15 : 0); // 3 min to box each packed lunch
    const title = rs.length > 2 ? `Cook: ${rs.length} dishes` : `Cook ${rs.map((r) => r.name).join(" + ")}`;
    let slot;
    const d = c.day;
    const late = dayEnd(d);
    if (d === 0 || d === 6) {
      slot = freeSlot(taken(), d, mins, settings.weekendCookFrom, 1320) || freeSlot(taken(), d, mins, settings.weekendCookFrom, 600);
    } else if (late != null && late + 15 > settings.dinnerAt - mins) {
      slot = freeSlot(taken(), d, mins, Math.ceil((late + 15) / 15) * 15, 1395);
    } else {
      const want = Math.floor((settings.dinnerAt - mins) / 15) * 15;
      slot = freeSlot(taken(), d, mins, want, 1380) || freeSlot(taken(), d, mins, want, settings.earliest);
    }
    if (!slot) slot = freeSlot(taken(), d, mins, 1080, 1410) || freeSlot(taken(), d, mins, 1080, 600); // anywhere that day
    const after = d === shopDay && shop ? shop.end + 15 : d === from ? fromAt : 0; // cook once the food is in
    if (slot && slot.start < after) slot = freeSlot(taken(), d, mins, Math.ceil(after / 15) * 15, 1425);
    // no room after the shop that day: the next evening that has it
    for (let n = d + 1; !slot && from && n <= 6; n++) slot = freeSlot(taken(), n, mins, n === 6 ? settings.weekendCookFrom : 1080, 1410) || freeSlot(taken(), n, mins, 1080, 600);
    if (slot) events.push({ kind: "cook", ...slot, title, recipes: c.recipes, mult: c.mult, box: c.box || 0, fresh: c.fresh || {} });
  }

  // fresh dishes made at mealtime (pasta on a portion of bolognese, eggs on toast): their
  // minutes go on the timetable. Reheats and things put together in a minute or two don't.
  // Packed lunches are already in a cook; a lunch while out at uni or work is eaten there.
  for (const m of meals) {
    if (m.off) continue;
    const d = m.day, inCook = new Set(cooks.filter((c) => c.day <= d).flatMap((c) => c.recipes.filter((id) => !(c.fresh && c.fresh[id])))); // cooked already: a leftover, reheated
    const lr = byId[m.lunch], lm = freshMinutes(lr);
    const outAtLunch = span[d] && span[d][0] < 780 && span[d][1] > 780;
    if (lm && !(fplan.pack || {})[d] && !outAtLunch && !inCook.has(lr.id)) {
      const slot = freeSlot(taken(), d, lm, 750, 900) || freeSlot(taken(), d, lm, 735, 660);
      if (slot) events.push({ kind: "meal", meal: "lunch", ...slot, title: `Lunch: ${lr.name}`, recipes: [lr.id] });
    }
    const dr = byId[m.dinner], dm = freshMinutes(dr);
    if (dm && !inCook.has(dr.id)) {
      const late = dayEnd(d), want = Math.max(Math.floor((settings.dinnerAt - dm) / 15) * 15, late != null ? Math.ceil((late + 15) / 15) * 15 : 0);
      const slot = freeSlot(taken(), d, dm, want, 1395) || freeSlot(taken(), d, dm, want, 1020);
      if (slot) events.push({ kind: "meal", meal: "dinner", ...slot, title: `Dinner: ${dr.name}`, recipes: [dr.id] });
    }
  }

  // a midweek top-up for fresh things eaten Thursday on (only with the store data)
  if (from <= 1 && shopping.some((x) => x.store === "Co-op" && !(week.have && week.have[x.key]))) {
    const d = 3, late = dayEnd(d);
    const top = freeSlot(taken(), d, 30, late != null ? Math.ceil((late + 15) / 15) * 15 : 1050, 1290) || freeSlot(taken(), d, 30, 1050, 600);
    if (top) events.push({ kind: "shop", ...top, title: "Co-op top-up", store: "Co-op" });
  }

  // gym last: the quiet time that's left
  const sessions = (library.gym && library.gym[mode]) || [];
  const gym = scheduleGym(settings, taken(), sessions);
  events.push(...gym);

  // water: what the shops can carry next to the food, then short runs for the rest
  const tripsFor = [];
  if (shop) {
    const lidl = shopping.filter((x) => !x.store || x.store === "Lidl" || x.store === "Sainsbury's");
    tripsFor.push({ day: shop.day, store: "Lidl", kg: groceryKg(lidl) });
  }
  const topEv = events.find((e) => e.kind === "shop" && e.store === "Co-op");
  if (topEv) tripsFor.push({ day: topEv.day, store: "Co-op", kg: groceryKg(shopping.filter((x) => x.store === "Co-op")) });
  const water = planWater(settings, gym.map((g) => g.day), tripsFor, from);
  for (const b of water.buys) {
    if (!b.run) continue;
    const mins = RUN_MINUTES[b.store] || 25;
    const away = awayTimes(events, blocks, settings);
    let slot = null;
    for (let d = b.day; d >= -1 && !slot; d--) slot = placeRun(d, mins, b.store, taken(), away);
    if (slot) { b.day = slot.day; events.push({ kind: "water", ...slot, title: `Water: ${b.store}`, store: b.store, bottles: b.bottles, product: b.product }); }
  }

  const useBy = useByFor(start, shopping, cooks, meals, recipes, (x) => (x.store === "Co-op" && topEv ? topEv.day : shop ? shop.day : shopDay));

  // laundry, every other week: three trips down, lined up with heading out or coming back
  let laundry = null;
  if (isLaundryWeek(start, week, settings)) {
    const notCook = blocks.concat(events.filter((e) => e.kind !== "cook"));
    laundry = planLaundry(settings, busy, notCook, awayTimes(events, blocks, settings));
    if (laundry) events.push(...laundry.events);
  }
  // bins: with a laundry trip, on the way out, or a few minutes in the evening
  const bins = planBins(settings, blocks.concat(events.filter((e) => e.kind !== "cook")), awayTimes(events, blocks, settings), laundry ? laundry.events : []);
  for (const b of bins) {
    if (b.with) { b.with.title += ", bins"; b.with.bins = true; }
    else events.push({ kind: "laundry", chore: "bins", day: b.day, start: b.start, end: b.end, title: "Bins down", onWay: b.onWay });
  }

  // alarms: in time for the first thing that needs you up (a morning gym session included);
  // a free morning gets the usual lie-in, longer after a night out. Bedtime is the alarm
  // minus the hours of sleep you want, the night before.
  const sleep = [];
  for (let d = 0; d <= 7; d++) {
    let need = d < 7 ? needUp(d) : null;
    const g = d < 7 ? gym.find((e) => e.day === d && e.start < 720) : null;
    if (g) {
      const forGym = g.start - settings.gymTravel - Math.round(settings.morningPrep / 2);
      need = need == null ? forGym : Math.min(need, forGym);
    }
    const free = homeAt[d] != null ? lieIn(d) : settings.freeWake;
    const alarm = Math.max(0, Math.floor((need == null ? free : Math.min(need, free)) / 5) * 5);
    const bed = alarm - sleepMin; // minutes relative to that day's midnight (negative: the evening before)
    const home = homeAt[d] ?? null;
    sleep.push({ day: d, alarm, bed, out: home != null, home, short: home != null && alarm - home < sleepMin, why: need != null && need <= free ? (g && need === g.start - settings.gymTravel - Math.round(settings.morningPrep / 2) ? "gym" : "day") : home != null ? "lie-in" : "free" });
  }

  // a fresh breakfast: made in the first minutes after the alarm, inside the morning's time
  for (const m of meals) {
    const r = !m.off && byId[m.breakfast], mins = freshMinutes(r);
    if (!mins) continue;
    const st = Math.ceil((sleep[m.day].alarm + 15) / 5) * 5;
    events.push({ kind: "meal", meal: "breakfast", day: m.day, start: st, end: st + mins, title: `Breakfast: ${r.name}`, recipes: [r.id] });
  }

  // what using up the packs adds to an average day
  const stretch = stretchOf(shopping), stretchAvg = { kcal: 0, protein: 0 };
  const on = meals.filter((m) => !m.off);
  for (const m of on) for (const id of [m.breakfast, m.lunch, m.dinner, ...(m.snacks || [])]) {
    if (!byId[id]) continue;
    const x = stretchMacros(byId[id], recipes, fplan.scale || 1, stretch);
    stretchAvg.kcal += x.kcal / on.length; stretchAvg.protein += x.protein / on.length;
  }

  events.sort((a, b) => a.day - b.day || a.start - b.start);
  return {
    events, blocks: blocks.filter((b) => !b.hidden), meals, cooks, shopping, sleep, terms,
    term, from, fromAt, carry, waste, stretch, stretchAvg, useBy, swaps, dropped, spareDishes, shopped: !!week.bought, leftovers: leftoversOf(shopping, carry), water, laundry, bins, laundryWeek: isLaundryWeek(start, week, settings), presets, preset: fplan, presetAuto: auto, pack: fplan.pack || {},
    products: withExtraProducts(library.products) || null, scale: fplan.scale || 1, missedGym: sessions.length - gym.length, mode,
  };
}

// ---------- the Food project's export ----------
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";

/** Split "A, B, Salmon, potato and broccoli traybake" into recipe ids, longest names first. */
export function matchNames(text, recipes) {
  const sorted = recipes.slice().sort((a, b) => b.name.length - a.name.length);
  const out = [];
  let s = String(text || "").trim();
  while (s) {
    s = s.replace(/^[,\s]+/, "").replace(/^and\s+/i, "");
    if (!s) break;
    const r = sorted.find((x) => s.toLowerCase().startsWith(x.name.toLowerCase()));
    if (r) { out.push(r.id); s = s.slice(r.name.length); continue; }
    const i = s.indexOf(","); // not a recipe we know: skip that piece
    s = i < 0 ? "" : s.slice(i + 1);
  }
  return out;
}

/** The plan text ("Cook sessions: Sunday: …; Day by day (…): Sun: a / b / c / d, e; …") -> structure. */
export function parsePlanText(text, recipes) {
  const t = String(text || "");
  const scale = Number((t.match(/scaled x\s*([\d.]+)/i) || [])[1]) || 1;
  const cooks = [];
  const cs = t.match(/Cook sessions:\s*(.*?)\.\s*Day by day/is);
  if (cs) {
    for (const part of cs[1].split(";")) {
      const m = part.trim().match(/^(\w+)(?:\s+(\w+))?:\s*(.*)$/s);
      if (!m) continue;
      const day = LONG_DAYS.indexOf(m[1].toLowerCase());
      if (day < 0) continue;
      cooks.push({ day, when: m[2] || null, recipes: matchNames(m[3], recipes) });
    }
  }
  const days = [];
  const dd = t.match(/Day by day[^:]*:\s*(.*)$/is);
  if (dd) {
    const re = /(Sun|Mon|Tue|Wed|Thu|Fri|Sat):\s*(.*?)(?=;\s*(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat):|\.\s+[A-Z]|$)/gs;
    for (const m of dd[1].matchAll(re)) {
      const [b, l, dn, sn] = m[2].split(" / ").map((x) => x.trim());
      const one = (x) => matchNames(x, recipes)[0] || null;
      days.push({ day: DAY_NAMES.indexOf(m[1]), breakfast: one(b), lunch: one(l), dinner: one(dn), snacks: matchNames(sn, recipes) });
    }
  }
  return { scale, cooks, days };
}

/** "Upper A (Mon) - chest and back, heavier" -> "Upper A". */
export const shortSession = (n) => String(n || "").split(" - ")[0].replace(/\s*\((mon|tue|wed|thu|fri|sat|sun)\w*\)\s*/i, " ").trim();

/** The extras file's fast food and drinks, for logging what was eaten instead. */
function quickFrom(data) {
  const f = data.fast_food || {}, d = data.drinks || {};
  const one = (x, group) => ({ name: String(x.name), group, ...Object.fromEntries(Object.keys(PER).map((k) => [k, Number(x[k]) || 0])), ...(x.units ? { units: Number(x.units) || 0 } : {}) });
  return [...(f.items || []).map((x) => one(x, f.chain || "Fast food")), ...(d.items || []).map((x) => one(x, "Drinks"))];
}

/** The extras file: products (pack sizes, prices, which store stocks them) and stores. */
export function importExtras(data) {
  return {
    products: (data.products && data.products.items) || [],
    stores: data.stores || [],
    ...(quickFrom(data).length ? { quick: quickFrom(data) } : {}),
  };
}
export const isExtras = (data) => !!(data && (data.products || data.stores) && !data.recipes);

/** Turn the Food project's food-export.json into the planner's library and settings. */
export function importExport(data) {
  const recipes = (data.recipes || []).map((r, i) => ({
    id: r.id || slug(r.name) + "-" + i,
    name: r.name || `Recipe ${i + 1}`,
    minutes: Number(r.minutes) || 0,
    servings: Number(r.servings) || 1,
    meal: r.meal || "dinner",
    tags: (r.tags || []).map((t) => String(t).toLowerCase()),
    ingredients: (r.ingredients || []).map((g) => (typeof g === "string"
      ? { item: g, qty: 0, unit: "", aisle: "other" }
      : { item: g.item || g.name || "", qty: Number(g.qty) || 0, unit: g.unit || "", aisle: (g.aisle || "other").toLowerCase() })),
    method: r.method || "",
    macros: r.macros || null,
  }));
  const plan = (p) => (p && typeof p === "object" ? p : parsePlanText(p, recipes));
  const sess = (l) => (l || []).map((s) => ({ name: s.name || "Session", short: shortSession(s.name), minutes: Number(s.minutes) || 60, exercises: s.exercises || [] }));
  const g = data.gym || {};
  const hours = (s, dflt) => (typeof s === "string" && /\d{1,2}:\d\d\s*-\s*\d{1,2}:\d\d/.test(s) ? s.split("-").map((x) => toMin(x.trim())) : dflt);
  const oh = g.opening_hours || {};
  return {
    library: {
      recipes,
      plans: { normal: plan(data.food_plans?.normal), busy: plan(data.food_plans?.busy) },
      gym: { normal: sess(g.normal), busy: sess(g.busy), home: sess(g.home) },
      staples: (data.shopping && data.shopping.pantry_staples_always_have) || [],
      targets: data.targets ? { kcal: Number(data.targets.kcal) || null, protein: Number(data.targets.protein) || null } : null,
      shop: (data.shopping && data.shopping.preferred_shop) || "",
      gymName: g.gym_name || "",
      importedAt: Date.now(),
    },
    settings: {
      people: Number(data.people) || 1,
      gymTravel: g.travel_minutes != null ? Number(g.travel_minutes) : DEFAULT_SETTINGS.gymTravel,
      gymHours: {
        weekday: hours(oh.weekdays, DEFAULT_SETTINGS.gymHours.weekday),
        sat: hours(oh.sat, DEFAULT_SETTINGS.gymHours.sat),
        sun: hours(oh.sun, DEFAULT_SETTINGS.gymHours.sun),
      },
    },
  };
}
