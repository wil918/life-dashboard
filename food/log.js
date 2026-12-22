// What was really eaten: the sums behind "had something else" and real cooking amounts.
// Pure, no DOM and no imports: the planner, the phone page and node all use it.
//
// It works from the phone snapshot (phone.js) and the log (fitness/foodlog.py). A planned
// meal counts as eaten as planned unless the log says otherwise, so only differences need
// logging. The gap is counted against the plan, not a flat daily target, because the
// plan's days differ on purpose and average out to the target.

export const SLOTS = ["breakfast", "lunch", "dinner"];
export const MACROS = ["kcal", "protein", "carbs", "fat", "fibre"];
export const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const zero = () => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 });
/** a + n × b */
export const plus = (a, b, n = 1) => Object.fromEntries(MACROS.map((k) => [k, num(a && a[k]) + num(b && b[k]) * n]));
export const plusDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const cookId = (date, r) => `cook:${date}:${r}`;

const COOK_KEEPS = 10; // days a batch's real amounts apply to meals made from it

/** The real amounts that apply to recipe `id` eaten on `date`, or null. */
export function cookDoc(ctx, id, date) {
  const r = ctx.recipes[id];
  const own = ctx.log[cookId(date, id)];
  if (own && !own.gone) return own;
  if (!r || !(r.batch || r.ahead)) return null; // made fresh: only that day's
  let best = null;
  for (const d of Object.values(ctx.log)) {
    if (d.r !== id || d.gone || !String(d.id).startsWith("cook:") || d.date > date || d.date < plusDays(date, -COOK_KEEPS)) continue;
    if (!best || d.date > best.date) best = d;
  }
  return best;
}

/** One portion of a recipe on a date, with what really went in, its batches included. */
export function macrosOf(ctx, id, date) {
  const r = ctx.recipes[id];
  if (!r) return zero();
  const doc = cookDoc(ctx, id, date);
  if (doc && doc.per) return plus(zero(), doc.per);
  let m = plus(zero(), r.macros);
  for (const p of r.parts || []) {
    const b = p.id && ctx.recipes[p.id];
    const real = b && cookDoc(ctx, p.id, date);
    if (real && real.per) m = plus(plus(m, real.per, num(p.qty)), b.macros, -num(p.qty));
  }
  return m;
}

/**
 * One portion's macros from the real amounts: the recipe's, plus or minus what each
 * ingredient differs by. amounts: { line key: quantity }; one left out, or blank, is the
 * recipe's. portions: how many it really made (blank: the recipe's).
 */
export function cookedMacros(ctx, id, date, amounts = {}, portions = null) {
  const r = ctx.recipes[id];
  const n = r.batch ? num(r.portions) || 1 : 1;
  // the batches in it at their own real amounts, without an earlier entry for this recipe
  const log = Object.fromEntries(Object.entries(ctx.log).filter(([, d]) => d.r !== id));
  let total = plus(zero(), macrosOf({ ...ctx, log }, id, date), n);
  for (const l of r.lines || []) {
    const v = amounts[l.key];
    if (v == null || v === "" || !l.per) continue;
    total = plus(total, l.per, num(v) - l.qty);
  }
  return plus(zero(), total, 1 / (num(portions) > 0 ? num(portions) : n));
}

/** What a logged item adds up to. Recipes follow their real cooking amounts. */
export function itemMacros(ctx, it, date) {
  const one = it.r && ctx.recipes[it.r] ? macrosOf(ctx, it.r, date) : it;
  return plus(zero(), one, it.n == null ? 1 : num(it.n));
}

/** One main meal: what was planned, what the log says, and both in macros. */
export function mealInfo(ctx, day, slot) {
  const m = day.meals || {}, doc = ctx.log[`${day.date}:${slot}`] || null;
  const id = (m.ids && m.ids[slot]) || (m.was && m.was[slot]) || null;
  const state = doc ? doc.state : (m.missed || []).includes(slot) ? "missed" : "planned";
  const items = doc && state !== "missed" ? doc.items || [] : []; // with "planned": had as well as the meal
  const portions = state === "planned" && doc && doc.portions != null ? num(doc.portions) : 1;
  const planned = id && ctx.recipes[id] ? plus(zero(), ctx.recipes[id].macros) : zero();
  let actual = zero();
  if (state === "planned" && id) actual = plus(actual, macrosOf(ctx, id, day.date), portions);
  for (const it of items) actual = plus(actual, itemMacros(ctx, it, day.date));
  return { slot, id, state, items, portions, planned, actual, logged: !!doc, pack: m.pack && slot === "lunch" ? m.pack : null };
}

/** The day's snacks: the planned ones (less any left out) and extras. */
export function snackInfo(ctx, day) {
  const doc = ctx.log[`${day.date}:snack`] || {};
  const ids = (day.meals && day.meals.ids && day.meals.ids.snacks) || [];
  const out = doc.out || [], items = doc.items || [];
  const had = doc.had || []; // ticked before the day is over
  let planned = zero(), actual = zero();
  for (const id of ids) {
    planned = plus(planned, ctx.recipes[id] && ctx.recipes[id].macros);
    if (!out.includes(id)) actual = plus(actual, macrosOf(ctx, id, day.date));
  }
  for (const it of items) actual = plus(actual, itemMacros(ctx, it, day.date));
  return { ids, out, had, items, planned, actual };
}

/** A whole day: { total, planned, meals, snacks, units, counts }. counts: false when it was off the plan. */
export function dayTotals(ctx, day) {
  const meals = SLOTS.map((s) => mealInfo(ctx, day, s)), snacks = snackInfo(ctx, day);
  let total = snacks.actual, planned = snacks.planned;
  for (const m of meals) { total = plus(total, m.actual); planned = plus(planned, m.planned); }
  const units = [...snacks.items, ...meals.flatMap((m) => m.items)].reduce((a, it) => a + num(it.units) * (it.n == null ? 1 : num(it.n)), 0);
  return { date: day.date, total, planned, meals, snacks, units, counts: !!day.meals && !day.meals.off };
}

/**
 * What's been eaten by now and what's still planned. A planned meal counts once it's ticked
 * or its time has passed, a planned snack once it's ticked or the day is over.
 */
export function eatenSoFar(ctx, day, today, nowMin) {
  const t = dayTotals(ctx, day), past = day.date < today, done = {};
  let ahead = zero();
  for (const m of t.meals) {
    done[m.slot] = m.logged || past || (day.date === today && nowMin >= LAST[m.slot]);
    if (!done[m.slot]) ahead = plus(ahead, m.actual);
  }
  for (const id of t.snacks.ids) {
    const d = done[`snack:${id}`] = past || t.snacks.had.includes(id);
    if (!d && !t.snacks.out.includes(id)) ahead = plus(ahead, macrosOf(ctx, id, day.date));
  }
  return { eaten: plus(t.total, ahead, -1), ahead, done, units: t.units };
}

/** The day's targets with carbs and fat worked out when only calories and protein are set: 30% of calories from fat, the rest carbs. */
export function fullTargets(t) {
  const kcal = num(t && t.kcal), protein = num(t && t.protein);
  if (!kcal) return { ...zero(), protein };
  const fat = num(t.fat) || (kcal * 0.3) / 9;
  return { kcal, protein, fat, carbs: num(t.carbs) || Math.max(0, (kcal - protein * 4 - fat * 9) / 4), fibre: num(t.fibre) || 30 }; // fibre: NHS advice for adults
}

/** How far the seven days up to `date` are from the plan (minus: under), and the week's alcohol units. */
export function gapTo(ctx, date) {
  let kcal = 0, protein = 0, units = 0;
  const from = plusDays(date, -6), here = new Set(ctx.days.map((d) => d.date));
  for (const d of ctx.days) {
    if (d.date > date) continue;
    const t = dayTotals(ctx, d);
    units += t.units;
    if (!t.counts || d.date < from) continue;
    kcal += t.total.kcal - t.planned.kcal; protein += t.total.protein - t.planned.protein;
  }
  for (const p of ctx.past || []) if (!here.has(p.date) && p.date >= from && p.date < date) { kcal += num(p.kcal); protein += num(p.protein); }
  return { kcal, protein, units };
}

// the last time each meal is still ahead, as the Food project's planner has it
const LAST = { breakfast: 660, lunch: 960, dinner: 1440 };
const NEAR = { kcal: 150, protein: 10 };
export const onPlan = (g) => Math.abs(g.kcal) < NEAR.kcal && g.protein > -NEAR.protein;

/**
 * What to eat next today to get back to the plan: up to three options, each
 * { add: [ids], drop: [ids], slot, swap, d: {kcal, protein}, after, notes }.
 * One day makes up at most 30% of the daily target; the rest waits for the next days.
 */
export function suggest(ctx, date, nowMin = 0) {
  const day = ctx.days.find((d) => d.date === date);
  if (!day || !day.meals || day.meals.off) return null;
  const gap = gapTo(ctx, date), t = { kcal: num(ctx.targets && ctx.targets.kcal) || 2500, protein: num(ctx.targets && ctx.targets.protein) || 150 };
  if (onPlan(gap)) return { gap, ok: true, options: [] };
  const cap = (v, m) => Math.max(-m, Math.min(m, v));
  const want = { kcal: cap(-gap.kcal, t.kcal * 0.3), protein: cap(-gap.protein, t.protein * 0.3) };
  const info = dayTotals(ctx, day);
  const cost = (d) => Math.abs(want.kcal - d.kcal) / 150 + Math.max(0, want.protein - d.protein) / 10;
  const base = cost(zero());
  const inWeek = (r) => (r.days || []).length > 0;
  const of = (id) => macrosOf(ctx, id, date);
  const had = new Set([...info.snacks.ids.filter((id) => !info.snacks.out.includes(id)), ...info.snacks.items.map((i) => i.r).filter(Boolean)]);

  // snacks to add, and planned ones to leave out or trade when over, or only short of protein
  const snacks = Object.values(ctx.recipes).filter((r) => r.meal === "snack");
  const adds = [[], ...snacks.map((r) => [r.id])];
  for (let i = 0; i < snacks.length; i++) for (let j = i + 1; j < snacks.length; j++) adds.push([snacks[i].id, snacks[j].id]);
  const drops = [[]];
  if (want.kcal < -NEAR.kcal || (want.kcal < NEAR.kcal && want.protein > NEAR.protein)) for (const id of info.snacks.ids) if (!info.snacks.out.includes(id) && !info.snacks.had.includes(id)) drops.push([id]);
  const list = [];
  for (const add of adds) for (const drop of drops) {
    if (!add.length && !drop.length || add.some((id) => drop.includes(id))) continue;
    let d = zero(), c = 0.35 * (add.length + drop.length);
    for (const id of add) { d = plus(d, of(id)); c += (had.has(id) ? 0.3 : 0) + (inWeek(ctx.recipes[id]) ? 0 : 0.5); }
    for (const id of drop) d = plus(d, of(id), -1);
    list.push({ add, drop, d, cost: c + cost(d) });
  }
  // or a different dish for the next meal: only from what's cooked, or made from scratch
  const swaps = [];
  const next = info.meals.find((m) => m.id && m.state === "planned" && !m.logged && !m.pack && nowMin < LAST[m.slot]);
  if (next) {
    const kinds = next.slot === "breakfast" ? ["breakfast"] : ["lunch", "dinner"];
    for (const r of Object.values(ctx.recipes)) {
      if (r.id === next.id || r.batch || !kinds.includes(r.meal)) continue;
      if ((r.parts || []).some((p) => !p.id || !ctx.recipes[p.id] || !ctx.recipes[p.id].ahead)) continue;
      const d = plus(of(r.id), next.actual, -1);
      swaps.push({ add: [], drop: [], slot: next.slot, swap: r.id, d, cost: 0.4 + (inWeek(r) ? 0 : 0.6) + cost(d) });
    }
  }
  const by = (a, b) => a.cost - b.cost;
  list.sort(by); swaps.sort(by);
  const worth = (o) => o && o.cost < base - 0.3;
  const out = [list[0], swaps[0]].filter(worth);
  // a second snack idea that isn't the first one again
  const other = list.find((o) => !o.add.some((id) => list[0].add.includes(id)) && (o.add.length || o.drop.join() !== list[0].drop.join()));
  if (worth(other)) out.push(other);
  return {
    gap, ok: false, target: t,
    options: out.sort(by).map(({ cost: _, ...o }) => ({
      ...o, after: { kcal: gap.kcal + o.d.kcal, protein: gap.protein + o.d.protein },
      notes: [o.add.concat(o.swap || []).some((id) => !inWeek(ctx.recipes[id])) ? "not on this week's list" : "", o.swap && (ctx.recipes[o.swap].parts || []).length ? "uses a cooked portion" : ""].filter(Boolean),
    })),
  };
}

/** Fast food orders nearest to a meal's calories without falling short of its protein, the best `per` of each chain. */
export function fitOrders(orders, meal, per = 2) {
  const miss = (o) => Math.abs(o.kcal - num(meal.kcal)) / 150 + Math.max(0, num(meal.protein) - o.protein) / 10;
  const left = {};
  return (orders || []).slice().sort((a, b) => miss(a) - miss(b)).filter((o) => (left[o.group] = (left[o.group] || 0) + 1) <= per);
}

/** Things to log quickly when nobody knows the numbers. Typical UK portions, my estimates. */
const est = (name, kcal, protein, carbs, fat, fibre) => ({ name, kcal, protein, carbs, fat, fibre, est: true });
export const ESTIMATES = [
  est("Small meal, no idea", 400, 18, 45, 16, 4),
  est("Normal meal, no idea", 700, 30, 75, 30, 6),
  est("Big meal, no idea", 1050, 42, 110, 48, 8),
  est("Supermarket sandwich", 430, 27, 45, 14, 4),
  est("Sushi box", 400, 14, 68, 8, 4),
  est("Chicken burrito", 850, 45, 95, 30, 12),
  est("Doner kebab in pitta", 750, 40, 60, 38, 5),
  est("Chicken shish wrap", 600, 42, 60, 20, 5),
  est("Margherita pizza, 12 inch", 900, 38, 110, 33, 7),
  est("Pepperoni pizza, 12 inch", 1050, 45, 110, 46, 7),
  est("Fish and chips", 1000, 40, 100, 48, 8),
  est("Burger and chips, pub", 1150, 45, 95, 62, 8),
  est("Curry with rice", 950, 45, 95, 40, 7),
  est("Chicken katsu curry", 950, 40, 115, 35, 6),
  est("Chicken chow mein", 750, 38, 85, 28, 6),
  est("Roast dinner", 850, 55, 75, 35, 10),
  est("Full English", 850, 45, 50, 52, 7),
  est("Cheese toastie", 420, 19, 38, 21, 3),
  est("Cereal with milk", 270, 11, 46, 4, 4),
  est("Croissant", 260, 5, 29, 14, 2),
  est("Bag of crisps", 130, 2, 13, 8, 1),
  est("Protein bar", 210, 20, 20, 7, 3),
  est("Protein shake, with water", 120, 24, 3, 2, 0),
  est("Latte, semi skimmed", 130, 9, 12, 5, 0),
];
