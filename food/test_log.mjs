// node food/test_log.mjs
import assert from "node:assert/strict";
import { macrosOf, cookedMacros, mealInfo, dayTotals, gapTo, suggest, cookId, eatenSoFar, fullTargets } from "./log.js";
import { planWeek, importExport, importExtras, addDays, isoDate } from "./planner.js";
import { withExtras } from "./presets.js";
import { phoneSnapshot } from "./phone.js";

const per = (kcal, pro_g) => ({ kcal_kcal: kcal, pro_g, carb_g: 0, fat_g: 0, fib_g: 0 });
const g = (item, qty, unit = "g") => ({ item, qty, unit, aisle: "other" });
const start = new Date(2026, 11, 20), D = (n) => isoDate(addDays(start, n));
const R = [
  { id: "pot", name: "Chilli pot", minutes: 50, servings: 4, meal: "dinner", ingredients: [g("beef mince", 1000), g("mystery", 10)], method: "", macros: { kcal: 294, protein: 54.8 } },
  { id: "bowl", name: "Chilli bowl", minutes: 5, servings: 1, meal: "dinner", ingredients: [{ item: "Chilli pot (portion of batch recipe)", qty: 1, unit: "portion" }, g("yogurt", 50)], method: "", macros: { kcal: 319, protein: 58 } },
  { id: "eggs", name: "Eggs", minutes: 8, servings: 1, meal: "breakfast", ingredients: [g("free range eggs", 2, "egg")], method: "", macros: { kcal: 166, protein: 16.4 } },
  { id: "yog", name: "Yogurt pot", minutes: 1, servings: 1, meal: "snack", ingredients: [g("yogurt", 200)], method: "", macros: { kcal: 100, protein: 12.8 } },
  { id: "nuts", name: "Nuts", minutes: 0, servings: 1, meal: "snack", ingredients: [g("almonds", 25)], method: "", macros: { kcal: 149, protein: 6.3 } },
];
const products = [
  { name: "Beef mince", label_basis: "cooked", cooked_yield: 0.7, per_100: per(168, 31.3), perishable: false },
  { name: "Free range eggs", label_basis: "raw", cooked_yield: 1, per_100: per(143, 14.1), perishable: false },
  { name: "Yogurt", label_basis: "as sold", cooked_yield: 1, per_100: per(50, 6.4), perishable: false },
];
const days = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, breakfast: "eggs", lunch: null, dinner: "bowl", snacks: ["yog"] }));
const library = { recipes: R, products, plans: { normal: { scale: 1, cooks: [{ day: 0, recipes: ["pot"] }], days } }, gym: {}, staples: [] };
const snap = (week = {}) => { const p = planWeek({ start, week: { preset: "normal", ...week }, library, commitments: [], settings: {} }); return { ...phoneSnapshot(p, start, withExtras(R), { ...p }, []), targets: { kcal: 2671, protein: 167 } }; };
const base = snap();
const ctx = (log = {}, s = base) => ({ ...s, log });
const near = (a, b, tol = 0.6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≈ ${b}`);

{ // blank boxes are the recipe's amounts
  near(cookedMacros(ctx(), "pot", D(0), {}).kcal, 294);
  near(cookedMacros(ctx(), "pot", D(0), { "beef mince|g": "" }).kcal, 294);
  // 100 g more raw mince over 4 portions: 100 × 0.7 × 1.68 / 4
  near(cookedMacros(ctx(), "pot", D(0), { "beef mince|g": 1100 }).kcal, 294 + 29.4);
  near(cookedMacros(ctx(), "pot", D(0), { "beef mince|g": 0, "mystery|g": 500 }).kcal, 0, 1);
  near(cookedMacros(ctx(), "pot", D(0), {}, 5).kcal, (294 * 4) / 5); // it made five portions
  near(cookedMacros(ctx(), "eggs", D(1), { "free range eggs|egg": 3 }).kcal, 166 + 82.9);
}
{ // the pot's real amounts reach every meal made from it, not the ones before
  const per = cookedMacros(ctx(), "pot", D(1), { "beef mince|g": 1200 });
  const log = { [cookId(D(1), "pot")]: { id: cookId(D(1), "pot"), r: "pot", date: D(1), per } };
  near(macrosOf(ctx(log), "bowl", D(3)).kcal, 319 + 58.8);
  near(macrosOf(ctx(log), "bowl", D(0)).kcal, 319);
  near(gapTo(ctx(log), D(2)).kcal, 2 * 58.8);
  // changing it again starts from the recipe, not from the last entry
  near(cookedMacros(ctx(log), "pot", D(1), { "beef mince|g": 1200 }).kcal, per.kcal);
  // eggs made fresh: only that day
  const e = { [cookId(D(1), "eggs")]: { id: cookId(D(1), "eggs"), r: "eggs", date: D(1), per: { kcal: 250, protein: 25 } } };
  near(macrosOf(ctx(e), "eggs", D(1)).kcal, 250); near(macrosOf(ctx(e), "eggs", D(2)).kcal, 166);
}
const doc = (n, slot, x) => ({ [`${D(n)}:${slot}`]: { id: `${D(n)}:${slot}`, date: D(n), slot, at: 1, ...x } });
{ // something else instead
  const log = doc(1, "dinner", { state: "else", items: [{ name: "Big Mac", kcal: 509, protein: 27, n: 2 }, { name: "Pint", kcal: 182, units: 2.3, n: 1 }] });
  const t = dayTotals(ctx(log), base.days[1]);
  near(t.total.kcal, 166 + 100 + 1200); near(t.planned.kcal, 166 + 100 + 319); near(t.units, 2.3);
  // the same once the Mac has taken the meal off the plan
  const after = snap({ skip: { "1:dinner": "skip" } });
  assert.equal(mealInfo(ctx(log, after), after.days[1], "dinner").id, "bowl");
  near(gapTo(ctx(log, after), D(1)).kcal, gapTo(ctx(log), D(1)).kcal, 1);
  // missed on the Mac with no log entry yet
  assert.equal(mealInfo(ctx({}, after), after.days[1], "dinner").state, "missed");
  near(dayTotals(ctx(doc(1, "dinner", { state: "planned", portions: 1.5 })), base.days[1]).total.kcal, 266 + 319 * 1.5);
  near(dayTotals(ctx(doc(1, "snack", { out: ["yog"], items: [{ r: "nuts", n: 2 }] })), base.days[1]).total.kcal, 485 + 298);
}
{ // closing the gap
  assert.equal(suggest(ctx(), D(2), 600).ok, true, "on plan: nothing to say");
  const missed = ctx(doc(2, "dinner", { state: "missed" }));
  const s = suggest(missed, D(2), 1300);
  assert.equal(s.ok, false); near(s.gap.kcal, -319);
  assert.ok(s.options.length && s.options[0].after.kcal > s.gap.kcal);
  assert.ok(s.options.every((o) => !o.swap), "nothing left to swap once dinner is logged");
  // taking it closes the gap by what it said
  const o = s.options[0];
  const took = ctx({ ...missed.log, ...doc(2, "snack", { items: o.add.map((r) => ({ r, n: 1 })) }) });
  near(gapTo(took, D(2)).kcal, o.after.kcal);
  // far over: leaving a snack out, never adding calories
  const over = suggest(ctx(doc(2, "breakfast", { state: "else", items: [{ name: "Full English", kcal: 1300, protein: 45, n: 1 }] })), D(2), 700);
  assert.ok(over.options.every((x) => x.d.kcal < 0), JSON.stringify(over.options));
  // the week before counts, for the days still inside seven
  near(gapTo({ ...ctx(), past: [{ date: D(-1), kcal: -500, protein: -30 }, { date: D(-6), kcal: -900, protein: 0 }] }, D(1)).kcal, -500);
}
{ // the extras file's fast food and drinks
  const q = importExtras({ products: { items: [] }, fast_food: { chain: "Chain", items: [{ name: "Burger", kcal: 500, protein: 25 }] }, drinks: { items: [{ name: "Pint", kcal: 182, units: 2.3 }] } }).quick;
  assert.deepEqual(q.map((x) => [x.group, x.name, x.kcal, x.units]), [["Chain", "Burger", 500, undefined], ["Drinks", "Pint", 182, 2.3]]);
}
{ // fast food: every order adds up, and the picks follow the meal they replace
  const { fastFoodItems, fastFoodOrders } = await import("./fast-food.js");
  const { fitOrders } = await import("./log.js");
  for (const x of fastFoodItems()) near(x.protein * 4 + x.carbs * 4 + x.fat * 9 + x.fibre * 2, x.kcal, x.kcal * 0.1 + 6); // no typos in the macros
  const o = fastFoodOrders();
  const t = o.find((x) => /3 × Soft Taco/.test(x.name) && /Crunchy/.test(x.name));
  near(t.kcal, 805); near(t.protein, 61);
  assert.ok(o.every((x) => x.protein * 4 / x.kcal >= 0.2), "all high in protein");
  const big = fitOrders(o, { kcal: 800, protein: 60 }), small = fitOrders(o, { kcal: 550, protein: 45 });
  assert.equal(big.length, 6);
  assert.ok(small[0].kcal < big[0].kcal);
}
{ // the diary: ticked or past meals are eaten, the rest is still planned
  const day = base.days[2], T = day.date, all = dayTotals(ctx(), day).total.kcal;
  let e = eatenSoFar(ctx(), day, T, 9 * 60);
  near(e.eaten.kcal, 0); near(e.ahead.kcal, all);
  e = eatenSoFar(ctx(), day, T, 12 * 60); near(e.eaten.kcal, 166); // breakfast's time has passed
  e = eatenSoFar(ctx({ [`${T}:snack`]: { id: `${T}:snack`, had: ["yog"], items: [{ name: "Bar", kcal: 210, n: 1 }] } }), day, T, 9 * 60);
  near(e.eaten.kcal, 310); near(e.ahead.kcal, all - 100);
  e = eatenSoFar(ctx(), day, D(3), 0); near(e.eaten.kcal, all); near(e.ahead.kcal, 0);
  // a snack already ticked can't be left out any more
  const over = (had) => suggest(ctx({ [`${T}:snack`]: { had, items: [{ name: "Steak", kcal: 600, protein: 60, n: 1 }] } }), T, 1000).options.some((o) => o.drop.includes("yog"));
  assert.equal(over([]), true); assert.equal(over(["yog"]), false);
  // something next to the planned meal adds to it, instead of it replaces it
  const it = { name: "Bread", kcal: 90, n: 2 }, b = (state) => mealInfo(ctx({ [`${T}:breakfast`]: { state, items: [it] } }), day, "breakfast").actual.kcal;
  near(b("planned"), 346); near(b("else"), 180); near(b("missed"), 0);
  const t = fullTargets({ kcal: 2671, protein: 167 }); near(t.fat, 89, 0.1); near(t.carbs, 300.5, 0.2);
}
console.log("ok");
