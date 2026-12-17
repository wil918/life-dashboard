// The planner's week, shaped for the phone: what goes to Reminders and Calendar, and the
// snapshot the phone page shows. Pure functions; app.js does the sending.

import { DAY_NAMES, addDays, isoDate, isoAt, hm, qtyText, packText } from "./planner.js";

const KINDS = { gym: "Gym", cook: "Cook", shop: "Shop", water: "Water", laundry: "Chores", busy: "Busy", out: "Out", work: "Work", uni: "Uni", class: "Lesson" };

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
      .map((g) => {
        const q = (Number(g.qty) || 0) * plan.scale * m;
        return `- ${qtyText({ item: g.item, unit: g.unit, qty: g.unit === "g" || g.unit === "ml" ? Math.round(q / 5) * 5 : Math.round(q * 10) / 10 })} ${g.item}`;
      }).join("\n");
    const portions = Math.round(r.servings * m * 10) / 10;
    return [`${r.name} (${portions} portions)`, ings, (r.method || "").replace(/ (\d+)\. /g, "\n$1. ")].filter(Boolean).join("\n");
  }).filter(Boolean).join("\n\n");
}

/** A recipe's own ingredients at this week's portion size: "280g fat free Greek style yogurt, 110g …". */
export function amountsText(r, scale = 1) {
  return (r && r.ingredients || []).filter((g) => g.unit !== "portion")
    .map((g) => {
      const q = (Number(g.qty) || 0) * scale;
      return `${qtyText({ item: g.item, unit: g.unit, qty: g.unit === "g" || g.unit === "ml" ? Math.round(q / 5) * 5 : Math.round(q * 10) / 10 })} ${g.item}`;
    }).join(", ");
}

/** Each day's meals: [{day, date, label, breakfast, lunch, dinner, snacks, pack, missed}]. */
export function dayMeals(plan, recipes) {
  const name = (id) => (recipes.find((r) => r.id === id) || {}).name || "";
  return plan.meals.map((m) => ({
    day: m.day, off: !!m.off,
    breakfast: name(m.breakfast), lunch: name(m.lunch), dinner: name(m.dinner),
    snacks: (m.snacks || []).map((id) => { const r = recipes.find((x) => x.id === id); return r ? `${r.name} (${amountsText(r, plan.scale)})` : ""; }).filter(Boolean),
    pack: plan.pack && plan.pack[m.day] && m.lunch ? plan.pack[m.day] : null,
    missed: Object.keys(m.skipped || {}),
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
    out.push({ kind: e.kind, day: e.day, title: gym ? `Gym: ${e.title}` : e.title, start: isoAt(start, e.day, Math.max(0, s)), end: isoAt(start, e.day, Math.min(1439, en)), startMin: s, endMin: en, notes });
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
      events: ev.filter((e) => e.day === d).map((e) => ({ kind: e.kind, label: KINDS[e.kind] || "", title: e.title, from: hm(Math.max(0, e.startMin)), to: hm(Math.min(1439, e.endMin)), notes: e.notes })),
    });
  }
  const shopEv = plan.events.find((e) => e.kind === "shop" && !e.store);
  return {
    week: isoDate(start), savedAt: Date.now(), preset: plan.preset ? plan.preset.name : "",
    shopDay: shopEv ? `${DAY_NAMES[(shopEv.day + 7) % 7]} ${hm(shopEv.start)}` : "",
    shopping: shoppingLines(plan, storeOrder), shopped: !!plan.shopped,
    days, ...extra,
  };
}
