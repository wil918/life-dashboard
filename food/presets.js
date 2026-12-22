// Week presets: ready-made food weeks to pick from, built from the Food project's recipes.
//
// The Food project gives two plans (normal and busy). The term presets below are written
// for uni weeks: weekday breakfasts are made the night before or take under 10 minutes,
// and weekday lunches are packed in the morning and eaten around 1 pm, so each one either
// keeps cold in a lunch bag or reheats in a microwave. Everything is described by recipe
// name so it follows the user's own recipe library; a name the library doesn't have is
// dropped, except the extra recipes here, which are added when missing.

/**
 * Recipes the term presets need that the Food project doesn't have. Macros are per
 * serving, worked out from typical UK supermarket labels (estimates, flagged as such).
 */
export const EXTRA_RECIPES = [
  {
    id: "x-chicken-pasta-pot",
    name: "Chicken pasta pot",
    minutes: 12,
    servings: 1,
    meal: "lunch",
    tags: ["batch", "quick", "packed"],
    ingredients: [
      { item: "wholewheat penne (dry)", qty: 80, unit: "g", aisle: "dry" },
      { item: "Sunday roast chicken tray (portion of batch recipe)", qty: 1, unit: "portion", aisle: "other" },
      { item: "Roast veg tray (portion of batch recipe)", qty: 1, unit: "portion", aisle: "other" },
      { item: "olive oil", qty: 5, unit: "g", aisle: "dry" },
    ],
    method: "1. In the batch cook, once the chicken and veg are out: cook the penne 10 minutes, rinse under cold water and drain. 2. Toss with a portion of chicken, a portion of roast veg, the oil, lemon, salt and pepper. 3. Box it and put it straight in the fridge. Eat cold or microwave 2 to 3 minutes until steaming. Keeps 3 days in the fridge.",
    macros: { kcal: 726, protein: 51.2, carbs: 76, fat: 16.5, fibre: 10 },
    estimate: true,
  },
];

const day = (b, l, d, s, pack) => ({ b, l, d, s, pack });

/**
 * The presets. `pack` marks a lunch that goes in a lunch bag: "cold" (fine cold, with an
 * ice pack) or "reheat" (microwave at uni until steaming hot).
 */
export const TERM_PRESETS = [
  {
    id: "term",
    name: "Term week",
    blurb: "Overnight oats made on Sunday cover Monday to Thursday breakfasts. Weekday lunches are packed: chicken bowls, bolognese and dal for the microwave, and a pasta pot that is fine cold. Two cooks, Sunday and Wednesday, plus a quick salmon traybake on Friday.",
    gym: "normal",
    cooks: [
      { day: 0, recipes: ["Sunday roast chicken tray", "Roast veg tray", "Turkey bolognese", "Batch basmati rice", "Overnight oats jars"] },
      { day: 3, recipes: ["Red lentil and spinach dal"] },
      { day: 5, recipes: ["Salmon, potato and broccoli traybake"] },
    ],
    days: [
      day("Eggs on toast with spinach", "Chicken wrap", "Bolognese pasta", ["Greek yogurt and berries", "Banana with peanut butter"]),
      day("Overnight oats (from jar)", "Chicken rice bowl", "Bolognese pasta", ["Handful of almonds", "Cottage cheese with carrot sticks"], "reheat"),
      day("Overnight oats (from jar)", "Chicken pasta pot", "Bolognese sweet potato", ["Greek yogurt and berries", "Banana with peanut butter"], "cold"),
      day("Overnight oats (from jar)", "Bolognese pasta", "Dal with rice", ["Handful of almonds", "Cottage cheese with carrot sticks"], "reheat"),
      day("Overnight oats (from jar)", "Chicken rice bowl", "Bolognese pasta", ["Greek yogurt and berries", "Banana with peanut butter"], "reheat"),
      day("Banana porridge", "Dal with rice", "Salmon, potato and broccoli traybake", ["Handful of almonds", "Cottage cheese with carrot sticks", "Glass of milk"], "reheat"),
      day("Eggs on toast with spinach", "Salmon, potato and broccoli traybake", "Dal with rice", ["Greek yogurt and berries", "Banana with peanut butter", "Peanut butter toast"]),
    ],
    notes: "Dal makes 6: the last 3 portions go in the freezer for next week.",
  },
  {
    id: "term-onecook",
    name: "Term week, one big cook",
    blurb: "For a heavy term week: one long Sunday cook (chicken, roast veg, chilli, rice, oats). Packed lunches: the pasta pot and frittata slices eaten cold, chilli with rice or in a wrap for the microwave. A short frittata job on Wednesday and salmon on Friday.",
    gym: "normal",
    cooks: [
      { day: 0, recipes: ["Sunday roast chicken tray", "Roast veg tray", "Big pot chilli con carne", "Batch basmati rice", "Overnight oats jars"] },
      { day: 3, recipes: ["Leftover veg frittata"] },
      { day: 5, recipes: ["Salmon, potato and broccoli traybake"] },
    ],
    days: [
      day("Eggs on toast with spinach", "Chicken wrap", "Chilli with rice", ["Greek yogurt and berries", "Banana with peanut butter"]),
      day("Overnight oats (from jar)", "Chicken pasta pot", "Chilli jacket sweet potato", ["Greek yogurt and berries", "Handful of almonds"], "cold"),
      day("Overnight oats (from jar)", "Chilli with rice", "Chicken rice bowl", ["Banana with peanut butter", "Cottage cheese with carrot sticks"], "reheat"),
      day("Overnight oats (from jar)", "Chilli burrito wrap", "Chicken rice bowl", ["Greek yogurt and berries", "Handful of almonds"], "reheat"),
      day("Overnight oats (from jar)", "Frittata slice with salad", "Chilli with rice", ["Banana with peanut butter", "Cottage cheese with carrot sticks"], "cold"),
      day("Banana porridge", "Frittata slice with salad", "Salmon, potato and broccoli traybake", ["Greek yogurt and berries", "Handful of almonds", "Glass of milk"], "cold"),
      day("Eggs on toast with spinach", "Frittata slice with salad", "Salmon, potato and broccoli traybake", ["Banana with peanut butter", "Cottage cheese with carrot sticks", "Peanut butter toast"]),
    ],
    notes: "Chilli makes 6: the last portion goes in the freezer on Sunday.",
  },
];

/** How a packed lunch travels, for the meal card and the night-before note. */
export const PACK_TEXT = {
  cold: "Packed, eat cold. Straight from the fridge into a lunch bag with an ice pack.",
  reheat: "Packed, microwave at uni until steaming hot all through. Fridge to lunch bag with an ice pack; frozen rice can go in frozen and thaw on the way. Reheat once only.",
};

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Changes to the Food project's own recipes, asked for here. Each is applied once, by name,
 * and only while the recipe still looks the way it was exported.
 *
 * Overnight oats (user, 2026-12-17: "too plain, add some honey and adjust to fit"): 10 g honey
 * a jar, and 8 g less oats so a jar stays at the same 376 kcal. Cinnamon and a pinch of salt
 * are in the method as optional cupboard things, not on the list.
 */
const OATS_JAR = { kcal: 376, protein: 19.5, carbs: 58, fat: 6.1, fibre: 7.7 };
const RECIPE_TWEAKS = {
  "overnight oats jars": (r) => {
    if ((r.ingredients || []).some((g) => /honey/i.test(g.item))) return r;
    const n = r.servings || 4;
    return {
      ...r,
      ingredients: [
        ...r.ingredients.map((g) => (/oats/i.test(g.item) && g.unit === "g" ? { ...g, qty: 52 * n } : g)),
        { item: "runny honey", qty: 10 * n, unit: "g", aisle: "dry" },
      ],
      method: `1. Into each of ${n} jars: 52g oats, 150g yogurt, 100ml milk, 10g honey (2 tsp), a pinch of cinnamon and a tiny pinch of salt if you have them. Stir well so the honey mixes through. 2. 80g frozen berries on top, lid on, fridge. Ready the next morning and good for 4 days. Taste in the morning: a teaspoon more honey is about 20 kcal.`,
      macros: { ...OATS_JAR },
      tweaked: "Honey added; oats cut from 60 g to 52 g a jar so the calories stay the same.",
    };
  },
  "overnight oats (from jar)": (r) => ({ ...r, macros: { ...OATS_JAR } }),
  // user, 2026-12-17: "i don't like baby potatoes swap them for something else". Sweet potato,
  // already bought for the week (the 1.25 kg bag usually has some spare); 245 g has the same
  // calories as the 400 g of baby potatoes (label values: 108 against 66 kcal per 100 g).
  "salmon, potato and broccoli traybake": (r) => {
    if (!(r.ingredients || []).some((g) => /baby potato/i.test(g.item))) return r;
    return {
      ...r,
      ingredients: r.ingredients.map((g) => (/baby potato/i.test(g.item) ? { ...g, item: "sweet potato", qty: 245 } : g)),
      method: "1. Cut the sweet potato into 3cm chunks (skin on is fine), toss in oil, roast at 200°C for 15 minutes. 2. Add broccoli florets and the salmon, skin down, with lemon. Roast 12 to 15 minutes more. 3. Eat one portion now. The second keeps 1 day in the fridge and is good cold with salad.",
      macros: { kcal: 512, protein: 35.6, carbs: 33.4, fat: 24.3, fibre: 7.6 },
      tweaked: "Sweet potato instead of baby potatoes, at the same calories.",
    };
  },
  // user, 2026-12-17: "add a bit of sweetness to the banana porridge too". Same swap: 10 g
  // honey in, 8 g oats out, so it stays at 391 kcal.
  "banana porridge": (r) => {
    if ((r.ingredients || []).some((g) => /honey/i.test(g.item))) return r;
    return {
      ...r,
      ingredients: [
        ...r.ingredients.map((g) => (/oats/i.test(g.item) && g.unit === "g" ? { ...g, qty: 42 } : g)),
        { item: "runny honey", qty: 10, unit: "g", aisle: "dry" },
      ],
      method: "1. Microwave the oats and milk 2 to 3 minutes, stirring halfway. 2. Stir in the honey (2 tsp) and a pinch of cinnamon if you have it, then slice the banana over. Mashing half the banana into the porridge makes it sweeter still.",
      macros: { kcal: 391, protein: 14.7, carbs: 64.7, fat: 7.6, fibre: 5.5 },
      tweaked: "Honey added; oats cut from 50 g to 42 g so the calories stay the same.",
    };
  },
};

/**
 * Things a recipe's method uses but its ingredients leave out, so they never reached the
 * list (user, 2026-12-21: "lemon wasn't in the list and is needed in the recipe").
 * Lemon is bought: a quarter a serving (my estimate). Spices get no amount and are only
 * something to check in the cupboard. Salt, pepper and "if you have it" extras stay out.
 */
const LEMON = /\blemons?\b/i;
const SPICES = [
  [/\bcumin\b/i, "ground cumin"],
  [/\bpaprika\b/i, "smoked paprika"],
  [/\btsp chilli\b|\bchilli powder\b/i, "chilli powder"],
  [/\bgaram masala\b/i, "garam masala"],
  [/\bturmeric\b/i, "turmeric"],
  [/\boregano\b/i, "dried oregano"],
];
function withMethodItems(r) {
  const method = r.method || "", own = r.ingredients || [];
  const add = [];
  if (LEMON.test(method) && !own.some((g) => LEMON.test(g.item))) add.push({ item: "lemon", qty: 0.25 * (Number(r.servings) || 1), unit: "lemon", aisle: "veg" });
  for (const [re, item] of SPICES) if (re.test(method) && !own.some((g) => re.test(g.item) || g.item === item)) add.push({ item, qty: 0, unit: "", aisle: "dry", cupboard: true });
  return add.length ? { ...r, ingredients: [...own, ...add] } : r;
}

/** Products the changes above need that the extras file doesn't have. */
export const EXTRA_PRODUCTS = [
  { name: "Runny honey", perishable: false, keeps_days: 730, label_basis: "as sold", per_100: { kcal_kcal: 329, pro_g: 0.4, carb_g: 81, fat_g: 0, fib_g: 0 }, // typical value
    sainsburys: { pack_g_or_ml: 340, price_gbp: 1.2 }, coop: null, lidl: "stocked, about the same" },
  // sold singly: the list counts lemons, not packs. Not perishable here: a lemon keeps for weeks in the fridge
  { name: "Lemon", perishable: false, keeps_days: 21, sainsburys: null, coop: null, lidl: "stocked" },
];

/**
 * Corrections to the extras file's products from what the user has seen in store.
 * 2026-12-17: Lidl has 2% turkey mince and 2% chicken mince, both in 500 g packs. Lidl's
 * prices aren't online, so the pack is priced as Sainsbury's own 500 g 2% turkey mince
 * (£5.00, trolley.co.uk), and the list marks it * like every Lidl price.
 */
const PRODUCT_TWEAKS = {
  "2% fat turkey breast mince": (p) => ({ ...p, lidl: "stocked, 500 g pack (user, 2026-12-17)", sainsburys: { product: "Sainsbury's 2% Fat Fresh British Turkey Mince 500g", price_gbp: 5.0, pack_g_or_ml: 500 } }),
};
EXTRA_PRODUCTS.push({ name: "2% fat chicken breast mince", perishable: true, keeps_days: 4, sainsburys: null, coop: null, lidl: "stocked, 500 g pack (user, 2026-12-17)" });

export function withExtraProducts(products) {
  if (!products) return products;
  const own = products.map((p) => (PRODUCT_TWEAKS[norm(p.name)] ? PRODUCT_TWEAKS[norm(p.name)](p) : p));
  const have = new Set(own.map((p) => norm(p.name)));
  return own.concat(EXTRA_PRODUCTS.filter((p) => !have.has(norm(p.name))));
}

/** The library's recipes, with the tweaks above and what their methods use, plus the extra ones the presets need (once). */
export function withExtras(recipes) {
  const own = (recipes || []).map((r) => (RECIPE_TWEAKS[norm(r.name)] ? RECIPE_TWEAKS[norm(r.name)](r) : r));
  const have = new Set(own.map((r) => norm(r.name)));
  return own.concat(EXTRA_RECIPES.filter((r) => !have.has(norm(r.name)))).map(withMethodItems);
}

/** Average planned kcal and protein a day at scale 1 (batch pots themselves aren't eaten). */
export function dayMacros(plan, recipes) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  const out = [];
  for (const d of plan.days || []) {
    let kcal = 0, protein = 0, known = true;
    for (const id of [d.breakfast, d.lunch, d.dinner, ...(d.snacks || [])]) {
      if (!id) continue;
      const m = byId[id] && byId[id].macros;
      if (!m) { known = false; continue; }
      kcal += Number(m.kcal) || 0; protein += Number(m.protein) || 0;
    }
    out.push({ day: d.day, kcal, protein, known });
  }
  return out;
}

/** The portion scale that brings the week's average to the kcal target (0.05 steps). */
export function scaleFor(plan, recipes, kcal) {
  const dm = dayMacros(plan, recipes);
  const avg = dm.reduce((a, x) => a + x.kcal, 0) / (dm.length || 1);
  if (!kcal || !avg) return 1;
  return Math.round((kcal / avg) * 20) / 20;
}

/**
 * Every preset for this library: the Food project's normal and busy plans, then the term
 * ones, resolved to recipe ids. Each: { id, name, blurb, gym, scale, cooks, days, pack, notes }.
 */
export function presetsFor(library) {
  const recipes = withExtras(library.recipes || []);
  const byName = Object.fromEntries(recipes.map((r) => [norm(r.name), r.id]));
  const id = (n) => byName[norm(n)] || null;
  const kcal = library.targets && library.targets.kcal;
  const out = [];
  const plans = library.plans || {};
  if (plans.normal) out.push({ id: "normal", name: "Normal week", blurb: "The Food project's normal plan: two batch cooks plus two quick fresh dinners.", gym: "normal", pack: {}, ...plans.normal });
  if (plans.busy) out.push({ id: "busy", name: "Busy week", blurb: "The Food project's busy plan: one 90 minute Sunday cook covers almost everything.", gym: "busy", pack: {}, ...plans.busy });
  for (const p of TERM_PRESETS) {
    const days = p.days.map((d, i) => ({ day: i, breakfast: id(d.b), lunch: id(d.l), dinner: id(d.d), snacks: (d.s || []).map(id).filter(Boolean) }));
    const plan = {
      id: p.id, name: p.name, blurb: p.blurb, gym: p.gym, notes: p.notes,
      cooks: p.cooks.map((c) => ({ day: c.day, recipes: c.recipes.map(id).filter(Boolean) })),
      days,
      pack: Object.fromEntries(p.days.map((d, i) => [i, d.pack]).filter((x) => x[1])),
    };
    // only offer it when the library has (nearly) all its dishes: it's written for the Food project's recipes
    const want = p.days.reduce((n, d) => n + 3 + (d.s || []).length, 0);
    const got = days.reduce((n, d) => n + [d.breakfast, d.lunch, d.dinner].filter(Boolean).length + d.snacks.length, 0);
    if (got < want * 0.9 || plan.cooks.some((c) => !c.recipes.length)) continue;
    plan.scale = scaleFor(plan, recipes, kcal) || 1.4;
    out.push(plan);
  }
  for (const p of out) {
    const dm = dayMacros(p, recipes);
    const s = p.scale || 1;
    p.avg = { kcal: Math.round((dm.reduce((a, x) => a + x.kcal, 0) / (dm.length || 1)) * s), protein: Math.round((dm.reduce((a, x) => a + x.protein, 0) / (dm.length || 1)) * s) };
  }
  return out;
}

/** The preset a week uses: the one picked, else busy on a busy week, term in term time, else normal. */
export function presetForWeek(presets, week, term) {
  const pick = week && week.preset && presets.find((p) => p.id === week.preset);
  if (pick) return { preset: pick, auto: false };
  const want = week && week.busy ? "busy" : term ? "term" : "normal";
  return { preset: presets.find((p) => p.id === want) || presets.find((p) => p.id === "normal") || presets[0] || null, auto: true };
}
