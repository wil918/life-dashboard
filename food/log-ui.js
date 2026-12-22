// The sheets for logging what was really eaten and cooked. The planner and the phone page
// both use them: each gives a box to draw in and the week's snapshot (phone.js).
import { SLOTS, ESTIMATES, num, zero, plus, cookId, cookDoc, macrosOf, cookedMacros, itemMacros, mealInfo, snackInfo, dayTotals, suggest, onPlan, fitOrders } from "./log.js";
import { food, looksOff } from "./products.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r0 = (n) => Math.round(num(n)).toLocaleString("en-GB");
const plain = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const byWeight = (it) => it.unit === "g" || it.unit === "ml"; // counted per gram or ml, shown per 100
const trim = (n) => String(Math.round(num(n) * 100) / 100);

/** The log's copy in this browser: written here at once, sent to the Mac, retried when it was offline. */
export function createStore(key, onChange, onSent = () => {}) {
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  let docs = read(key), pend = read(key + ".pending"), last = 0;
  const keep = () => { localStorage.setItem(key, JSON.stringify(docs)); localStorage.setItem(key + ".pending", JSON.stringify(pend)); };
  async function flush() {
    for (const doc of Object.values(pend)) {
      try {
        const r = await fetch("/api/phone/log", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doc }), signal: AbortSignal.timeout(10000) });
        if (!r.ok && r.status >= 500) continue;
        if (r.ok || r.status === 400 || r.status === 413) { if (pend[doc.id] === doc) delete pend[doc.id]; }
      } catch { return; } // offline: stays for the next time
    }
    keep();
  }
  return {
    get docs() { return docs; },
    get waiting() { return Object.keys(pend).length; },
    put(doc) {
      last = Math.max(Date.now(), last + 1);
      const d = { ...doc, at: last };
      docs = { ...docs, [d.id]: d }; pend[d.id] = d;
      keep(); onChange(); flush().then(onSent);
      return d;
    },
    async load() {
      await flush();
      try {
        const r = await fetch("/api/phone/log", { cache: "no-store", signal: AbortSignal.timeout(10000) });
        if (!r.ok) return;
        const next = { ...(await r.json()).docs };
        for (const d of Object.values(pend)) if (!next[d.id] || next[d.id].at < d.at) next[d.id] = d;
        const same = JSON.stringify(next) === JSON.stringify(docs);
        docs = next; keep();
        if (!same) onChange();
      } catch { /* offline: the copy here is used */ }
    },
  };
}

/** "420 kcal and 31 g protein under the plan" */
export function gapText(g) {
  const bits = [];
  if (Math.abs(g.kcal) >= 50) bits.push(`${r0(Math.abs(g.kcal))} kcal ${g.kcal < 0 ? "under" : "over"}`);
  if (Math.abs(g.protein) >= 5) bits.push(`${r0(Math.abs(g.protein))} g protein ${g.protein < 0 ? "under" : "over"}`);
  return bits.join(", ") || "level";
}
export const itemText = (it) => `${byWeight(it) ? `${trim(it.n)} ${it.unit} ` : num(it.n ?? 1) !== 1 ? `${trim(it.n)} × ` : ""}${it.name}`;
export const itemsText = (items) => items.map(itemText).join(", ");

/**
 * o: { box: element the sheet draws in, show(), close(), ctx(): snapshot + {log}, put(doc), today(): iso, openRecipe(id, date),
 *      products?: {scan(): number or null, lookup(code), save(food)} for scanning barcodes (products.js) }
 */
export function createLogUI(o) {
  let view = null; // {kind: "meal"|"snack"|"cook"|"add", date, slot, r, find, own}
  const now = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const dayOf = (date) => o.ctx().days.find((d) => d.date === date);
  const nice = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

  // ---------- the day: eaten against the target, the gap, what to have next ----------
  function dayCard(date) {
    const ctx = o.ctx(), day = dayOf(date);
    if (!day || !day.meals || day.meals.off) return "";
    const t = dayTotals(ctx, day), T = ctx.targets || {}, today = date === o.today(), future = date > o.today();
    const bar = (k, unit) => `<div class="lg-bar"><span>${k === "kcal" ? "Calories" : "Protein"}</span><b>${r0(t.total[k])}</b>${T[k] ? `<small>of ${r0(T[k])} ${unit}</small><i><u style="width:${Math.min(100, (t.total[k] / T[k]) * 100)}%"></u></i>` : `<small>${unit}</small>`}</div>`;
    let html = `<div class="lg-day"><div class="lg-bars">${bar("kcal", "kcal")}${bar("protein", "g")}</div><p class="lg-small">${future ? "As planned." : today ? "The whole day, with the meals still to come as planned." : "Meals you didn't change count as eaten."}${t.units ? ` ${trim(t.units)} units of alcohol.` : ""}</p>`;
    if (today) html += suggestHtml(ctx, date);
    return html + "</div>";
  }
  function suggestHtml(ctx, date) {
    const s = suggest(ctx, date, now());
    if (!s) return "";
    const units = s.gap && Math.round(num(gapUnits(ctx, date)) * 10) / 10;
    const drink = units > 14 ? `<p class="lg-small">${units} units this week, over your 14.</p>` : "";
    if (s.ok) return `<p class="lg-gap ok">On plan over the last 7 days.</p>${drink}`;
    const name = (id) => ctx.recipes[id] ? ctx.recipes[id].name : "";
    const opt = (x, i) => {
      const what = x.swap ? `${cap(x.slot)}: ${name(x.swap)}` : [x.add.length ? x.add.map(name).join(" + ") : "", x.drop.length ? `${x.add.length ? "instead of " : "Leave out "}${x.drop.map(name).join(", ")}` : ""].filter(Boolean).join(" ");
      const left = onPlan(x.after) ? "back on plan" : `then ${gapText(x.after)}`;
      return `<div class="lg-opt"><div><b>${esc(what)}</b><small>${x.d.kcal >= 0 ? "+" : "−"}${r0(Math.abs(x.d.kcal))} kcal, ${x.d.protein >= 0 ? "+" : "−"}${r0(Math.abs(x.d.protein))} g protein, ${esc(left)}${x.notes.length ? `. ${esc(cap(x.notes.join(", ")))}` : ""}</small></div><button type="button" class="lg-btn" data-lg="take" data-i="${i}" data-date="${esc(date)}">${x.drop.length && !x.add.length ? "Leave out" : "Have it"}</button></div>`;
    };
    const over = s.gap.kcal > 0;
    return `<p class="lg-gap">Last 7 days: ${esc(gapText(s.gap))} the plan.</p>${drink}${s.options.length ? `<h4>${over ? "To even it out" : "To catch up"}</h4>${s.options.map(opt).join("")}` : `<p class="lg-small">Nothing that fits today closes it. It evens out over the next days.</p>`}`;
  }
  const gapUnits = (ctx, date) => ctx.days.filter((d) => d.date <= date).reduce((a, d) => a + dayTotals(ctx, d).units, 0);
  function take(i, date) {
    const ctx = o.ctx(), s = suggest(ctx, date, now()), x = s && s.options[i];
    if (!x) return;
    const it = (id) => ({ r: id, name: ctx.recipes[id].name, n: 1, ...macrosOf(ctx, id, date) });
    if (x.swap) { o.put({ id: `${date}:${x.slot}`, date, slot: x.slot, state: "else", items: [it(x.swap)] }); return; }
    const old = ctx.log[`${date}:snack`] || {};
    o.put({ ...old, id: `${date}:snack`, date, slot: "snack", items: [...(old.items || []), ...x.add.map(it)], out: [...(old.out || []), ...x.drop] });
  }

  // ---------- picking what was eaten ----------
  function quickList(ctx) {
    const seen = new Set(), recent = [];
    for (const d of Object.values(ctx.log).filter((x) => x.items).sort((a, b) => b.at - a.at)) for (const it of d.items) {
      if (it.r || seen.has(it.name)) continue;
      seen.add(it.name); recent.push(it);
    }
    const rec = Object.values(ctx.recipes).filter((r) => r.macros && r.macros.kcal != null).map((r) => ({ r: r.id, name: r.name, ...plus(zero(), r.macros) }));
    // lunch or dinner out: the orders nearest to the meal they replace
    const meal = view.slot === "lunch" || view.slot === "dinner" ? mealInfo(ctx, dayOf(view.date), view.slot).planned : null;
    const chain = (x) => ({ ...x, name: `${x.group.replace(/ UK$/, "")}: ${x.name}` });
    const fit = meal ? fitOrders(ctx.orders, meal.kcal ? meal : { kcal: 800, protein: 55 }).map(chain) : [];
    const g = [["Had before", recent.slice(0, 8)], [FIT, fit], ["Typical portions, estimated", ESTIMATES], ["Your recipes, one portion", rec]];
    for (const q of ctx.quick || []) { let x = g.find((y) => y[0] === q.group); if (!x) g.push(x = [q.group, []]); x[1].push(q); }
    return g;
  }
  const FIT = "Fast food nearest to this meal";
  let shown = []; // what the visible rows stand for
  function rowsHtml() {
    const ctx = o.ctx(), words = plain(view.find).split(/\s+/).filter(Boolean);
    shown = [];
    const html = quickList(ctx).map(([label, list]) => {
      let hits = list.filter((x) => words.every((w) => plain(`${x.name} ${label}`).includes(w)));
      if (!words.length) { if (label !== "Had before" && label !== FIT && !label.startsWith("Typical")) return ""; }
      hits = hits.slice(0, words.length ? 40 : 24);
      if (!hits.length) return "";
      return `<h4>${esc(label)}</h4>${hits.map((x) => {
        shown.push(x);
        const g = byWeight(x), f = g ? 100 : 1;
        return `<button type="button" class="lg-row" data-lg="add" data-i="${shown.length - 1}"><span>${esc(x.name)}</span><small>${x.est ? "about " : ""}${r0(x.kcal * f)} kcal · ${r0(x.protein * f)} g${g ? ` per 100 ${x.unit}` : ""}</small></button>`;
      }).join("")}`;
    }).join("");
    return html || `<p class="lg-small">Nothing with that name. Add it with its numbers above.</p>`;
  }
  function picker() {
    return `${o.products ? `<button type="button" class="lg-scan" data-lg="scan"><i></i>Scan a barcode</button>` : ""}<input class="lg-in lg-find" data-lg-in="find" type="search" placeholder="Search food, drinks, ingredients" aria-label="Search food" autocomplete="off" autocorrect="off" value="${esc(view.find || "")}">
      <button type="button" class="lg-link" data-lg="own">${view.own ? "Close" : "Not in the list? Enter it yourself"}</button>
      ${view.own ? `<form class="lg-own" data-lg-form="own"><label>What<input class="lg-in" name="name" maxlength="80" required value="${esc(view.find || "")}"></label><div><label>kcal<input class="lg-in" name="kcal" inputmode="decimal" required></label><label>Protein g<input class="lg-in" name="protein" inputmode="decimal"></label><label>Carbs g<input class="lg-in" name="carbs" inputmode="decimal"></label><label>Fat g<input class="lg-in" name="fat" inputmode="decimal"></label></div><p class="lg-small" data-lg-msg></p><button class="lg-btn">Add</button></form>` : ""}
      <div class="lg-rows">${rowsHtml()}</div>`;
  }

  // ---------- a scanned product: how much of it, or its numbers when nobody has them ----------
  async function lookUp(code) {
    const v = view;
    v.food = { code, state: "wait" }; draw();
    const r = await o.products.lookup(code);
    if (view !== v || !v.food || v.food.code !== code) return; // closed meanwhile
    v.food = { code, ...r }; draw();
  }
  async function startScan() {
    const v = view, code = await o.products.scan();
    if (code && view === v) lookUp(code);
  }
  /** Amounts to tap: [n, label], the first label of each amount kept. */
  function amounts(f) {
    const all = [[f.serving, "One serving"], ...(f.pack <= 2500 ? [[f.pack && f.pack / 2, "Half the pack"], [f.pack, "Whole pack"]] : []), [100, ""]];
    return all.filter(([n], i) => n && all.findIndex((x) => x[0] === n) === i);
  }
  function foodHtml() {
    const x = view.food, f = x.food, back = `<div class="lg-head"><div><h3>${esc(f ? f.name : x.state === "wait" ? "Looking it up…" : x.name || "New product")}</h3><p>Barcode ${esc(x.code)}</p></div><button type="button" class="lg-link" data-lg="unscan">Back</button></div>`;
    if (x.state === "wait") return back;
    if (f && !x.edit) {
      const n = x.n ?? (f.serving || 100), p = (k) => r0(f[k] * 100);
      return `${back}<p class="lg-small">Per 100 ${f.unit}: ${p("kcal")} kcal · ${p("protein")} g protein · ${p("carbs")} g carbs · ${p("fat")} g fat. ${f.own ? "Your numbers." : "From Open Food Facts."}</p>
        ${!f.own && looksOff(f) ? `<p class="lg-warn">The calories don't add up from the rest, so check them against the pack.</p>` : ""}
        <button type="button" class="lg-link" data-lg="fix">Different on the pack? Change it</button>
        <h4>How much did you have?</h4><div class="lg-chips">${amounts(f).map(([v, t]) => `<button type="button" data-lg="much" data-n="${v}" aria-pressed="${v === n}">${t ? `${t}, ` : ""}${trim(v)} ${f.unit}</button>`).join("")}</div>
        <form class="lg-much" data-lg-form="much"><label><input class="lg-in" name="n" data-lg-in="much" inputmode="decimal" value="${trim(n)}" aria-label="Amount">${f.unit}</label><span data-lg-sum>${sumText(f, n)}</span><button class="lg-btn">Add</button></form>`;
    }
    const why = { missing: "Open Food Facts doesn't have its numbers.", offline: "No internet, so it can't be looked up.", busy: "Open Food Facts isn't answering right now." }[x.state] || "";
    const v = (k) => (f ? trim(f[k] * 100) : ""), box = (k, label) => `<label>${label}<input class="lg-in" name="${k}" inputmode="decimal" value="${v(k)}"${k === "kcal" ? " required" : ""}></label>`;
    return `${back}<p class="lg-small">${why} ${why ? "Copy them from the pack once and this phone remembers them." : "Copy the numbers from the pack."}</p>${x.state === "offline" || x.state === "busy" ? `<button type="button" class="lg-link" data-lg="retry">Try again</button>` : ""}
      <form class="lg-own" data-lg-form="product"><label>What<input class="lg-in" name="name" maxlength="80" required value="${esc(f ? f.name : x.name || "")}"></label>
      <h4>Per 100 <select class="lg-unit" name="unit" aria-label="Unit">${["g", "ml"].map((u) => `<option${f && f.unit === u ? " selected" : ""}>${u}</option>`).join("")}</select></h4><div>${box("kcal", "kcal")}${box("protein", "Protein g")}${box("carbs", "Carbs g")}${box("fat", "Fat g")}</div><p class="lg-small" data-lg-msg></p><button class="lg-btn">Save</button></form>`;
  }
  const sumText = (f, n) => (n > 0 ? `${r0(f.kcal * n)} kcal · ${r0(f.protein * n)} g protein` : "");
  const typed = (el) => Number(el.value.trim().replace(",", ".") || 0);

  const itemRows = (ctx, items, date) => items.map((it, i) => { const m = itemMacros(ctx, it, date); return `<div class="lg-item"><div><b>${esc(it.name)}</b><small>${r0(m.kcal)} kcal · ${r0(m.protein)} g protein</small></div><label><input class="lg-in" data-lg-in="n" data-i="${i}" inputmode="decimal" value="${trim(it.n ?? 1)}" aria-label="How much ${esc(it.name)}">${byWeight(it) ? it.unit : "×"}</label><button type="button" class="lg-x" data-lg="del" data-i="${i}" aria-label="Remove ${esc(it.name)}">×</button></div>`; }).join("");
  const head = (title, sub) => `<div class="lg-head"><div><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ""}</div><button type="button" class="lg-link" data-lg="close">Done</button></div>`;

  // ---------- one meal ----------
  function mealHtml() {
    const ctx = o.ctx(), day = dayOf(view.date), m = mealInfo(ctx, day, view.slot), r = ctx.recipes[m.id];
    const mode = view.mode || m.state;
    const seg = (k, t) => `<button type="button" data-lg="state" data-k="${k}" aria-pressed="${mode === k}">${t}</button>`;
    let body = "";
    if (mode === "planned" && r) {
      const x = plus(zero(), m.actual);
      body = `<h4>How much of it</h4><div class="lg-chips">${[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => `<button type="button" data-lg="portions" data-n="${n}" aria-pressed="${m.portions === n}">${n === 1 ? "All of it" : `${n}×`}</button>`).join("")}</div><p class="lg-small">${r0(x.kcal)} kcal · ${r0(x.protein)} g protein</p><button type="button" class="lg-link" data-lg="recipe" data-r="${esc(m.id)}">Open the recipe</button>${m.items.length ? `<h4>And with it</h4><div class="lg-list">${itemRows(ctx, m.items, view.date)}</div>` : ""}<div><button type="button" class="lg-link" data-lg="more">Add something you had with it</button></div>`;
    } else if (mode === "else") {
      const none = !m.items.length;
      body = `${none ? "" : `<h4>You had</h4><div class="lg-list">${itemRows(ctx, m.items, view.date)}</div><p class="lg-small">${r0(m.actual.kcal)} kcal · ${r0(m.actual.protein)} g protein, planned was ${r0(m.planned.kcal)} · ${r0(m.planned.protein)} g</p>${dayCard(view.date)}`}<h4>${none ? "What did you have?" : "Anything else with it?"}</h4>${picker()}`;
    } else body = `<p class="lg-small">Counts as nothing eaten. ${r ? `That's ${r0(m.planned.kcal)} kcal and ${r0(m.planned.protein)} g protein less.` : ""}</p>`;
    return `${head(`${cap(view.slot)}, ${nice(view.date)}`, r ? `Planned: ${r.name}` : "Nothing planned")}<div class="lg-seg">${r ? seg("planned", "Had it") : ""}${seg("else", "Something else")}${r ? seg("missed", "Missed it") : ""}</div>${body}${mode === "else" && m.items.length ? "" : dayCard(view.date)}`;
  }
  function snackHtml() {
    const ctx = o.ctx(), s = snackInfo(ctx, dayOf(view.date));
    const own = s.ids.map((id) => ctx.recipes[id]).filter(Boolean);
    return `${head(`Snacks, ${nice(view.date)}`)}${own.length ? `<h4>Planned</h4><div class="lg-list">${own.map((r) => { const m = macrosOf(ctx, r.id, view.date); return `<label class="lg-check"><input type="checkbox" data-lg-in="had" data-r="${esc(r.id)}"${s.out.includes(r.id) ? "" : " checked"}><span>${esc(r.name)}<small>${r0(m.kcal)} kcal · ${r0(m.protein)} g protein</small></span></label>`; }).join("")}</div>` : ""}${s.items.length ? `<h4>Extra</h4><div class="lg-list">${itemRows(ctx, s.items, view.date)}</div>` : ""}${dayCard(view.date)}<h4>Add a snack or drink</h4>${picker()}`;
  }

  // ---------- adding food to a day, straight from the diary ----------
  /** The meal it's most likely for: by the clock today, unless that one is logged already. */
  function slotNow(date) {
    const t = now(), slot = date !== o.today() ? "snack" : t < 660 ? "breakfast" : t < 960 ? "lunch" : t >= 1050 && t < 1320 ? "dinner" : "snack";
    return slot !== "snack" && o.ctx().log[`${date}:${slot}`] ? "snack" : slot;
  }
  /** The planned meal that what's added could replace, or null. */
  const planned = () => { if (view.slot === "snack") return null; const ctx = o.ctx(), m = mealInfo(ctx, dayOf(view.date), view.slot); return m.state === "planned" && ctx.recipes[m.id] ? { name: ctx.recipes[m.id].name, logged: m.logged } : null; };
  const beside = () => { const p = planned(); return !!p && (view.beside ?? p.logged); };
  function addHtml() {
    const p = planned(), b = beside();
    const slots = [...SLOTS, "snack"].map((s) => `<button type="button" data-lg="slot" data-k="${s}" aria-pressed="${view.slot === s}">${cap(s)}</button>`).join("");
    return `${head("Add food", nice(view.date))}<div class="lg-seg">${slots}</div>${p ? `<div class="lg-chips lg-or"><button type="button" data-lg="beside" data-k="" aria-pressed="${!b}">Instead of ${esc(p.name)}</button><button type="button" data-lg="beside" data-k="1" aria-pressed="${b}">As well as it</button></div>` : ""}${picker()}`;
  }

  // ---------- real amounts while cooking ----------
  function perHtml(ctx) {
    const r = ctx.recipes[view.r], doc = ctx.log[cookId(view.date, view.r)] || {}, live = doc.gone ? {} : doc;
    const m = live.per ? plus(zero(), live.per) : macrosOf({ ...ctx, log: Object.fromEntries(Object.entries(ctx.log).filter(([, d]) => d.r !== view.r)) }, view.r, view.date);
    const dk = m.kcal - num(r.macros && r.macros.kcal), dp = m.protein - num(r.macros && r.macros.protein);
    const diff = Math.abs(dk) >= 1 || Math.abs(dp) >= 0.5 ? `${dk < 0 ? "−" : "+"}${r0(Math.abs(dk))} kcal, ${dp < 0 ? "−" : "+"}${r0(Math.abs(dp))} g protein against the recipe` : "same as the recipe";
    return `<b>${r0(m.kcal)}</b> kcal <b>${r0(m.protein)}</b> g protein <b>${r0(m.carbs)}</b> g carbs <b>${r0(m.fat)}</b> g fat<small>One portion, ${diff}</small>`;
  }
  function cookHtml() {
    const ctx = o.ctx(), r = ctx.recipes[view.r], doc = ctx.log[cookId(view.date, view.r)] || {}, a = doc.gone ? {} : doc.amounts || {};
    const cooked = (r.lines || []).some((l) => /mince|chicken|dry|lentil/i.test(l.item));
    const line = (l) => `<label class="lg-ing"><span>${esc(l.item)}${l.all ? "<small>the whole pack</small>" : l.per ? "" : "<small>no label numbers, so it doesn't change the calories</small>"}</span><span class="lg-amt"><input class="lg-in" data-lg-in="amt" data-key="${esc(l.key)}" inputmode="decimal" enterkeyhint="next" placeholder="${trim(l.qty)}" value="${a[l.key] == null ? "" : trim(a[l.key])}"><i>${esc(l.unit === "g" || l.unit === "ml" ? l.unit : "")}</i></span></label>`;
    return `${head(r.name, `What really went in, for ${r.amountsFor}`)}
      <div class="lg-per" data-lg-per>${perHtml(ctx)}</div>
      <p class="lg-small">Leave a box blank and it counts the recipe's amount, shown in grey.${cooked ? " Weigh meat raw and rice, pasta and lentils dry." : ""}</p>
      <div class="lg-list">${(r.lines || []).map(line).join("")}${r.batch ? `<label class="lg-ing"><span>Portions it made</span><span class="lg-amt"><input class="lg-in" data-lg-in="made" inputmode="decimal" placeholder="${trim(r.portions)}" value="${doc.portions && !doc.gone ? trim(doc.portions) : ""}"><i></i></span></label>` : ""}<label class="lg-ing"><span>Cooked on</span><input class="lg-in lg-date" type="date" data-lg-in="date" max="${esc(o.today())}" value="${esc(view.date)}"></label></div>
      ${(r.parts || []).length ? `<p class="lg-small">${r.parts.map((p) => { const real = p.id && cookDoc(ctx, p.id, view.date); return `${esc(p.name)}: ${real ? `your amounts from ${esc(nice(real.date))} are used` : `the recipe's amounts${p.id ? ` (<button type="button" class="lg-link" data-lg="weigh" data-r="${esc(p.id)}">enter yours</button>)` : ""}`}.`; }).join(" ")}</p>` : ""}
      <p class="lg-small">Saved as you type. ${r.batch || r.ahead ? "Every meal made from this batch uses it for the next 10 days." : `Used for ${esc(nice(view.date))} only.`}</p>
      <button type="button" class="lg-link" data-lg="reset"${Object.keys(a).length || (doc.portions && !doc.gone) ? "" : " hidden"}>Back to the recipe's amounts</button>
      ${r.method && r.method.length ? `<h4>Method</h4><ol class="lg-steps">${r.method.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : ""}`;
  }
  function saveCook() {
    const ctx = o.ctx(), r = ctx.recipes[view.r], amounts = {};
    let bad = false;
    const val = (el) => { const t = el.value.trim().replace(",", "."); const ok = t === "" || /^\d*\.?\d+$|^\d+\.$/.test(t); el.classList.toggle("bad", !ok); if (!ok) bad = true; return t === "" || !ok ? null : Number(t); };
    for (const el of o.box.querySelectorAll("[data-lg-in=amt]")) { const v = val(el); if (v != null) amounts[el.dataset.key] = v; }
    const made = o.box.querySelector("[data-lg-in=made]"), portions = made ? val(made) : null;
    if (bad) return;
    const id = cookId(view.date, view.r), any = Object.keys(amounts).length || portions > 0;
    if (!any && !ctx.log[id]) return;
    o.put(any ? { id, date: view.date, r: view.r, name: r.name, amounts, portions: portions > 0 ? portions : null, per: cookedMacros(ctx, view.r, view.date, amounts, portions) } : { id, date: view.date, r: view.r, gone: true });
    o.box.querySelector("[data-lg-per]").innerHTML = perHtml(o.ctx());
    o.box.querySelector("[data-lg=reset]").hidden = !any;
  }

  function draw(keep) {
    if (!view) return;
    const top = o.box.scrollTop;
    o.box.innerHTML = `<div class="lg">${view.food ? foodHtml() : view.kind === "add" ? addHtml() : view.kind === "cook" ? cookHtml() : view.slot === "snack" ? snackHtml() : mealHtml()}</div>`;
    o.box.scrollTop = keep ? top : 0;
    o.show();
  }
  const cur = () => { const ctx = o.ctx(); return ctx.log[`${view.date}:${view.slot}`] || {}; };
  function putSlot(x) {
    const base = { id: `${view.date}:${view.slot}`, date: view.date, slot: view.slot };
    if (view.slot === "snack") o.put({ ...base, items: cur().items || [], out: cur().out || [], had: cur().had || [], ...x });
    else o.put({ ...base, ...x });
  }
  // food added next to the planned meal, not instead of it
  const asPlanned = () => (view.kind === "add" ? beside() : view.mode !== "else" && cur().state === "planned");
  const setItems = (items) => putSlot(view.slot === "snack" ? { items } : asPlanned() ? { state: "planned", portions: cur().portions ?? 1, items } : { state: "else", items });
  const addItem = (x) => {
    // an order goes in as its items, so each can be changed
    const add = (x.of || [x]).map(({ group: _, ...it }) => ({ ...it, n: it.n ?? (byWeight(it) ? 100 : 1) }));
    setItems([...(cur().items || []), ...add]);
    if (view.kind === "add") { view = null; o.close(); return; }
    view.find = ""; view.own = false; draw();
  };

  o.box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-lg]");
    if (!b) return;
    const k = b.dataset.lg;
    if (k === "take") { take(+b.dataset.i, b.dataset.date); if (view) draw(true); return; }
    if (!view) return;
    e.preventDefault();
    if (k === "close") { view = null; o.close(); return; }
    if (k === "recipe") { const d = view.date; view = null; o.openRecipe(b.dataset.r, d); return; }
    if (k === "weigh") { view = { kind: "cook", r: b.dataset.r, date: view.date }; draw(); return; }
    if (k === "state") {
      view.mode = b.dataset.k;
      // "something else" is only saved once there's something in it
      if (view.mode === "planned") putSlot({ state: "planned", portions: 1, items: cur().state === "planned" ? cur().items || [] : [] });
      else if (view.mode !== "else") putSlot({ state: view.mode });
      else if (cur().state === "missed") putSlot({ state: "else", items: [] });
    }
    if (k === "portions") putSlot({ state: "planned", portions: +b.dataset.n, items: cur().state === "planned" ? cur().items || [] : [] });
    if (k === "slot") { view.slot = b.dataset.k; view.beside = undefined; }
    if (k === "beside") view.beside = !!b.dataset.k;
    if (k === "more") { view = { kind: "add", date: view.date, slot: view.slot, beside: true }; draw(); return; }
    if (k === "add") { addItem(shown[+b.dataset.i]); return; }
    if (k === "scan") { startScan(); return; }
    if (k === "retry") { lookUp(view.food.code); return; }
    if (k === "unscan") { if (view.food.edit) view.food.edit = false; else view.food = null; draw(); return; }
    if (k === "fix") { view.food.edit = true; draw(); return; }
    if (k === "much") view.food.n = +b.dataset.n;
    if (k === "del") setItems((cur().items || []).filter((_, i) => i !== +b.dataset.i));
    if (k === "own") view.own = !view.own;
    if (k === "reset") o.put({ id: cookId(view.date, view.r), date: view.date, r: view.r, gone: true });
    draw(true);
  });
  o.box.addEventListener("submit", (e) => {
    if (!e.target.dataset.lgForm || !view) return;
    e.preventDefault();
    if (e.target.dataset.lgForm === "much") {
      const n = typed(e.target.elements.n), { serving: _s, pack: _p, at: _a, own: _o, ...it } = view.food.food;
      if (!(n > 0 && n < 10000)) { e.target.elements.n.classList.add("bad"); return; }
      view.food = null;
      addItem({ ...it, n });
      return;
    }
    if (e.target.dataset.lgForm === "product") {
      const x = view.food, f = e.target.elements, per100 = Object.fromEntries(["kcal", "protein", "carbs", "fat"].map((k) => [k, typed(f[k])]));
      const bad = !Object.values(per100).every((n) => n >= 0) || per100.kcal > 950 || per100.protein + per100.carbs + per100.fat > 105;
      if (!f.name.value.trim() || bad) { e.target.querySelector("[data-lg-msg]").textContent = "Those can't be per 100. Use the per 100 column on the pack."; return; }
      const old = x.food || {};
      const made = food({ code: x.code, name: f.name.value, unit: f.unit.value, per100: { ...per100, fibre: (old.fibre || 0) * 100, alcohol: (old.units || 0) * 1000 }, serving: old.serving, pack: old.pack, own: true });
      view.food = { code: x.code, state: "found", food: o.products.save(made) };
      draw();
      return;
    }
    const f = e.target.elements, v = (k) => Number(f[k].value.trim().replace(",", ".") || 0);
    if (!f.name.value.trim() || !["kcal", "protein", "carbs", "fat"].every((k) => v(k) >= 0) || !(v("kcal") < 10000)) { e.target.querySelector("[data-lg-msg]").textContent = "Numbers only, please."; return; }
    addItem({ name: f.name.value.trim(), kcal: v("kcal"), protein: v("protein"), carbs: v("carbs"), fat: v("fat"), fibre: 0 });
  });
  let timer = null;
  o.box.addEventListener("input", (e) => {
    const k = e.target.dataset.lgIn;
    if (!view || !k) return;
    if (k === "find") { view.find = e.target.value; o.box.querySelector(".lg-rows").innerHTML = rowsHtml(); }
    if (k === "much") { view.food.n = typed(e.target); o.box.querySelector("[data-lg-sum]").textContent = sumText(view.food.food, view.food.n); }
    if (k === "amt" || k === "made") { clearTimeout(timer); timer = setTimeout(() => { if (view && view.kind === "cook") saveCook(); }, 400); }
  });
  o.box.addEventListener("change", (e) => {
    const k = e.target.dataset.lgIn;
    if (!view || !k) return;
    if (k === "amt" || k === "made") { clearTimeout(timer); saveCook(); }
    if (k === "date" && e.target.value && e.target.value <= o.today()) {
      // the same amounts, moved to the day it was really cooked
      const ctx = o.ctx(), from = ctx.log[cookId(view.date, view.r)];
      const old = view.date; view.date = e.target.value;
      if (from && !from.gone && view.date !== old) { o.put({ id: from.id, date: old, r: view.r, gone: true }); o.put({ ...from, id: cookId(view.date, view.r), date: view.date }); }
      draw(true);
    }
    if (k === "n") {
      const n = Number(e.target.value.trim().replace(",", "."));
      if (!(n > 0)) { draw(true); return; }
      setItems((cur().items || []).map((it, i) => (i === +e.target.dataset.i ? { ...it, n } : it)));
      draw(true);
    }
    if (k === "had") {
      const out = new Set(cur().out || []);
      if (e.target.checked) out.delete(e.target.dataset.r); else out.add(e.target.dataset.r);
      putSlot({ out: [...out], had: (cur().had || []).filter((id) => !out.has(id)) }); draw(true);
    }
  });
  // leaving mid-word: what's typed is still saved
  const leave = () => { if (view && view.kind === "cook" && timer) { clearTimeout(timer); timer = null; saveCook(); } view = null; };

  return {
    openMeal(date, slot) { leave(); view = { kind: "meal", date, slot }; draw(); },
    openCook(r, date) { leave(); view = { kind: "cook", r, date: date > o.today() ? o.today() : date }; draw(); },
    closed: leave,
    openAdd(date, slot, scanning) { leave(); view = { kind: "add", date, slot: slot || slotNow(date) }; draw(); if (scanning) startScan(); },
    /** The tick in the diary: eaten, or not. */
    tick(date, slot, id, on) {
      const key = `${date}:${slot}`, old = o.ctx().log[key] || {}, base = { ...old, id: key, date, slot };
      if (slot !== "snack") { o.put(on ? { ...base, state: "planned", portions: old.portions ?? 1, items: old.state === "planned" ? old.items || [] : [] } : { id: key, date, slot, state: "missed" }); return; }
      const but = (list) => (list || []).filter((x) => x !== id);
      o.put({ ...base, items: old.items || [], out: on ? but(old.out) : [...but(old.out), id], had: on ? [...but(old.had), id] : but(old.had) });
    },
    suggestCard(date) { const day = dayOf(date), h = day && day.meals && !day.meals.off && date === o.today() ? suggestHtml(o.ctx(), date) : ""; return h ? `<div class="lg-day">${h}</div>` : ""; },
    dayCard, take,
    get open() { return !!view; },
  };
}
