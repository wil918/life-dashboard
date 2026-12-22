// The phone's Today page: one day's food on one page. Calories and macros against the target
// on top, then each meal with what's in it, a tick for eaten and a + to add. phone.html
// handles the taps; the sums are log.js.
import { SLOTS, mealInfo, snackInfo, macrosOf, itemMacros, plus, zero, num, eatenSoFar, fullTargets } from "./log.js";
import { itemText } from "./log-ui.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r0 = (n) => Math.round(num(n)).toLocaleString("en-GB");

function summary(e, t, units) {
  const pct = (v, of) => (of ? Math.min(100, (v / of) * 100) : 0);
  const bar = (k) => `<i><u style="width:${pct(e.eaten[k], t[k])}%"></u><s style="width:${Math.min(100 - pct(e.eaten[k], t[k]), pct(e.ahead[k], t[k]))}%"></s></i>`;
  const left = t.kcal - e.eaten.kcal;
  const small = (k, label) => `<div><span>${label}</span><b>${r0(e.eaten[k])}</b><small>${t[k] ? `/ ${r0(t[k])} g` : "g"}</small>${bar(k)}</div>`;
  return `<section class="sum card"><div class="kc"><div><b>${r0(e.eaten.kcal)}</b><span>kcal eaten</span></div>${t.kcal ? `<div><b>${r0(Math.abs(left))}</b><span>${left < 0 ? "over" : "left"} of ${r0(t.kcal)}</span></div>` : ""}</div>${bar("kcal")}
    ${e.ahead.kcal >= 1 ? `<p>${r0(e.ahead.kcal)} kcal and ${r0(e.ahead.protein)} g protein still planned</p>` : ""}
    <div class="mac4">${small("protein", "Protein")}${small("carbs", "Carbs")}${small("fat", "Fat")}${small("fibre", "Fibre")}</div>${units ? `<p>${Math.round(units * 10) / 10} units of alcohol</p>` : ""}</section>`;
}

/** o: { today, now: minutes, name(id) } */
export function diaryHtml(ctx, day, o) {
  const e = eatenSoFar(ctx, day, o.today, o.now), name = (id) => (ctx.recipes[id] ? ctx.recipes[id].name : "");
  const row = (slot, x) => {
    const tick = x.id ? `<button type="button" class="tick" role="checkbox" aria-checked="${x.done}" data-tick="${slot}" data-id="${esc(x.id)}" aria-label="Ate ${esc(x.name)}"></button>` : `<span class="dot"></span>`;
    return `<div class="fr${x.done || !x.id ? "" : " todo"}${x.out ? " out" : ""}">${tick}<button type="button" class="fn" data-log="${slot}"><span>${esc(x.name)}${x.note ? `<small>${esc(x.note)}</small>` : ""}</span><b>${x.out ? "" : r0(x.m.kcal)}</b></button></div>`;
  };
  const group = (slot, rows) => {
    const sum = rows.reduce((a, x) => (x.out ? a : plus(a, x.m)), zero());
    return `<section class="card grp"><header><h3>${slot === "snack" ? "Snacks" : slot}</h3><small>${sum.kcal >= 1 ? `${r0(sum.kcal)} kcal · ${r0(sum.protein)} g protein` : ""}</small><button type="button" class="plus" data-add="${slot}" aria-label="Add to ${slot === "snack" ? "snacks" : slot}">+</button></header>${rows.map((x) => row(slot, x)).join("")}</section>`;
  };
  const items = (list) => list.map((it) => ({ name: itemText(it), m: itemMacros(ctx, it, day.date), done: true }));
  const meals = SLOTS.map((slot) => {
    const x = mealInfo(ctx, day, slot), rows = [];
    if (x.id && x.state !== "else") {
      const note = x.state === "missed" ? "not eaten" : [x.portions !== 1 ? `${x.portions}×` : "", x.pack ? (x.pack === "cold" ? "packed, eat cold" : "packed, reheat until steaming hot") : ""].filter(Boolean).join(" · ");
      rows.push({ id: x.id, name: name(x.id), note, m: plus(zero(), macrosOf(ctx, x.id, day.date), x.portions), done: x.state === "planned" && e.done[slot], out: x.state === "missed" });
    }
    return group(slot, [...rows, ...items(x.items)]);
  });
  const s = snackInfo(ctx, day);
  const snacks = s.ids.map((id) => ({ id, name: name(id), m: macrosOf(ctx, id, day.date), out: s.out.includes(id), note: s.out.includes(id) ? "not eaten" : "", done: !s.out.includes(id) && e.done[`snack:${id}`] }));
  return summary(e, fullTargets(ctx.targets), e.units) + meals.join("") + group("snack", [...snacks, ...items(s.items)]);
}
