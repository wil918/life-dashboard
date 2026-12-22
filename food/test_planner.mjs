// node food/test_planner.mjs
// A small made-up export in the same shape as the Food project's food-export.json.
import assert from "node:assert/strict";
import {
  detectTerms, inTerm, addDays, planWeek, shoppingList, leftoversOf, wasteOf, snapshotBought, weekStartOf, isoDate, hm, importExport, importExtras, isExtras, crowd, parsePlanText,
  findProduct, qtyText, shortSession, DEFAULT_SETTINGS, WORK,
} from "./planner.js";
import { phonePayload, phoneSnapshot, shoppingLines, steps } from "./phone.js";

const g = (item, qty, unit, aisle) => ({ item, qty, unit, aisle });
const portion = (name, qty = 1) => g(`${name} (portion of batch recipe)`, qty, "portion", "other");
const EXPORT = {
  people: 1,
  recipes: [
    { name: "Big pot chilli", minutes: 50, servings: 6, meal: "dinner", tags: ["batch"], ingredients: [g("5% fat beef mince", 1000, "g", "meat"), g("chopped tomatoes (tinned)", 800, "g", "dry"), g("olive oil", 10, "g", "dry")] },
    { name: "Batch rice", minutes: 20, servings: 6, meal: "dinner", tags: ["batch"], ingredients: [g("basmati rice (dry)", 450, "g", "dry")] },
    { name: "Chilli with rice", minutes: 5, servings: 1, meal: "dinner", ingredients: [portion("Big pot chilli"), portion("Batch rice"), g("fat free Greek style yogurt", 30, "g", "dairy")] },
    { name: "Salmon, potato and broccoli traybake", minutes: 30, servings: 2, meal: "dinner", ingredients: [g("salmon fillets", 240, "g", "fish"), g("baby potatoes", 400, "g", "veg")] },
    { name: "Dal", minutes: 35, servings: 6, meal: "dinner", tags: ["batch"], ingredients: [g("red lentils (dry)", 400, "g", "dry")] },
    { name: "Dal with rice", minutes: 5, servings: 1, meal: "dinner", ingredients: [portion("Dal"), portion("Batch rice")] },
    { name: "Eggs on toast", minutes: 8, servings: 1, meal: "breakfast", ingredients: [g("large free range eggs", 2, "egg", "dairy"), g("wholemeal bread", 72, "g", "other")] },
    { name: "Porridge", minutes: 6, servings: 1, meal: "breakfast", ingredients: [g("porridge oats", 60, "g", "dry")] },
    { name: "Yogurt and berries", minutes: 1, servings: 1, meal: "snack", ingredients: [g("fat free Greek style yogurt", 200, "g", "dairy")] },
  ],
  food_plans: {
    normal: "Cook sessions: Sunday: Big pot chilli, Batch rice; Tuesday: Salmon, potato and broccoli traybake. Day by day (breakfast / lunch / dinner / snacks): Sun: Eggs on toast / Chilli with rice / Chilli with rice / Yogurt and berries; Mon: Porridge / Chilli with rice / Chilli with rice / Yogurt and berries; Tue: Porridge / Chilli with rice / Salmon, potato and broccoli traybake / Yogurt and berries; Wed: Porridge / Salmon, potato and broccoli traybake / Chilli with rice / Yogurt and berries; Thu: Porridge / Chilli with rice / Chilli with rice / Yogurt and berries; Fri: Porridge / Chilli with rice / Chilli with rice / Yogurt and berries; Sat: Eggs on toast / Chilli with rice / Chilli with rice / Yogurt and berries. Every portion in this plan is scaled x1.5 from the recipe amounts. Fixed days: Sunday.",
    busy: "One cook on Sunday. Cook sessions: Sunday: Big pot chilli, Batch rice; Thursday evening: Salmon, potato and broccoli traybake. Day by day (breakfast / lunch / dinner / snacks): Sun: Porridge / Chilli with rice / Chilli with rice / Yogurt and berries; Mon: Porridge / Chilli with rice / Chilli with rice / ; Tue: Porridge / Chilli with rice / Chilli with rice / ; Wed: Porridge / Chilli with rice / Chilli with rice / ; Thu: Porridge / Chilli with rice / Salmon, potato and broccoli traybake / ; Fri: Porridge / Salmon, potato and broccoli traybake / Chilli with rice / ; Sat: Eggs on toast / Chilli with rice / Chilli with rice / Yogurt and berries. Every portion is scaled x1.45 from the recipe amounts.",
  },
  gym: {
    opening_hours: { weekdays: "06:00-22:00", sat: "08:00-20:00", sun: "08:00-20:00" },
    travel_minutes: 15,
    normal: [{ name: "Upper A (Mon) - chest and back", minutes: 65, exercises: ["Lat pulldown 3 x 8"] }, { name: "Lower A (Tue) - quads", minutes: 65 }, { name: "Upper B (Thu)", minutes: 70 }, { name: "Lower B (Sat) - hamstrings", minutes: 60 }],
    busy: [{ name: "Busy day 1 - full body", minutes: 40 }, { name: "Busy day 2 - full body", minutes: 40 }],
  },
  shopping: { pantry_staples_always_have: ["olive oil", "basmati rice"] },
};
const EXTRAS = {
  products: { items: [
    { name: "Salmon fillets", perishable: true, sainsburys: { pack_g_or_ml: 480, price_gbp: 9.75 }, coop: { pack_g_or_ml: 220, price: "£4.90" }, lidl: "stocked, price on shelf" },
    { name: "5% fat beef mince", perishable: true, sainsburys: { pack_g_or_ml: 500, price_gbp: 5.19 }, coop: null, lidl: "stocked, about the same" },
    { name: "Fat free Greek style yogurt", perishable: true, sainsburys: { pack_g_or_ml: 1000, price_gbp: 1.85 }, coop: null, lidl: "stocked" },
    { name: "Red lentils", perishable: false, sainsburys: { pack_g_or_ml: 1000, price_gbp: 2.6 }, lidl: "not stocked / not checked" },
    { name: "Olive oil", perishable: false, cupboard_staple: true, lidl: "stocked" },
    { name: "Free range eggs (58g each)", perishable: true, sainsburys: { pack_g_or_ml: 696, price_gbp: 3.4 }, lidl: "stocked" },
  ] },
  stores: [{ key: "lidl", name: "Lidl" }],
};

const start = weekStartOf(new Date(2026, 11, 23)); // Wed 23 Dec 2026 -> Sun 20 Dec
assert.equal(isoDate(start), "2026-12-20");
const fmt = (e) => `${e.day} ${hm(e.start)}-${hm(e.end)} ${e.kind} ${e.title}`;
const clash = (evs) => {
  for (const a of evs) for (const b of evs) if (a !== b && a.day === b.day && a.start < b.end && b.start < a.end) return [fmt(a), fmt(b)];
  return null;
};
// what the planner places (gym, cooking, shopping) never overlaps anything else;
// work, uni and travel are the frame and may lie over lessons
const FLEX = new Set(["gym", "cook", "shop"]);
const flexClash = (p) => {
  const all = p.events.concat(p.blocks);
  for (const a of all.filter((e) => FLEX.has(e.kind))) for (const b of all) if (a !== b && a.day === b.day && a.start < b.end && b.start < a.end) return [fmt(a), fmt(b)];
  return null;
};

// parsing the plan text
const { library, settings } = importExport(EXPORT);
const byName = Object.fromEntries(library.recipes.map((r) => [r.name, r.id]));
const normal = library.plans.normal;
assert.equal(normal.scale, 1.5);
assert.deepEqual(normal.cooks.map((c) => c.day), [0, 2]);
assert.deepEqual(normal.cooks[0].recipes, [byName["Big pot chilli"], byName["Batch rice"]]);
assert.equal(normal.cooks[1].recipes[0], byName["Salmon, potato and broccoli traybake"], "names with commas");
assert.equal(normal.days.length, 7);
assert.equal(normal.days[3].lunch, byName["Salmon, potato and broccoli traybake"]);
assert.deepEqual(normal.days[0].snacks, [byName["Yogurt and berries"]]);
assert.equal(library.plans.busy.cooks[1].when, "evening");
assert.equal(library.plans.busy.cooks[1].day, 4);
assert.equal(library.plans.busy.days[1].snacks.length, 0);
assert.equal(shortSession("Upper A (Mon) - chest and back"), "Upper A");
assert.deepEqual(settings.gymHours.sat, [480, 1200]);

// a lecture Tue 17:00-19:00 and a seminar Thu 10:00-12:00 in the timetable
const commitments = [
  { title: "Lecture", start: "2026-12-22T17:00:00", end: "2026-12-22T19:00:00" },
  { title: "Seminar", start: "2026-12-24T10:00:00", end: "2026-12-24T12:00:00" },
];

// normal week
let p = planWeek({ start, week: { busy: false }, library, commitments, settings });
const gym = p.events.filter((e) => e.kind === "gym");
assert.equal(gym.length, 4);
assert.deepEqual(gym.map((e) => e.title), ["Upper A", "Lower A", "Upper B", "Lower B"], "sessions keep their order");
for (let i = 1; i < gym.length; i++) {
  if (/Lower/.test(gym[i].title) && /Lower/.test(gym[i - 1].title)) assert.ok(gym[i].day - gym[i - 1].day > 1, "no lower days back to back");
}
for (const e of gym) assert.ok(e.crowd <= 50, "gym at a quiet time: " + fmt(e));
assert.equal(flexClash(p), null, "nothing overlaps");
assert.ok(p.events.some((e) => e.kind === "shop" && e.day === -1), "Saturday shop");
const cooks = p.events.filter((e) => e.kind === "cook");
assert.deepEqual(cooks.map((c) => c.day), [0, 2]);
assert.ok(cooks[1].start >= 1140 || cooks[1].end <= 1020, "Tuesday cook dodges the lecture");

// shopping: batches in full, fresh dishes per serving, all x1.5; portions aren't bought
const item = (name) => p.shopping.find((x) => x.item === name);
assert.equal(item("5% fat beef mince").qty, 1500);
assert.equal(item("salmon fillets").qty, 360);
assert.equal(item("porridge oats").qty, 450); // 5 days x 60 g x 1.5
assert.equal(item("fat free Greek style yogurt").qty, 2640); // (7 x 200 + 12 chillies x 30) x 1.5
assert.ok(!p.shopping.some((x) => /portion/.test(x.item)));
assert.ok(item("olive oil").staple && item("basmati rice (dry)").staple, "staples flagged, not dropped");
assert.equal(qtyText(item("large free range eggs")), "6", "eggs counted, unit not repeated");

// busy week
p = planWeek({ start, week: { busy: true }, library, commitments, settings });
const work = p.events.filter((e) => e.kind === "work");
assert.deepEqual(work.map((w) => w.day), [1, 2, 3, 4, 5]);
assert.ok(work.every((w) => w.start === WORK.start && w.end === WORK.end));
const bg = p.events.filter((e) => e.kind === "gym");
assert.deepEqual(bg.map((e) => e.title), ["Busy day 1", "Busy day 2"]);
assert.ok(bg[1].day - bg[0].day >= 2, "busy sessions at least 2 days apart");
const thu = p.events.find((e) => e.kind === "cook" && e.day === 4);
assert.ok(thu && thu.start >= WORK.end, "weekday cook after work");
assert.equal(flexClash(p), null, "nothing during work, classes or travel");
assert.equal(p.scale, 1.45);

// "10am to 8pm minimum": a later start or earlier finish is ignored, longer days are kept
p = planWeek({ start, week: { busy: true, workStart: 660, workEnd: 1140 }, library, commitments: [], settings });
assert.ok(p.events.filter((e) => e.kind === "work").every((w) => w.start === 600 && w.end === 1200));
p = planWeek({ start, week: { busy: true, workStart: 540, workEnd: 1260 }, library, commitments: [], settings });
assert.ok(p.events.filter((e) => e.kind === "work").every((w) => w.start === 540 && w.end === 1260));

// swapping in a dish built on a batch the plan doesn't cook adds that batch to Sunday's cook
p = planWeek({ start, week: { busy: false, meals: { 4: { dinner: byName["Dal with rice"] } }, have: { "red lentils|g": true } }, library, commitments: [], settings });
assert.ok(p.cooks.find((c) => c.day === 0).recipes.includes(byName["Dal"]));
assert.ok(p.shopping.find((x) => x.key === "red lentils|g").have, "ticked items stay ticked");

// stores from the extras file
assert.ok(isExtras(EXTRAS) && !isExtras(EXPORT));
library.products = importExtras(EXTRAS).products;
assert.equal(findProduct("large free range eggs", library.products).name, "Free range eggs (58g each)");
assert.equal(findProduct("salmon fillets", library.products).name, "Salmon fillets");
p = planWeek({ start, week: { busy: true }, library, commitments: [], settings });
const salmon = p.shopping.find((x) => x.item === "salmon fillets");
assert.equal(salmon.store, "Co-op", "fresh fish first needed Thursday comes from the midweek top-up");
assert.ok(p.events.some((e) => e.kind === "shop" && e.store === "Co-op" && e.day === 3 && e.start >= WORK.end), "Co-op top-up after work on Wednesday");
assert.equal(p.shopping.find((x) => x.item === "red lentils (dry)"), undefined, "dal isn't in the busy plan");
assert.equal(p.shopping.find((x) => x.item === "5% fat beef mince").store, "Lidl");
assert.equal(p.shopping.find((x) => x.item === "5% fat beef mince").packs, 3);
assert.equal(p.shopping.find((x) => x.item === "olive oil").staple, true);

// quieter is quieter
assert.ok(crowd(DEFAULT_SETTINGS, 1, 780, 840) < crowd(DEFAULT_SETTINGS, 1, 1080, 1140));
assert.ok(crowd(DEFAULT_SETTINGS, 1, 1080, 1140) > crowd(DEFAULT_SETTINGS, 3, 1080, 1140), "Mondays are worse");
assert.deepEqual(parsePlanText("", []).days, []);

// ---------- term time, alarms, nights out, busy time ----------
// a term of lessons Mon 5 Oct - Fri 11 Dec 2026 with an empty reading week, then spring from 11 Jan
const lessons = [];
const lesson = (date, h0, h1) => lessons.push({ title: "Lecture", start: `${date}T${hm(h0 * 60)}:00`, end: `${date}T${hm(h1 * 60)}:00`, source: "ics" });
for (let w = 0; w < 10; w++) {
  if (w === 5) continue; // reading week
  const mon = addDays(new Date(2026, 9, 5), w * 7);
  lesson(isoDate(addDays(mon, 1)), 11, 13);
  lesson(isoDate(addDays(mon, 3)), 14, 16);
}
for (let w = 0; w < 3; w++) {
  const mon = addDays(new Date(2027, 0, 11), w * 7);
  lesson(isoDate(addDays(mon, 0)), 12, 14);
  lesson(isoDate(addDays(mon, 2)), 9, 10); // an early one, before the 10-5 block
}
const terms = detectTerms(lessons);
assert.deepEqual(terms, [{ start: "2026-10-05", end: "2026-12-11" }, { start: "2027-01-11", end: "2027-01-29" }]);
assert.ok(inTerm(new Date(2026, 10, 2), terms), "reading week is still term");
assert.ok(!inTerm(new Date(2026, 11, 22), terms), "Christmas isn't");

// a term week: 10-5 on weekdays plus lessons, with travel either side
const jan = weekStartOf(new Date(2027, 0, 13)); // Sun 10 Jan 2027
p = planWeek({ start: jan, week: { busy: false }, library, commitments: lessons, settings });
assert.ok(p.term);
const uni = p.events.filter((e) => e.kind === "uni");
assert.deepEqual(uni.map((e) => [e.day, e.start, e.end]), [1, 2, 3, 4, 5].map((d) => [d, 600, 1020]));
const wedTravel = p.events.filter((e) => e.kind === "travel" && e.day === 3);
assert.deepEqual(wedTravel.map((e) => [e.start, e.end]), [[510, 540], [1020, 1050]], "travel before the 9am lesson and after 5pm");
assert.equal(flexClash(p), null, "gym and cooking stay out of uni, lessons and travel");
const al = (d) => p.sleep.find((x) => x.day === d);
assert.equal(al(3).alarm, 540 - 30 - 60, "Wed: 9:00 lesson, 30 min travel, an hour to get ready");
assert.equal(al(1).alarm, 510, "Mon: 10:00 start -> 8:30");
assert.equal(al(3).bed, al(3).alarm - 480, "bedtime 8 hours before");
// outside term: no uni block
p = planWeek({ start: weekStartOf(new Date(2026, 11, 23)), week: { busy: false }, library, commitments: lessons, settings });
assert.ok(!p.term && !p.events.some((e) => e.kind === "uni"));

// a night out on Friday until 2am, with a free Saturday: the alarm moves to 10:00 and the morning stays free
p = planWeek({ start: jan, week: { busy: false, custom: [{ id: "o1", kind: "out", day: 5, start: 1200, end: 1560, title: "Out" }] }, library, commitments: lessons, settings });
const sat = p.sleep.find((x) => x.day === 6);
assert.equal(sat.alarm, 600);
assert.ok(sat.out && !sat.short);
assert.ok(!p.events.some((e) => e.day === 6 && ["gym", "cook", "shop"].includes(e.kind) && e.start < 630), "nothing planned before the lie-in ends");
assert.ok(p.events.some((e) => e.kind === "out" && e.day === 6 && e.end === 120), "the night shows past midnight");
// out on Thursday until 1am with uni on Friday: the alarm stays, flagged short
p = planWeek({ start: jan, week: { busy: false, custom: [{ id: "o2", kind: "out", day: 4, start: 1170, end: 1500 }] }, library, commitments: lessons, settings });
const fri = p.sleep.find((x) => x.day === 5);
assert.equal(fri.alarm, 510);
assert.ok(fri.short);

// busy time added on a day: the plan works around it
const before = planWeek({ start: jan, week: { busy: false }, library, commitments: lessons, settings });
const moved = before.events.find((e) => e.kind === "cook" && e.day >= 1 && e.day <= 5) || before.events.find((e) => e.kind === "cook");
p = planWeek({ start: jan, week: { busy: false, custom: [{ id: "b1", kind: "busy", day: moved.day, start: moved.start - 60, end: moved.end + 60, title: "Dentist" }] }, library, commitments: lessons, settings });
const after = p.events.find((e) => e.kind === "cook" && e.day === moved.day);
assert.ok(after && (after.start >= moved.end + 60 || after.end <= moved.start - 60), "cooking moved out of the busy time");
assert.equal(flexClash(p), null);
// busy first thing pulls the alarm in, with no commute
p = planWeek({ start: jan, week: { busy: false, custom: [{ id: "b2", kind: "busy", day: 0, start: 540, end: 600 }] }, library, commitments: lessons, settings });
assert.equal(p.sleep.find((x) => x.day === 0).alarm, 480);

// your gym's own pattern replaces the typical one where it has readings
const own = { ...DEFAULT_SETTINGS.busyness, byDow: Array.from({ length: 7 }, () => Array(24).fill(null)) };
own.byDow[1][13] = 90; // Mondays at 1pm are packed at your gym
assert.equal(crowd({ ...DEFAULT_SETTINGS, busyness: own }, 1, 780, 840), 90);
assert.equal(crowd({ ...DEFAULT_SETTINGS, busyness: own }, 1, 840, 900), crowd(DEFAULT_SETTINGS, 1, 840, 900), "no reading: the typical value");
// ---------- week presets ----------
{
  const { TERM_PRESETS, presetsFor, presetForWeek, EXTRA_RECIPES } = await import("./presets.js");
  // a library with every dish the term presets name, 500 kcal / 30 g protein each
  const names = new Set();
  for (const t of TERM_PRESETS) {
    for (const c of t.cooks) c.recipes.forEach((n) => names.add(n));
    for (const d of t.days) [d.b, d.l, d.d, ...d.s].forEach((n) => names.add(n));
  }
  const extra = new Set(EXTRA_RECIPES.map((r) => r.name));
  const recipes = [...names].filter((n) => !extra.has(n)).map((n, i) => ({ id: "r" + i, name: n, minutes: 20, servings: 4, meal: "dinner", tags: [], ingredients: [{ item: n + " stuff", qty: 100, unit: "g", aisle: "other" }], macros: { kcal: 500, protein: 30 } }));
  const lib = { recipes, plans: library.plans, gym: library.gym, targets: { kcal: 2700, protein: 170 } };
  const ps = presetsFor(lib);
  const term = ps.find((x) => x.id === "term");
  assert.ok(term && ps.some((x) => x.id === "term-onecook"), "term presets offered when the dishes are there");
  assert.ok(term.days.every((d) => d.breakfast && d.lunch && d.dinner), "every meal resolved, the pasta pot included");
  assert.ok(Math.abs(term.avg.kcal - 2700) < 120, "scaled to the target: " + term.avg.kcal);
  for (const d of [1, 2, 3, 4, 5]) assert.ok(term.pack[d], "weekday lunches are packed");
  assert.ok(!term.pack[0] && !term.pack[6], "weekend lunches aren't");
  assert.equal(presetForWeek(ps, { busy: false }, true).preset.id, "term", "term time picks the term week");
  assert.equal(presetForWeek(ps, { busy: true }, true).preset.id, "busy", "a busy week wins");
  assert.equal(presetForWeek(ps, { busy: false, preset: "term-onecook" }, false).preset.id, "term-onecook", "a picked preset wins");
  assert.ok(!presetsFor(library).some((x) => x.id === "term"), "not offered when most of its dishes are missing");
  const pw = planWeek({ start: new Date(2026, 9, 11), week: { busy: false, preset: "term" }, library: lib, commitments: [], settings });
  assert.equal(pw.preset.id, "term");
  assert.ok(pw.shopping.some((x) => x.item === "wholewheat penne (dry)"), "the pasta pot's penne is on the list");
  assert.equal(pw.cooks.map((c) => c.day).join(","), "0,3,5");
}
// ---------- water and laundry ----------
{
  const { planWater, planLaundry, awayTimes, isLaundryWeek, groceryKg, weekNo } = await import("./chores.js");
  // 2 L a day, +0.5 on gym days; the big shop is heavy, so most comes on runs of at most 12 kg
  const w = planWater({ waterPerDay: 2, waterGym: 0.5, carryKg: 12, waterStore: "Co-op" }, [1, 3], [{ day: -1, store: "Lidl", kg: 9 }]);
  assert.equal(w.perWeek, 15);
  assert.ok(w.litres >= 15, "enough for the week: " + w.litres);
  for (const b of w.buys) assert.ok(b.litres <= 12 || !b.run, "a run never carries more than 12 kg");
  assert.equal(w.buys[0].store, "Lidl"); assert.equal(w.buys[0].bottles, 1, "3 kg spare next to 9 kg of food: one 2 L bottle");
  let stock = 0;
  for (let d = -1; d < 6; d++) { stock += w.buys.filter((b) => b.day === d).reduce((a, b) => a + b.litres, 0); stock -= w.needs[d + 1]; assert.ok(stock >= -1e-9, "never runs out, day " + d); }
  assert.ok(groceryKg([{ qty: 1500, unit: "g" }, { qty: 6, unit: "egg" }, { qty: 2, unit: "", have: true }]) === 1.9);

  // laundry: three trips, the wash and dry times respected, lined up with a gym trip
  const ev = [{ kind: "gym", day: 2, start: 780, end: 845 }];
  const away = awayTimes(ev, [], { gymTravel: 15 });
  const taken = ev.concat([0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, start: 0, end: 480 })));
  const L = planLaundry({}, false, taken, away);
  const [a, b, c] = L.events.map((e) => e.start);
  assert.ok(b - (a + 5) >= 50 && b - (a + 5) <= 40 + 50, "washer: 50 min, then at most the wait");
  assert.ok(c - (b + 5) >= 60, "dryer: 60 min");
  assert.ok(L.onWay >= 1, "at least one trip on the way out or back");
  for (const t of L.events) assert.ok(!(t.day === 2 && t.start < 860 && t.end > 765), "no trip while at the gym");
  // a busy week does it on Sunday
  assert.equal(planLaundry({}, true, taken, away).day, 0);
  // every other week
  const s0 = new Date(2026, 11, 13), s1 = new Date(2026, 11, 20);
  assert.notEqual(isLaundryWeek(s0, {}, {}), isLaundryWeek(s1, {}, {}));
  assert.equal(isLaundryWeek(s0, {}, { laundryParity: weekNo(s0) % 2 }), true);
  const pw = planWeek({ start: s0, week: { busy: false, laundry: true }, library, commitments, settings });
  assert.equal(pw.events.filter((e) => e.kind === "laundry" && !e.chore).length, 3);
  assert.equal(flexClash({ ...pw, events: pw.events.filter((e) => e.kind !== "laundry") }), null, "water runs don't clash");
}
{
  const { planBins } = await import("./chores.js");
  const taken = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, start: 0, end: 480 }));
  const away = [{ day: 2, start: 765, end: 860 }];
  const laundry = [{ kind: "laundry", day: 4, start: 600, end: 605, title: "Laundry in" }];
  const b = planBins({ binsPerWeek: 2 }, taken, away, laundry);
  assert.equal(b.length, 2);
  assert.ok(b.some((x) => x.with === laundry[0]), "rides with the laundry trip");
  assert.ok(b.some((x) => x.day === 2 && x.onWay && x.end === 765), "or on the way out");
  const pw = planWeek({ start: new Date(2026, 11, 13), week: { busy: false, laundry: true }, library, commitments, settings });
  assert.equal(pw.bins.length, 1, "once a week");
}
// ---------- starting the cooking part way through the week ----------
{
  const full = planWeek({ start: new Date(2026, 11, 13), week: { busy: false }, library, commitments: [], settings });
  const late = planWeek({ start: new Date(2026, 11, 13), week: { busy: false, startDay: 3, startAt: 900 }, library, commitments: [], settings });
  assert.equal(late.from, 3);
  assert.ok(late.meals.filter((m) => m.day < 3).every((m) => m.off && !m.lunch), "days before are off the plan");
  const cooks = late.events.filter((e) => e.kind === "cook");
  assert.ok(cooks.length && cooks.every((c) => c.day >= 3), "no cooking before the start");
  const shop = late.events.find((e) => e.kind === "shop" && !e.store);
  assert.equal(shop.day, 3); assert.ok(shop.start >= 900, "shop after the start time");
  assert.ok(cooks.filter((c) => c.day === 3).every((c) => c.start >= shop.end), "cook once the food is in");
  for (const c of cooks) for (const m of Object.values(c.mult || {})) assert.ok(m > 0 && m <= 1);
  const kg = (p) => p.shopping.reduce((a, x) => a + (x.unit === "g" ? x.qty : 0), 0);
  assert.ok(kg(late) < kg(full) * 0.8, "less to buy for 4 days than 7: " + kg(late) + " vs " + kg(full));
  assert.ok(!late.events.some((e) => e.title === "Co-op top-up"), "no top-up the day you shop");
  assert.ok(late.water.buys.every((b) => b.day >= 3), "water from the start day");
}
// ---------- whole store packs, spare carried to the next week, swaps ----------
{
  const products = [
    { key: "cheddar", name: "Mature cheddar", perishable: false, keeps_days: null, sainsburys: null, coop: { product: "Co-op Mature Cheddar 400g", price: "£2.45", pack_g_or_ml: 400 }, lidl: "stocked" },
    { key: "eggs", name: "Large free range eggs", perishable: true, keeps_days: 21, sainsburys: { price_gbp: 3.4, pack_g_or_ml: 696 }, coop: null, lidl: "stocked" },
    { key: "spinach", name: "Baby spinach", perishable: true, keeps_days: 4, sainsburys: { price_gbp: 1.5, pack_g_or_ml: 200 }, coop: null, lidl: "not stocked" },
  ];
  const list = shoppingList([], [{ day: 1, breakfast: "r", lunch: null, dinner: null, snacks: [] }], [{ id: "r", name: "Cheesy eggs", servings: 1, ingredients: [{ item: "mature cheddar", qty: 42, unit: "g" }, { item: "large free range eggs", qty: 2, unit: "egg" }, { item: "baby spinach", qty: 150, unit: "g" }] }], 1, [], products);
  const ch = list.find((x) => x.item === "mature cheddar");
  assert.equal(ch.packs, 1); assert.equal(ch.packSize, 400); assert.equal(ch.price, 2.45, "a whole 400 g block, at its price");
  const eg = list.find((x) => x.item === "large free range eggs");
  assert.equal(eg.packSize, 12, "egg boxes in eggs"); assert.equal(eg.left, 10);
  const left = leftoversOf(list, {});
  assert.equal(left[ch.key].qty, 358, "the rest of the cheese keeps for next week");
  assert.ok(!left[list.find((x) => x.item === "baby spinach").key], "spinach doesn't keep");
  const next = shoppingList([], [{ day: 1, breakfast: "r", lunch: null, dinner: null, snacks: [] }], [{ id: "r", name: "Cheesy eggs", servings: 1, ingredients: [{ item: "mature cheddar", qty: 42, unit: "g" }] }], 1, [], products, 4, left);
  assert.ok(next[0].covered && !next[0].packs, "next week takes it from the spare: nothing to buy");
  const w = wasteOf(list);
  assert.equal(w.items.length, 1); assert.equal(w.items[0].item, "baby spinach"); assert.ok(Math.abs(w.items[0].factor - 400 / 150) > 0 && w.items[0].factor <= 1.5);
}
// ---------- missed meals ----------
{
  const st = new Date(2026, 11, 13);
  const base = planWeek({ start: st, week: { busy: false }, library, commitments: [], settings, noSwaps: true });
  const day = base.meals.find((m) => m.day === 2 && m.lunch);
  // before the shop: a missed meal isn't bought, and batch dishes shrink
  const sk = planWeek({ start: st, week: { busy: false, skip: { ["2:lunch"]: "skip" } }, library, commitments: [], settings, noSwaps: true });
  assert.equal(sk.meals.find((m) => m.day === 2).lunch, null);
  assert.equal(sk.dropped[0].id, day.lunch);
  const tot = (p) => p.shopping.reduce((a, x) => a + (x.unit === "g" ? x.qty : 0), 0);
  assert.ok(tot(sk) < tot(base), "less to buy");
  // today's case: shopping today (Wed), breakfast and lunch eaten out
  const today = planWeek({ start: st, week: { busy: false, startDay: 3, startAt: 1020, skip: { "3:breakfast": "skip", "3:lunch": "skip" } }, library, commitments: [], settings, noSwaps: true });
  const noSkip = planWeek({ start: st, week: { busy: false, startDay: 3, startAt: 1020 }, library, commitments: [], settings, noSwaps: true });
  assert.ok(tot(today) < tot(noSkip), "the missed breakfast and lunch aren't bought");
  assert.ok(today.events.some((e) => e.kind === "shop" && e.day === 3 && e.start >= 1020), "shop after you're back");
  // after the shop: the list stays as bought, the missed meal's food shows as spare
  const bought = snapshotBought(base.shopping);
  const after = planWeek({ start: st, week: { busy: false, bought, skip: { ["2:lunch"]: "skip" } }, library, commitments: [], settings, noSwaps: true });
  assert.ok(after.shopped && after.shopping.every((x) => !x.extra || x.staple), "nothing new to buy");
  assert.ok(after.shopping.some((x) => x.bought && x.left > 0), "spare from the missed meal");
  assert.deepEqual(after.cooks.map((c) => c.recipes.length), base.cooks.map((c) => c.recipes.length), "the cooks stay as shopped for");
  // push: the missed meal moves along a day, the last one falls off
  const push = planWeek({ start: st, week: { busy: false, bought, skip: { ["2:lunch"]: "push" } }, library, commitments: [], settings, noSwaps: true });
  assert.equal(push.meals.find((m) => m.day === 3).lunch, day.lunch, "Tuesday's lunch is eaten Wednesday");
  assert.equal(push.dropped.length, 1); assert.ok(push.dropped[0].fellOff);
  assert.equal(push.dropped[0].id, base.meals.find((m) => m.day === 6).lunch, "Saturday's lunch is the spare one");
}

// ---------- phone: Reminders/Calendar payload and the phone page's snapshot ----------
{
  const p = planWeek({ start, week: { busy: false, skip: { "1:lunch": "skip" } }, library, commitments, settings });
  const lines = shoppingLines(p, ["Lidl", "Sainsbury's", "Co-op"]);
  assert.ok(lines.length > 0 && lines.every((x) => x.key && x.store && x.text));
  const pay = phonePayload(p, start, library.recipes, settings, ["Lidl", "Sainsbury's", "Co-op"], { listName: "Shop" });
  assert.equal(pay.week, isoDate(start)); assert.equal(pay.to, isoDate(addDays(start, 7))); assert.equal(pay.listName, "Shop");
  assert.equal(pay.reminders.length, lines.filter((x) => !x.have).length);
  assert.ok(pay.events.some((e) => e.title.startsWith("Gym: ")), "gym sessions go to the calendar");
  const cook = pay.events.find((e) => /Big pot chilli/.test(e.notes || ""));
  assert.ok(cook && /- 1\.5 kg 5% fat beef mince \(all you bought\)/.test(cook.notes), "a cook carries its amounts, whole packs used");
  const meals = pay.events.filter((e) => e.allDay);
  assert.equal(meals.length, 7); assert.match(meals[0].start, /^\d{4}-\d\d-\d\d$/);
  assert.ok(pay.events.every((e) => /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d)?)?$/.test(e.start) && e.end > e.start));
  assert.equal(phonePayload(p, start, library.recipes, settings, [], { calendar: false }).events, undefined);
  const snap = phoneSnapshot(p, start, library.recipes, settings, ["Lidl"]);
  assert.equal(snap.days.length, 7);
  assert.deepEqual(snap.days[1].meals.missed, ["lunch"], "a missed meal shows on the phone");
  assert.ok(snap.days.some((d) => d.events.some((e) => e.kind === "gym" && /^\d\d:\d\d$/.test(e.from))));
  assert.ok(JSON.stringify(snap).length < 200000);
  assert.deepEqual(steps("1. Boil 11 minutes, peas for the last 3. 2. Drain. 3. Mix."), ["Boil 11 minutes, peas for the last 3.", "Drain.", "Mix."]);
  assert.deepEqual(steps("1. Peas for the last 2. Drain. 2. Mix, cut into 3."), ["Peas for the last 2. Drain.", "Mix, cut into 3."]);
  assert.deepEqual(steps("Just eat it."), ["Just eat it."]); assert.deepEqual(steps(undefined), []);
  // the whole library goes along, also what this week doesn't cook
  assert.deepEqual(snap.library, library.recipes.map((r) => r.id));
  assert.ok(snap.library.every((id) => snap.recipes[id] && snap.recipes[id].name));
  const rec = (name) => Object.values(snap.recipes).find((r) => r.name === name);
  assert.equal(rec("Dal").made, "Not in this week's plan. Takes 35 min, makes 6 portions.");
  assert.deepEqual(rec("Dal").days, []);
  assert.match(rec("Big pot chilli").made, /^Batch cooked Sun/);
  assert.ok(rec("Chilli with rice").days.length > 0 && !/Not in/.test(rec("Chilli with rice").made));
}

// ---------- honey in the overnight oats, snack amounts ----------
{
  const { withExtras } = await import("./presets.js");
  const { amountsText } = await import("./phone.js");
  const jar = { id: "r1", name: "Overnight oats jars", servings: 4, meal: "breakfast", ingredients: [g("porridge oats", 240, "g", "dry"), g("fat free Greek style yogurt", 600, "g", "dairy")], macros: { kcal: 376 } };
  const [t] = withExtras([jar]);
  assert.equal(t.ingredients.find((x) => /oats/.test(x.item)).qty, 208);
  assert.equal(t.ingredients.find((x) => /honey/.test(x.item)).qty, 40);
  assert.equal(t.macros.kcal, 376, "same calories");
  assert.deepEqual(withExtras(withExtras([jar]))[0].ingredients, t.ingredients, "applied once");
  const [bp] = withExtras([{ id: "bp", name: "Banana porridge", servings: 1, ingredients: [g("porridge oats", 50, "g", "dry"), g("banana", 100, "g", "veg")], macros: { kcal: 391 } }]);
  assert.equal(bp.ingredients.find((x) => /oats/.test(x.item)).qty, 42); assert.equal(bp.macros.kcal, 391);
  assert.ok(bp.ingredients.some((x) => /honey/.test(x.item)));
  const [tb] = withExtras([{ id: "tb", name: "Salmon, potato and broccoli traybake", servings: 2, ingredients: [g("baby potatoes", 400, "g", "veg"), g("broccoli", 300, "g", "veg")], macros: { kcal: 512 } }]);
  assert.ok(!tb.ingredients.some((x) => /baby/.test(x.item)) && tb.ingredients[0].item === "sweet potato" && tb.macros.kcal === 512);
  assert.equal(amountsText({ ingredients: [g("whole almonds", 25, "g", "dry")] }, 1.4), "35g whole almonds");
}

// ---------- cooking time: packed lunches cooked in the batch cook before; fresh meals timed ----------
{
  const { weekCooks, shoppingList: sl } = await import("./planner.js");
  const rs = [
    { id: "pot", name: "Big pot", minutes: 40, servings: 6, ingredients: [g("mince", 600, "g", "meat")] },
    { id: "pp", name: "Pasta pot", minutes: 12, servings: 1, ingredients: [g("penne", 80, "g", "dry"), portion("Big pot")] },
    { id: "bowl", name: "Bowl", minutes: 5, servings: 1, ingredients: [portion("Big pot")] },
  ];
  const meals = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, lunch: d === 2 || d === 4 ? "pp" : d === 5 ? "bowl" : null, dinner: d === 1 ? "pp" : null, snacks: [] }));
  const cooks = weekCooks({ cooks: [{ day: 0, recipes: ["pot"] }, { day: 3, recipes: [] }], pack: { 2: "cold", 4: "cold", 5: "reheat" } }, meals, rs);
  assert.deepEqual(cooks.map((c) => [c.day, c.recipes, c.box, c.mult]), [[0, ["pot", "pp"], 1, { pp: 1 }], [3, ["pp"], 2, { pp: 1 }]], "Tue's pasta pot is made Sunday, Thu's on Wednesday");
  const c2 = weekCooks({ cooks: [{ day: 0, recipes: ["pot"] }, { day: 3, recipes: ["pot"] }], pack: { 2: "cold", 4: "cold", 5: "reheat" } }, meals, rs);
  assert.deepEqual(c2.map((c) => [c.day, c.box, c.fresh]), [[0, 1, { pp: true }], [3, 2, { pp: true }]], "a reheat lunch isn't cooked, only boxed");
  const list = sl(c2, meals, rs);
  assert.equal(list.find((x) => x.item === "penne").qty, 240, "two packed pots and Monday's dinner pot, each bought once");
  const p = planWeek({ start, week: { busy: false }, library, commitments, settings });
  const meal = p.events.filter((e) => e.kind === "meal");
  const eggs = meal.find((e) => e.day === 0 && e.meal === "breakfast");
  assert.ok(eggs && eggs.end - eggs.start === 8 && eggs.start >= p.sleep[0].alarm, "eggs on toast: 8 minutes after the alarm");
  assert.ok(meal.some((e) => e.meal === "breakfast" && /Porridge/.test(e.title)), "porridge's 6 minutes count");
  assert.ok(!meal.some((e) => /Chilli with rice/.test(e.title)), "a reheat doesn't take a slot");
}

// ---------- what only the method mentions still reaches the list ----------
{
  const { withExtras, withExtraProducts } = await import("./presets.js");
  const rs = withExtras([
    { id: "tb", name: "Salmon tray", servings: 2, ingredients: [g("salmon fillets", 240, "g", "fish")], method: "1. Roast the salmon with lemon." },
    { id: "tp", name: "Tuna pasta", servings: 2, ingredients: [g("penne", 160, "g", "dry")], method: "1. Mix with yogurt, lemon and black pepper." },
    { id: "ch", name: "Chilli", servings: 6, ingredients: [g("beef mince", 1000, "g", "meat")], method: "1. Add 2 tsp each of cumin and smoked paprika, 1 tsp chilli." },
    { id: "own", name: "Lemon rice", servings: 1, ingredients: [g("lemons", 1, "lemon", "veg")], method: "1. Add the lemon." },
    { id: "wrap", name: "Wrap", servings: 1, ingredients: [g("wraps", 64, "g", "dry")], method: "1. Fill with hot chilli." },
  ]);
  const of = (id) => rs.find((r) => r.id === id).ingredients.map((x) => x.item);
  assert.deepEqual(of("ch"), ["beef mince", "ground cumin", "smoked paprika", "chilli powder"]);
  assert.deepEqual(of("own"), ["lemons"], "already listed: not added twice");
  assert.deepEqual(of("wrap"), ["wraps"], "a portion of chilli isn't chilli powder");
  assert.deepEqual(withExtras(rs).map((r) => r.ingredients.length), rs.map((r) => r.ingredients.length), "added once");
  // lemons are on the user's always-have list, but still have to be bought
  for (const products of [null, withExtraProducts([])]) {
    const list = shoppingList([{ day: 0, recipes: ["tp", "ch"] }, { day: 5, recipes: ["tb"] }], [], rs, 1.4, ["lemons", "ground cumin"], products);
    const lemon = list.find((x) => x.item === "lemon");
    assert.ok(lemon && !lemon.staple && !lemon.covered, "on the list to buy");
    assert.equal(qtyText(lemon), "2", "half a lemon each, x1.4, in whole lemons");
    assert.ok(list.filter((x) => /cumin|paprika|chilli powder/.test(x.item)).every((x) => x.staple), "spices are only a cupboard check");
  }
}

// ---------- the whole pack goes in: 324 g needed, 480 g bought ----------
{
  const { recipeInfo, cookNotes } = await import("./phone.js");
  const salmon = { key: "salmon", name: "Salmon fillets", perishable: true, keeps_days: 3, label_basis: "raw", cooked_yield: 1, per_100: { kcal_kcal: 232, pro_g: 23, carb_g: 0, fat_g: 15.3, fib_g: 0 }, sainsburys: { pack_g_or_ml: 480, price_gbp: 9.75 }, coop: null, lidl: "stocked" };
  const recipes = [{ id: "tb", name: "Salmon tray", minutes: 30, servings: 2, meal: "dinner", ingredients: [g("salmon fillets", 240, "g", "meat"), g("olive oil", 10, "g", "dry")], method: "1. Roast.", macros: { kcal: 512, protein: 37.7 } }];
  const plans = (day) => ({ normal: { scale: 1.35, cooks: [{ day, recipes: ["tb"] }], days: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, dinner: d === day || d === day + 1 ? "tb" : null, snacks: [] })) } });
  const run = (day, week = {}) => planWeek({ start, week: { busy: false, preset: "normal", ...week }, library: { recipes, plans: plans(day), gym: {}, staples: ["olive oil"], products: [salmon] }, commitments: [], settings, noSwaps: true });
  const card = (p) => recipeInfo(recipes[0], p, recipes);
  const p = run(2), key = "salmon fillets|g";
  assert.equal(p.shopping.find((x) => x.key === key).buy, 480);
  assert.equal(card(p).ings[0], "480g salmon fillets (all you bought)");
  assert.equal(card(p).ings[1], "15g olive oil", "only the pack that won't keep grows");
  assert.match(cookNotes(p.events.find((e) => e.kind === "cook"), p, recipes), /- 480g salmon fillets \(all you bought\)/);
  assert.equal(card(p).macros.kcal, Math.round(512 * p.scale + 2.32 * (480 - 240 * p.scale) / 2), "the extra salmon is counted");
  assert.match(card(p).usesUp, /whole pack of salmon fillets/);
  // ticked off, or bought: the pack is still there to use
  assert.match(card(run(2, { have: { [key]: true } })).ings[0], /^480g/);
  assert.match(card(run(2, { bought: snapshotBought(p.shopping) })).ings[0], /^480g/);
  // use by: 3 days from Saturday's shop is Tuesday; a Wednesday cook needs the freezer
  assert.equal(p.useBy.tb[0].late, false); assert.equal(p.useBy.tb[0].by, isoDate(addDays(start, 2)));
  assert.match(card(p).useBy, /check the use-by date/);
  assert.equal(run(3).useBy.tb[0].late, true); assert.match(card(run(3)).useBy, /freeze it by its use-by date and move it to the fridge the night before/);
}
console.log("ok");
