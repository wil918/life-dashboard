// The planner's week, shaped for the phone: what goes to Reminders and Calendar, and the
// snapshot the phone page shows. Pure functions; app.js does the sending.

import { DAY_NAMES, addDays, isoDate, isoAt, hm, qtyText, packText, amountText, stretchFor, stretchMacros, amountQty, unitMacros } from "./planner.js";

const KINDS = { gym: "Gym", cook: "Cook", shop: "Shop", water: "Water", laundry: "Chores", busy: "Busy", out: "Out", work: "Work", uni: "Uni", class: "Lesson", meal: "Meal" };

/** One shopping line in words: "2 × 500 g passata". */
export function lineText(x) {
  const q = x.packs ? `${x.packs} × ${packText(x)}` : qtyText(x);
  return `${q ? q + " " : ""}${x.item}`;
}

/** The list to buy, in store order: [{key, store, text, price, have, need}]. */
export function shoppingLines(plan, storeOrder) {
  const items = plan.shopping.filter((x) => !x.staple && !x.covered && (!plan.shopped || x.extra));
  const order = (s) => { const i = storeOrder.indexOf(s); return i < 0 ? 99 : i; };
  items.sort((a, b) => order(a.store) - order(b.store));
  const out = items.map((x) => ({
    key: x.key, store: x.store || "Shop", text: lineText(x), price: x.price || null, have: !!x.have,
    need: x.packs ? qtyText({ ...x, qty: Math.round(x.need ?? x.qty) }) : "",
  }));
  for (const b of (plan.water && plan.water.buys) || []) {
    out.push({ key: `water:${b.day}:${b.store}`, store: b.run ? `${b.store} (water run, ${DAY_NAMES[(b.day + 7) % 7]})` : b.store, text: `${b.packs} × ${b.product}`, price: b.price, have: false, need: "" });
  }
  return out;
}

/** A cook's recipes with this week's amounts, as plain text for an event's notes. */
export function cookNotes(e, plan, recipes) {
  const byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
  return (e.recipes || []).map((id) => {
    const r = byId[id];
    if (!r) return "";
    const m = e.mult && e.mult[id] != null ? e.mult[id] : 1;
    const ings = (r.ingredients || []).filter((g) => g.unit !== "portion" && !/portion of batch recipe/i.test(g.item))
      .map((g) => `- ${amountText(g, plan.scale * m, plan.stretch)}${stretchFor(g, plan.stretch) ? " (all you bought)" : ""}`).join("\n");
    const portions = Math.round(r.servings * m * 10) / 10;
    return [`${r.name} (${portions} portions)`, ings, useByText(r.id, plan), steps(r.method).map((x, i) => `${i + 1}. ${x}`).join("\n")].filter(Boolean).join("\n");
  }).filter(Boolean).join("\n\n");
}

/** A recipe's own ingredients at this week's portion size: "280g fat free Greek style yogurt, 110g …". */
export function amountsText(r, scale = 1, stretch = null) {
  return (r && r.ingredients || []).filter((g) => g.unit !== "portion").map((g) => amountText(g, scale, stretch)).join(", ");
}

/** The use-by reminder for a recipe's fresh meat or fish, or "". */
export function useByText(id, plan) {
  const d = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  return ((plan.useBy || {})[id] || []).map((u) => {
    const Item = u.item[0].toUpperCase() + u.item.slice(1);
    return `${Item}: check the use-by date on the pack before cooking. ` + (u.late
      ? `The plan shops on ${d(u.shop)} but cooks this after ${d(u.by)}, so freeze it by its use-by date and move it to the fridge the night before.`
      : `Shopped for on ${d(u.shop)}, it should be cooked by about ${d(u.by)}. Running late? Freeze it by its use-by date.`)
      + " Past that date and never frozen: bin it, even if it smells fine.";
  }).join(" ");
}

/** "1. Boil. 2. Drain." as steps. Only the next number, after a full stop, starts one: "for the last 2. Drain" is one step. */
export function steps(text) {
  const out = [""];
  let next = 1, prev = "";
  for (const w of String(text || "").split(/\s+/)) {
    if (w === `${next}.` && (!prev || /[.!?)]$/.test(prev))) { out.push(""); next++; } else out[out.length - 1] += `${w} `;
    prev = w;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Each day's meals: [{day, date, label, breakfast, lunch, dinner, snacks, pack, missed}]. */
export function dayMeals(plan, recipes) {
  const name = (id) => (recipes.find((r) => r.id === id) || {}).name || "";
  return plan.meals.map((m) => ({
    day: m.day, off: !!m.off, ids: { breakfast: m.breakfast, lunch: m.lunch, dinner: m.dinner, snacks: m.snacks || [] },
    breakfast: name(m.breakfast), lunch: name(m.lunch), dinner: name(m.dinner),
    snacks: (m.snacks || []).map((id) => { const r = recipes.find((x) => x.id === id); return r ? `${r.name} (${amountsText(r, plan.scale, plan.stretch)})` : ""; }).filter(Boolean),
    pack: plan.pack && plan.pack[m.day] && m.lunch ? plan.pack[m.day] : null,
    missed: Object.keys(m.skipped || {}), was: { ...(m.missedIds || {}) },
  }));
}

/** The week's timed things: planner events and timetable lessons (not travel). */
export function weekEvents(plan, start, recipes, settings) {
  const out = [];
  for (const e of plan.events) {
    if (e.kind === "travel" || e.tail || e.day < -1 || e.day > 6) continue;
    const gym = e.kind === "gym";
    const s = gym ? e.start - (settings.gymTravel || 0) : e.start, en = gym ? e.end + (settings.gymTravel || 0) : e.end;
    let notes = "";
    if (e.kind === "cook") notes = cookNotes(e, plan, recipes);
    else if (gym && e.session) notes = (e.session.exercises || []).map((x) => `- ${x}`).join("\n");
    out.push({ kind: e.kind, day: e.day, title: gym ? `Gym: ${e.title}` : e.title, start: isoAt(start, e.day, Math.max(0, s)), end: isoAt(start, e.day, Math.min(1439, en)), startMin: s, endMin: en, notes, r: e.kind === "meal" && e.recipes ? e.recipes[0] : null, cooks: e.kind === "cook" ? e.recipes : null });
  }
  for (const b of plan.blocks) {
    if (b.kind !== "class") continue;
    out.push({ kind: "class", day: b.day, title: b.title, start: isoAt(start, b.day, b.start), end: isoAt(start, b.day, Math.min(1439, b.end)), startMin: b.start, endMin: b.end, notes: "" });
  }
  out.sort((a, b) => a.day - b.day || a.startMin - b.startMin);
  return out;
}

/** What /api/phone/send takes: reminders for the list, calendar events for the week. */
export function phonePayload(plan, start, recipes, settings, storeOrder, opts = {}) {
  const lines = shoppingLines(plan, storeOrder).filter((x) => !x.have);
  const reminders = lines.map((x) => ({ name: `${x.store.split(" ")[0]}: ${x.text}`, body: [x.store, x.need && `need ${x.need}`, x.price && `£${x.price.toFixed(2)}`].filter(Boolean).join(" · ") }));
  const events = weekEvents(plan, start, recipes, settings).filter((e) => e.day >= 0 && (opts.lessons !== false || e.kind !== "class")).map((e) => ({ title: e.title, start: e.start, end: e.end, notes: e.notes }));
  for (const m of dayMeals(plan, recipes)) {
    if (m.off) continue;
    const parts = [m.breakfast && `B: ${m.breakfast}`, m.lunch && `L: ${m.lunch}${m.pack ? (m.pack === "cold" ? " (packed, cold)" : " (packed, reheat)") : ""}`, m.dinner && `D: ${m.dinner}`].filter(Boolean);
    if (!parts.length) continue;
    events.push({ title: `Meals: ${parts.join(" · ")}`, start: isoDate(addDays(start, m.day)), end: isoDate(addDays(start, m.day + 1)), allDay: true, notes: [...parts, m.snacks.length ? `Snacks: ${m.snacks.join(", ")}` : ""].filter(Boolean).join("\n") });
  }
  return {
    week: isoDate(start), from: isoDate(start), to: isoDate(addDays(start, 7)),
    listName: opts.listName || "Shopping", calendarName: opts.calendarName || "Food & gym",
    reminders: opts.reminders === false ? undefined : reminders,
    events: opts.calendar === false ? undefined : events,
  };
}

/** The phone page's snapshot of the week. */
export function phoneSnapshot(plan, start, recipes, settings, storeOrder, extra = {}) {
  const ev = weekEvents(plan, start, recipes, settings);
  const meals = dayMeals(plan, recipes);
  const days = [];
  for (let d = 0; d < 7; d++) {
    const date = addDays(start, d);
    const sl = plan.sleep && plan.sleep.find((x) => x.day === d);
    days.push({
      day: d, date: isoDate(date), label: `${DAY_NAMES[d]} ${date.getDate()}`,
      alarm: sl ? hm(sl.alarm) : null,
      meals: meals.find((m) => m.day === d) || null,
      events: ev.filter((e) => e.day === d).map((e) => ({ kind: e.kind, label: KINDS[e.kind] || "", title: e.title, from: hm(Math.max(0, e.startMin)), to: hm(Math.min(1439, e.endMin)), notes: e.notes, r: e.r || null, cooks: e.cooks || null })),
    });
  }
  const shopEv = plan.events.find((e) => e.kind === "shop" && !e.store);
  return {
    week: isoDate(start), savedAt: Date.now(), preset: plan.preset ? plan.preset.name : "",
    shopDay: shopEv ? `${DAY_NAMES[(shopEv.day + 7) % 7]} ${hm(shopEv.start)}` : "",
    shopping: shoppingLines(plan, storeOrder), shopped: !!plan.shopped,
    days, recipes: libraryRecipes(plan, recipes), library: recipes.map((r) => r.id), ...extra,
  };
}

/**
 * Everything about one recipe for this week, for the recipe card (planner and phone):
 * when it's made, the amounts at the week's portion size, what it's built from, the
 * method in steps, macros per portion, and the days that eat it.
 */
export function recipeInfo(r, plan, recipes) {
  const byName = Object.fromEntries(recipes.map((x) => [x.name.toLowerCase(), x]));
  const scale = plan.scale || 1;
  const batch = (Number(r.servings) || 1) > 1;
  const cook = plan.cooks.find((c) => c.recipes.includes(r.id) && !(c.fresh && c.fresh[r.id]));
  const freshCook = plan.cooks.find((c) => c.fresh && c.fresh[r.id]);
  const mult = cook && cook.mult && cook.mult[r.id] != null ? cook.mult[r.id] : 1;
  const per = batch ? scale * mult : scale / Math.max(1, Number(r.servings) || 1);
  const ings = [], parts = [], lines = [];
  // packs that won't keep are used up, but only by what this week makes
  const inPlan = !!(cook || freshCook) || plan.meals.some((m) => [m.breakfast, m.lunch, m.dinner, ...(m.snacks || [])].includes(r.id));
  const stretch = inPlan ? plan.stretch : null;
  const more = stretchMacros(r, recipes, scale, stretch);
  for (const g of r.ingredients || []) {
    if (g.unit === "portion" || / \(portion of batch recipe\)$/i.test(g.item)) {
      const name = g.item.replace(/ \(portion of batch recipe\)$/i, "");
      const b = byName[name.toLowerCase()];
      parts.push({ id: b ? b.id : null, name, qty: Number(g.qty) || 1 });
      continue;
    }
    const qty = amountQty(g, per, stretch);
    if (qty) lines.push({ key: `${g.item.toLowerCase()}|${g.unit || ""}`, item: g.item, unit: g.unit || "", qty, per: unitMacros(g, plan.products), all: !!stretchFor(g, stretch) });
    ings.push(amountText(g, per, stretch) + (stretchFor(g, stretch) && batch ? " (all you bought)" : ""));
  }
  const portions = Math.round((Number(r.servings) || 1) * mult * 10) / 10;
  const ev = plan.events.find((e) => e.kind === "meal" && e.recipes && e.recipes[0] === r.id);
  const mins = Number(r.minutes) || 0;
  const days = [];
  for (const m of plan.meals) {
    for (const slot of ["breakfast", "lunch", "dinner"]) {
      if (m[slot] === r.id) days.push(`${DAY_NAMES[m.day]} ${slot}${slot === "lunch" && plan.pack && plan.pack[m.day] ? (plan.pack[m.day] === "cold" ? " (packed, cold)" : " (packed, reheat)") : ""}`);
    }
    if ((m.snacks || []).includes(r.id)) days.push(`${DAY_NAMES[m.day]} snack`);
  }
  // a batch is eaten through the dishes made from it
  if (!days.length) {
    for (const m of plan.meals) {
      for (const slot of ["breakfast", "lunch", "dinner"]) {
        const d = recipes.find((x) => x.id === m[slot]);
        if (d && (d.ingredients || []).some((g) => g.item.toLowerCase().startsWith(r.name.toLowerCase() + " (portion"))) days.push(`${DAY_NAMES[m.day]} ${slot}: ${d.name}`);
      }
    }
  }
  let made;
  if (cook) made = `Batch cooked ${DAY_NAMES[cook.day]}: ${portions} portion${portions === 1 ? "" : "s"}, about ${mins} min.`;
  else if (freshCook) made = `Made in ${DAY_NAMES[freshCook.day]}'s cook for the packed lunches (${mins} min), boxed and kept in the fridge.${ev ? ` Made fresh when it's eaten at home.` : ""}`;
  else if (ev) made = `Made fresh: ${mins} min.`;
  else if (!days.length) made = `Not in this week's plan. ${mins ? `Takes ${mins} min` : "Nothing to make"}${batch ? `, makes ${portions} portions` : ""}.`;
  else made = mins ? `Put together or reheated: ${mins} min.` : "Nothing to make.";
  const mac = r.macros || {};
  const macros = Object.fromEntries(["kcal", "protein", "carbs", "fat", "fibre"].filter((k) => mac[k] != null).map((k) => [k, Math.round((Number(mac[k]) * scale + more[k]) * (k === "kcal" ? 1 : 10)) / (k === "kcal" ? 1 : 10)]));
  const used = (r.ingredients || []).map((g) => stretchFor(g, stretch)).filter(Boolean);
  const usesUp = used.length ? `Uses the whole pack${used.length > 1 ? "s" : ""} of ${used.map((s) => s.item).join(" and ")}, so portions are a bit bigger${more.kcal >= 5 ? ` (about ${Math.round(more.kcal / 5) * 5} kcal and ${Math.round(more.protein)} g protein more, counted here)` : ""}.` : "";
  const method = steps(r.method);
  return { id: r.id, name: r.name, meal: r.meal, minutes: mins, batch, portions, ahead: !!(cook || freshCook), lines, made, amountsFor: batch ? "the whole batch" : "one portion", ings, parts, method, macros, scale, days, estimate: !!r.estimate, tweaked: r.tweaked || "", usesUp, useBy: useByText(r.id, plan) };
}

/** recipeInfo for the whole library by id: the week's recipes and the ones it doesn't use. */
export function libraryRecipes(plan, recipes) {
  return Object.fromEntries(recipes.map((r) => [r.id, recipeInfo(r, plan, recipes)]));
}
