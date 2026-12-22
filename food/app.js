// Food and gym planner page. The planning itself is in planner.js; this file keeps the
// state (localStorage "dash.food"), draws the week and talks to the shared timetable and
// task list through the dashboard's /api/fashion/* proxy.
import {
  planWeek, weekStartOf, isoDate, addDays, hm, toMin, isoAt, importExport, importExtras, isExtras, detectTerms,
  DAY_NAMES, MEAL_SLOTS, DEFAULT_SETTINGS, WORK, STORE_ORDER, listText, qtyText, packText, amountText, stretchFor,
} from "./planner.js";
import { snapshotBought } from "./planner.js";
import { withExtras, PACK_TEXT } from "./presets.js";
import { fastFoodItems, fastFoodOrders } from "./fast-food.js";
import { WATER_PRODUCTS, weekNo } from "./chores.js";
import { dayTotals, mealInfo, cookDoc, SLOTS as LOG_SLOTS } from "./log.js";
import { createLogUI, createStore, itemsText } from "./log-ui.js";
import { phonePayload, phoneSnapshot, amountsText, recipeInfo, useByText } from "./phone.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const KEY = "dash.food";
const FA = "/api/fashion";
const SOURCE = "dashboard-food";

// ---------- state ----------
function load() {
  let d;
  try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { d = {}; }
  d.weeks ||= {}; d.settings ||= {};
  return d;
}
let db = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
const library = () => db.library || null;
const allRecipes = () => withExtras((db.library && db.library.recipes) || []);
const settings = () => {
  const s = { ...DEFAULT_SETTINGS, ...db.settings };
  const byDow = gym.curve && gym.curve.samples ? gym.curve.byDow : null;
  if (byDow) s.busyness = { ...DEFAULT_SETTINGS.busyness, byDow };
  return s;
};

// From Saturday on (shopping day) the page shows the coming week.
let start = weekStartOf(new Date());
if (new Date().getDay() === 6) start = addDays(start, 7);
const wk = () => (db.weeks[isoDate(start)] ||= { busy: false, meals: {}, have: {} });

let commitments = [], ttState = "loading", plan = null, picked = null;
let gym = { connected: false }, ate = {}; // The Gym Group, and what Cronometer says you ate

async function api(method, path, body) {
  const r = await fetch(FA + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `${r.status}`);
  return r.json();
}

async function loadTimetable() {
  try {
    const all = await api("GET", "/commitments");
    commitments = all.filter((c) => c.source !== SOURCE); // our own entries never block the plan
    ttState = "ok";
  } catch {
    commitments = []; ttState = "off";
  }
  render();
}

// ---------- The Gym Group and Cronometer (fitness/ on the dashboard server) ----------
async function loadGym() {
  try { gym = await (await fetch("/api/gymgroup/status")).json(); } catch { gym = { connected: false, offline: true }; }
  render(); drawGymLink();
}
async function loadAte() {
  try { const r = await (await fetch("/api/health/days")).json(); ate = r.days || {}; healthCfg = r; } catch { ate = {}; }
  render(); drawHealthLink();
}
let healthCfg = {};
setInterval(loadGym, 5 * 60 * 1000);

// The export files can sit next to this page (they're git-ignored: personal data).
async function autoImport() {
  if (db.library) return;
  try {
    const r = await fetch("food-export.json", { cache: "no-store" });
    if (!r.ok) return;
    applyImport(await r.json());
    const x = await fetch("food-export-extras.json", { cache: "no-store" });
    if (x.ok) applyImport(await x.json());
  } catch { /* nothing there */ }
}
// a library imported before fast food and drinks were kept: add them from the file if it's here
async function addQuick() {
  if (!db.library || db.library.quick) return;
  try {
    const r = await fetch("food-export-extras.json", { cache: "no-store" });
    const { quick } = r.ok ? importExtras(await r.json()) : {};
    if (quick) { db.library.quick = quick; save(); render(); }
  } catch { /* not here: import it again in Library */ }
}
function applyImport(data) {
  if (isExtras(data)) {
    if (!db.library) throw new Error("load food-export.json first, then the extras");
    Object.assign(db.library, importExtras(data));
    save();
    return `Added ${db.library.products.length} products and ${db.library.stores.length} stores.`;
  }
  const { library: lib, settings: s } = importExport(data);
  if (!lib.recipes.length) throw new Error("no recipes in it");
  if (db.library?.products) { lib.products = db.library.products; lib.stores = db.library.stores; lib.quick = db.library.quick; }
  db.library = lib;
  db.settings = { ...db.settings, ...s };
  save();
  return `Imported ${lib.recipes.length} recipes, both food plans, ${lib.gym.normal.length} + ${lib.gym.busy.length} gym sessions.`;
}

// ---------- drawing ----------
const H0 = 6, H1 = 24; // rows of the timetable, 6:00 to midnight
const fmtDay = (d) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const gbp = (n) => "£" + n.toFixed(2);

function render() {
  const w = wk(), lib = library();
  const sat = addDays(start, 6);
  $("#weekLabel").textContent = `${fmtDay(start)} – ${fmtDay(sat)}`;
  $("#busyToggle").setAttribute("aria-checked", String(!!w.busy));
  document.body.classList.toggle("busy", !!w.busy);
  $("#workHours").hidden = !w.busy;
  $("#workStart").value = hm(Math.min(WORK.start, w.workStart ?? WORK.start));
  $("#workEnd").value = hm(Math.max(WORK.end, w.workEnd ?? WORK.end));
  $("#presetPick").hidden = !lib;
  $("#laundryToggle").setAttribute("aria-checked", String(!!(plan && plan.laundryWeek)));
  document.body.classList.toggle("empty", !lib);
  if (!lib) {
    $("#timetable").innerHTML = `<div class="empty-note"><b>No food plan yet.</b> Open <a href="#library">Library</a> and import <i>food-export.json</i> from the Food project.</div>`;
    $("#meals").innerHTML = ""; $("#shopList").innerHTML = ""; $("#detail").hidden = true;
    return;
  }
  plan = planWeek({ start, week: w, library: lib, commitments, settings: settings(), carry: carryInto(start) });
  snapNow = null;
  drawTimetable();
  $("#laundryToggle").setAttribute("aria-checked", String(!!plan.laundryWeek));
  $("#laundryToggle").title = plan.laundryWeek ? (plan.laundry ? `Laundry ${DAY_NAMES[plan.laundry.day]}: ${plan.laundry.text}` : "Laundry week, but no time fits") : "Not a laundry week";
  drawPresetPick();
  drawMeals();
  drawShopping();
  drawStatus();
  drawDetail();
  drawTonight();
  drawPhone();
  phoneSoon();
}

function drawTimetable() {
  const cols = [-1, 0, 1, 2, 3, 4, 5, 6];
  const today = isoDate(new Date());
  const rows = H1 - H0;
  let html = `<div class="tt-hours"><div class="tt-head"></div><div class="tt-body">${Array.from({ length: rows }, (_, i) => `<span style="top:${(i / rows) * 100}%">${String(H0 + i).padStart(2, "0")}</span>`).join("")}</div></div>`;
  for (const d of cols) {
    const date = addDays(start, d);
    const sl = plan.sleep.find((x) => x.day === d);
    const alarm = sl ? `<small class="alarm${sl.short ? " short" : ""}" title="${esc(alarmWhy(sl))}">⏰ ${hm(sl.alarm)}</small>` : `<small>shop</small>`;
    const head = d < 0 ? `Sat ${date.getDate()}${alarm}` : `${DAY_NAMES[d]} ${date.getDate()}${alarm}`;
    const items = plan.blocks.filter((b) => b.day === d).concat(plan.events.filter((e) => e.day === d));
    const body = items.map((e) => {
      const top = ((Math.max(e.start, H0 * 60) - H0 * 60) / (rows * 60)) * 100;
      const h = ((Math.min(e.end, H1 * 60) - Math.max(e.start, H0 * 60)) / (rows * 60)) * 100;
      if (h <= 0) return "";
      const i = plan.events.indexOf(e);
      const cu = e.custom ? (wk().custom || []).find((c) => c.id === e.custom) : null;
      const went = e.kind === "gym" && visitOn(addDays(start, e.day));
      const meta = went ? `✓ went ${hm(toMin(went.start.slice(11, 16)))}${went.minutes ? `, ${went.minutes} min` : ""}` : cu ? `${hm(cu.start)}–${hm(cu.end % 1440)}${cu.end > 1440 ? " (next day)" : ""}` : e.kind === "gym" ? `${hm(e.start)} · ${crowdWord(e.crowd)}` : e.end - e.start < 60 ? hm(e.start) : `${hm(e.start)}–${hm(e.end % 1440)}`;
      const short = e.end - e.start < 15 ? " short tick" : e.end - e.start < 60 ? " short" : "";
      const frame = i < 0 || e.kind === "travel" || e.kind === "uni" || e.kind === "work"; // clicks fall through to add busy time
      return `<button type="button" class="ev ${e.kind}${short}${frame ? " frame" : ""}${picked === i ? " picked" : ""}" ${frame ? 'tabindex="-1"' : `data-ev="${i}"`} style="top:${top}%;height:${h}%" title="${esc(e.title)} ${hm(e.start)}–${hm(e.end)}"><b>${esc(e.title)}</b><span>${meta}</span></button>`;
    }).join("");
    // bedtime the night after this day: tomorrow's alarm minus the sleep you want
    const nextSl = plan.sleep.find((x) => x.day === d + 1);
    let bed = "";
    if (nextSl && !nextSl.out) {
      const b = 1440 + nextSl.bed;
      const at = Math.min(Math.max(b, H0 * 60), H1 * 60 - 25); // after midnight: pinned to the bottom
      bed = `<div class="bed" style="top:${((at - H0 * 60) / (rows * 60)) * 100}%" title="Bed by ${hm(((b % 1440) + 1440) % 1440)} for ${settings().sleepHours} hours before the ${hm(nextSl.alarm)} alarm"><span>Bed ${hm(((b % 1440) + 1440) % 1440)}</span></div>`;
    }
    html += `<div class="tt-col${d < 0 ? " before" : ""}${isoDate(date) === today ? " today" : ""}" data-day="${d}"><div class="tt-head">${head}</div><div class="tt-body">${gridLines(rows)}${body}${bed}</div></div>`;
  }
  $("#timetable").innerHTML = html;
}
function visitOn(date) {
  const k = isoDate(date);
  return (gym.visits || []).find((v) => v.start.slice(0, 10) === k) || null;
}
function alarmWhy(sl) {
  const n = { day: "for the first thing of the day", gym: "for a morning gym session", free: "nothing on: the usual lie-in", "lie-in": "a lie-in after your night out" }[sl.why] || "";
  return `Alarm ${hm(sl.alarm)}, ${n}${sl.short ? ". Under your hours of sleep after the night out" : ""}`;
}
const gridLines = (rows) => Array.from({ length: rows }, (_, i) => `<i style="top:${(i / rows) * 100}%"></i>`).join("");
const crowdWord = (c) => (c <= 30 ? "quiet" : c <= 50 ? "fairly quiet" : c <= 70 ? "busy" : "packed");

// a dish that's cooked ahead (a batch portion, or a cooked recipe): the food exists once shopped and cooked
function isMade(id) {
  const r = allRecipes().find((x) => x.id === id);
  if (!r) return false;
  if ((r.ingredients || []).some((g) => g.unit === "portion" || /portion of batch recipe/i.test(g.item))) return true;
  return plan.cooks.some((c) => c.recipes.includes(id));
}

function recipeSelect(day, slot, sel, overridden) {
  const lib = library(), groups = { breakfast: [], lunch: [], dinner: [], snack: [] };
  for (const r of allRecipes()) (groups[r.meal] || groups.dinner).push(r);
  const order = slot === "breakfast" ? ["breakfast", "snack", "lunch", "dinner"] : ["lunch", "dinner", "breakfast", "snack"];
  const opts = order.map((g) => `<optgroup label="${g[0].toUpperCase() + g.slice(1)}">${groups[g].map((r) => `<option value="${esc(r.id)}"${r.id === sel ? " selected" : ""}>${esc(r.name)}</option>`).join("")}</optgroup>`).join("");
  const r = sel && allRecipes().find((x) => x.id === sel);
  const name = r ? `<button type="button" class="rname${overridden ? " swapped" : ""}" data-recipe="${esc(r.id)}" title="Open the recipe">${esc(r.name)}</button>` : `<span class="rname none">—</span>`;
  return `${name}<label class="swap" title="Swap this meal">⇄<select data-day="${day}" data-slot="${slot}"><option value="">—</option>${opts}</select></label>`;
}

function drawMeals() {
  const w = wk(), lib = library();
  const byId = Object.fromEntries(allRecipes().map((r) => [r.id, r]));
  const cookDays = new Map(plan.cooks.map((c) => [c.day, c]));
  const pr = plan.preset || {};
  let html = `<div class="meals-head"><h2>${esc(pr.name || "Week")}</h2><span class="sub">${esc(pr.blurb || "")} Portions ×${plan.scale}, about ${pr.avg ? `${Math.round(pr.avg.kcal + plan.stretchAvg.kcal)} kcal and ${Math.round(pr.avg.protein + plan.stretchAvg.protein)} g protein a day${plan.stretchAvg.kcal >= 5 ? ` (${Math.round(plan.stretchAvg.kcal)} kcal of it from using up whole packs)` : ""}` : "your targets"}.${pr.notes ? " " + esc(pr.notes) : ""} Swap any meal; the shopping list and cooks follow.</span>${Object.keys(w.meals || {}).length ? `<button type="button" class="link" id="resetMeals">Back to the plan</button>` : ""}${startControl()}</div><div class="days">`;
  for (const m of plan.meals) {
    const o = (w.meals || {})[m.day] || {};
    const cook = cookDays.get(m.day);
    if (m.off) { html += `<div class="day off"><h3>${DAY_NAMES[m.day]}</h3><p class="sub">Off the plan</p></div>`; continue; }
    html += `<div class="day${cook ? " cookday" : ""}"><h3>${DAY_NAMES[m.day]}${cook ? `<em title="${esc(cook.recipes.map((id) => byId[id]?.name).join(", "))}">cook</em>` : ""}</h3>`;
    const pk = plan.pack[m.day] && !("lunch" in o) ? plan.pack[m.day] : null;
    for (const s of MEAL_SLOTS) {
      const tag = s === "lunch" && pk ? ` <i class="pack" title="${esc(PACK_TEXT[pk])}">${pk === "cold" ? "packed, cold" : "packed, reheat"}</i>` : "";
      const sk = m.skipped && m.skipped[s];
      if (sk) {
        const wasId = m.missedIds && m.missedIds[s], key = `${m.day}:${s}`;
        const later = plan.shopped && sk === "skip" && wasId && isMade(wasId) && !(w.skipBeforeShop && key in w.skipBeforeShop);
        html += `<div class="slot missed"><span>${s}</span><div class="mrow"><s>${esc(wasId ? byId[wasId]?.name || "" : "")}</s>${sk === "push" ? "<em title=\"Moved to the next days; the last one is spare\">moved on</em>" : "<em>missed</em>"}<button type="button" class="x" data-unskip="${m.day}:${s}" title="Put it back">↺</button></div>${later ? `<button type="button" class="link" data-push="${m.day}:${s}">Eat it later in the week</button>` : ""}${hadHtml(m.day, s)}</div>`;
        continue;
      }
      const moved = m.pushed && m.pushed[s] ? ` <i class="pack" title="Moved from an earlier missed meal">moved</i>` : "";
      html += `<div class="slot"><span>${s}${tag}${moved}</span><div class="mrow">${recipeSelect(m.day, s, m[s], s in o)}${m[s] ? `<button type="button" class="x" data-skip="${m.day}:${s}" title="Didn't have it (ate out, or something else)">×</button>` : ""}</div></div>`;
    }
    html += `<div class="snacks">${(m.snacks || []).map((id) => byId[id] ? `<span class="snack" data-recipe="${esc(id)}" title="Open the recipe">${esc(byId[id].name)} <small>${esc(amountsText(byId[id], plan.scale, plan.stretch))}</small></span>` : "").join(" · ")}</div>`;
    const a = ate[isoDate(addDays(start, m.day))], t = lib.targets || {};
    const date = isoDate(addDays(start, m.day));
    if (!(a && a.kcal != null) && date <= isoDate(new Date())) {
      // from the log here and on the phone: planned meals count unless you said otherwise
      const d = dayTotals(logCtx(), logCtx().days[m.day]), pct = t.kcal ? Math.round((d.total.kcal / t.kcal) * 100) : null;
      html += `<button type="button" class="ate" data-day-log="${m.day}" title="What you had, with planned meals counted unless you changed them. Click for snacks and what to have next"><span>Ate</span> <b>${Math.round(d.total.kcal)}</b> kcal${pct != null ? ` <em class="${pct < 90 ? "low" : pct > 110 ? "high" : ""}">${pct}%</em>` : ""} · ${Math.round(d.total.protein)} g protein${t.protein ? `/${Math.round(t.protein)}` : ""}</button>`;
    }
    if (a && a.kcal != null) {
      const pct = t.kcal ? Math.round((a.kcal / t.kcal) * 100) : null;
      html += `<div class="ate" title="From ${a.source === "cronometer" ? "Cronometer's export" : "Apple Health (Cronometer)"}"><span>Ate</span> <b>${Math.round(a.kcal)}</b> kcal${pct != null ? ` <em class="${pct < 90 ? "low" : pct > 110 ? "high" : ""}">${pct}%</em>` : ""}${a.protein != null ? ` · ${Math.round(a.protein)} g protein${t.protein ? `/${Math.round(t.protein)}` : ""}` : ""}</div>`;
    }
    html += `</div>`;
  }
  $("#meals").innerHTML = html + "</div>";
}

// ---------- what was really eaten and cooked (log.js; the sheets are log-ui.js) ----------
let snapNow = null; // this week as the phone gets it: the log's sums work from that
const log = createStore("dash.food.log", () => { if (!applyLog() && plan) drawMeals(); });
const makeSnap = (p, s0) => phoneSnapshot(p, s0, allRecipes(), settings(), STORE_ORDER, {
  targets: library().targets || null, quick: quickFoods(p), orders: fastFoodOrders(), past: pastGaps(s0),
});
const logCtx = () => ({ ...(snapNow ||= makeSnap(plan, start)), log: log.docs });
/** Fast food and drinks from the extras file, and single ingredients by weight. */
function quickFoods(p) {
  const ings = (p.products || []).filter((x) => x.per_100).map((x) => ({
    name: `${x.name}${/^cooked/i.test(x.label_basis || "") ? ", cooked weight" : ""}`, group: "Ingredients", unit: "g",
    ...Object.fromEntries([["kcal", "kcal_kcal"], ["protein", "pro_g"], ["carbs", "carb_g"], ["fat", "fat_g"], ["fibre", "fib_g"]].map(([k, f]) => [k, (Number(x.per_100[f]) || 0) / 100])),
  }));
  const own = fastFoodItems(), chains = new Set(own.map((x) => x.group)); // these win over an imported copy
  return [...own, ...(library().quick || []).filter((x) => !chains.has(x.group)), ...ings];
}
/** How far each day of the week before was from its plan, so the gap runs over Sundays. */
function pastGaps(s0) {
  const s = addDays(s0, -7), w = db.weeks[isoDate(s)];
  if (!w || isoDate(s) > isoDate(new Date())) return [];
  const p = planWeek({ start: s, week: w, library: library(), commitments, settings: settings(), noSwaps: true });
  const c = { ...phoneSnapshot(p, s, allRecipes(), settings(), STORE_ORDER), log: log.docs };
  return c.days.map((d) => dayTotals(c, d)).filter((t) => t.counts).map((t) => ({ date: t.date, kcal: Math.round(t.total.kcal - t.planned.kcal), protein: Math.round(t.total.protein - t.planned.protein) }));
}
/**
 * Meals logged as missed or something else (here or on the phone) also leave the plan, so
 * the cooks, the list and the spare food follow. Each entry is applied once: a change made
 * on the plan after it stays. Returns true when the week was redrawn.
 */
function applyLog() {
  let changed = false;
  for (const d of Object.values(log.docs)) {
    if (!LOG_SLOTS.includes(d.slot)) continue;
    const date = new Date(d.date + "T12:00:00"), s0 = weekStartOf(date), wkey = isoDate(s0);
    if (!db.weeks[wkey] && s0 < thisWeek()) continue; // an old week never planned here
    const w = db.weeks[wkey] ||= { busy: false, meals: {}, have: {} };
    const key = `${date.getDay()}:${d.slot}`;
    if (((w.logSeen ||= {})[key] || 0) >= d.at) continue;
    w.logSeen[key] = d.at; changed = true;
    w.skip ||= {};
    if (d.state === "else" || d.state === "missed") w.skip[key] ||= "skip"; else delete w.skip[key];
  }
  if (changed) { save(); if (library()) render(); }
  return changed;
}
const putMeal = (key, x) => { const [d, slot] = key.split(":"), date = isoDate(addDays(start, +d)); log.put({ id: `${date}:${slot}`, date, slot, ...x }); };
function hadHtml(day, slot) {
  const d = logCtx().days[day], x = mealInfo(logCtx(), d, slot);
  if (d.date > isoDate(new Date())) return "";
  return x.items.length ? `<div class="had">${esc(itemsText(x.items))} <button type="button" class="link" data-had="${day}:${slot}">Change</button></div>` : `<button type="button" class="link what" data-had="${day}:${slot}">What did you have?</button>`;
}
const closeLog = () => { ui.closed(); $("#logCard").hidden = true; };
const ui = createLogUI({
  box: $("#logIn"), ctx: logCtx, put: (d) => log.put(d), today: () => isoDate(new Date()),
  openRecipe: (id) => { closeLog(); openCard(id); },
  show: () => { closeCard(); $("#logCard").hidden = false; }, close: () => { $("#logCard").hidden = true; },
});
$("#logCard").addEventListener("click", (e) => { if (e.target.id === "logCard") closeLog(); });
setInterval(() => log.load(), 60 * 1000);
addEventListener("focus", () => log.load());

// Start the week's cooking part way through (back from home, or a few days off the plan):
// earlier cooks move to that day and each batch is made only for the days left.
function startControl() {
  const today = new Date(), here = isoDate(weekStartOf(today)) === isoDate(start);
  const from = plan.from || 0;
  const opts = DAY_NAMES.map((n, d) => `<option value="${d}"${d === from ? " selected" : ""}>${d ? `From ${n}` : "Whole week"}</option>`).join("");
  const late = today.getHours() * 60 + today.getMinutes() + 15 > 1200;
  const target = late ? (today.getDay() === 6 ? 0 : today.getDay() + 1) : today.getDay();
  const btn = here && target > 0 && from !== target ? `<button type="button" class="key" id="startToday" title="Shop and cook today (tomorrow if it is after 8 pm), with batches sized to Saturday">Start cooking today</button>` : "";
  const note = from ? `<span class="sub">Cooking from ${DAY_NAMES[from]}${plan.fromAt ? ` ${hm(plan.fromAt)}` : ""}: batches sized to the ${7 - from} days left. <button type="button" class="link" id="startReset">Whole week</button></span>` : "";
  return `<div class="start">${btn}<select id="startPick" title="Which day the week's cooking starts">${opts}</select>${note}</div>`;
}

// Spare from earlier weeks' packs (cheese, oats, frozen veg...) comes off this week's list:
// follow the weeks you planned here, up to 8 back, each passing on what it didn't use.
function carryInto(s0) {
  let carry = {};
  const lib = library();
  for (let k = 8; k >= 1; k--) {
    const s = addDays(s0, -7 * k), w = db.weeks[isoDate(s)];
    if (!w || !(w.tasks && w.tasks.shop) && !Object.keys(w.have || {}).length && !w.sentAt) { carry = {}; continue; } // a week not shopped from here
    carry = planWeek({ start: s, week: w, library: lib, commitments, settings: settings(), carry, noSwaps: true }).leftovers;
  }
  return carry;
}

function drawPresetPick() {
  const w = wk(), auto = plan.presets.find((p) => p.id === (w.busy ? "busy" : plan.term ? "term" : "normal")) || plan.preset;
  $("#presetPick").innerHTML = `<option value="">Auto: ${esc(auto ? auto.name : "")}</option>` +
    plan.presets.map((p) => `<option value="${esc(p.id)}"${w.preset === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  $("#presetPick").value = w.preset && plan.presets.some((p) => p.id === w.preset) ? w.preset : "";
  $("#presetPick").title = "The food plan for this week. Auto: busy on a busy week, term in term time, else normal.";
}
// every other week; switching it moves the whole fortnightly cycle to line up with this week
$("#laundryToggle").onclick = () => {
  const on = !plan.laundryWeek, n = weekNo(start) % 2;
  db.settings.laundry = true;
  db.settings.laundryParity = on ? n : 1 - n;
  save(); render();
};
$("#presetPick").onchange = (e) => {
  const w = wk();
  if (e.target.value) w.preset = e.target.value; else delete w.preset;
  w.meals = {}; // a different week of food: swaps made for the old one don't carry over
  save(); render();
};

function drawShopping() {
  const list = plan.shopping;
  const left = list.filter((x) => !x.have && !x.staple).length;
  $("#shopCount").textContent = list.length ? `${left} to buy` : "";
  const stores = list.some((x) => x.store) ? STORE_ORDER : [null];
  let html = "";
  for (const st of stores) {
    const items = list.filter((x) => (st ? x.store === st : true) && !x.staple);
    if (!items.length) continue;
    const total = items.filter((x) => !x.have).reduce((t, x) => t + (x.price || 0), 0);
    if (st) html += `<li class="store"><b>${esc(st)}</b><span>${st === "Co-op" ? "Wed top-up" : DAY_NAMES[((plan.from ? plan.from : -1) + 7) % 7]}${total ? ` · ≈${gbp(total)}${st === "Lidl" ? "*" : ""}` : ""}</span></li>`;
    html += items.map(row).join("");
  }
  const wt = plan.water;
  if (wt && wt.buys.length) {
    const cost = wt.cost != null ? ` · ≈${gbp(wt.cost)}` : "";
    html += `<li class="store"><b>Water</b><span>${Math.round(wt.perWeek * 10) / 10} L this week${cost}</span></li>` +
      wt.buys.map((b) => `<li class="water"><span class="q">${b.packs} ×</span><span class="it">${esc(b.product)}<small>${DAY_NAMES[(b.day + 7) % 7]}${b.run ? ", water run" : b.store === "Co-op" ? ", with the top-up" : ", with the big shop"}${b.price != null ? ` · ${gbp(b.price)}` : ""}</small></span></li>`).join("");
  }
  if (plan.shopped) {
    const extra = list.filter((x) => x.extra && !x.staple);
    const spare = list.filter((x) => x.bought && x.left > 0 && !x.extra);
    html = (extra.length ? `<li class="store"><b>Still to get</b><span>the plan changed since</span></li>` + extra.map(row).join("") : "") +
      `<li class="store"><b>Bought</b><span>${list.filter((x) => x.bought).length} items</span></li>` +
      (spare.length ? spare.map((x) => `<li class="covered"><span class="q">${esc(qtyText({ ...x, qty: Math.round(x.left) }))}</span><span class="it">${esc(x.item)} spare<small>${plan.stretch[x.key] ? "the recipes use it: bigger portions" : plan.leftovers[x.key] ? "keeps for next week" : "won't keep past this week"}</small></span></li>`).join("") : `<li class="covered"><span class="it">All of it gets used.</span></li>`);
    if (plan.spareDishes.length) {
      const byId = Object.fromEntries(allRecipes().map((r) => [r.id, r]));
      html += `<li class="store"><b>Spare meals</b><span>from missed ones</span></li>` + plan.spareDishes.map((x) => `<li class="covered"><span class="it">${esc(byId[x.id]?.name || "")}<small>${x.fellOff ? "the last one after moving the rest along: freeze it if it freezes" : `missed ${DAY_NAMES[x.day]} ${x.slot}: freeze it, or use "Eat it later in the week"`}</small></span></li>`).join("");
    }
  }
  const covered = plan.shopped ? [] : list.filter((x) => x.covered && !x.staple);
  if (covered.length) html += `<li class="store"><b>Already in</b><span>left from earlier weeks</span></li>` + covered.map((x) => `<li class="covered"><span class="q">${esc(qtyText(x))}</span><span class="it">${esc(x.item)}</span></li>`).join("");
  if (plan.swaps && plan.swaps.length) {
    const byId = Object.fromEntries(allRecipes().map((r) => [r.id, r]));
    html += `<li class="store"><b>Use it up</b><span>swaps that waste less</span></li>` + plan.swaps.map((sw, i) =>
      `<li class="swap"><span class="it">${sw.days.map((d) => DAY_NAMES[d]).join(", ")} ${sw.slot}: <b>${esc(byId[sw.to]?.name || "")}</b> instead of ${esc(byId[sw.from]?.name || "")}<small>Less left over: ${esc(sw.uses.join(", ") || "packs")}${sw.cost < 0 ? `, ${gbp(-sw.cost)} cheaper` : ""}</small></span><button type="button" class="link" data-swap="${i}">Swap</button></li>`).join("");
  }
  const staples = list.filter((x) => x.staple);
  if (staples.length) html += `<li class="store"><b>Check the cupboard</b></li>` + staples.map(row).join("");
  $("#shopList").innerHTML = html || `<li class="empty">Nothing to buy.</li>`;
}
function row(x) {
  const amt = (q) => qtyText({ ...x, qty: Math.round(q) });
  const w = plan.waste.items.find((i) => i.key === x.key);
  const notes = [];
  if (x.packs) {
    notes.push(`need ${amt(x.need ?? x.qty)}${x.fromCarry ? `, ${amt(x.fromCarry)} already in` : ""}`);
    if (x.left > 0) notes.push(plan.stretch[x.key] ? "recipes use the whole pack" : w ? `${amt(w.left)} spare` : `${amt(x.left)} kept for next week`);
  } else if (x.fromCarry) notes.push(`${amt(x.fromCarry)} already in`);
  const price = x.price ? `<em>${gbp(x.price)}${x.priceGuess ? "*" : ""}</em>` : "";
  const q = x.packs ? `${x.packs} × ${packText(x)}` : qtyText(x);
  return `<li class="${x.have ? "have" : ""}"><label title="For ${esc(x.for.join(", "))}${x.priceGuess ? ". *Sainsbury's price; Lidl's shelf price is usually the same or lower" : ""}"><input type="checkbox" data-have="${esc(x.key)}"${x.have ? " checked" : ""}><span class="q">${esc(q)}</span><span class="it">${esc(x.item)}${price}${notes.length ? `<small>${esc(notes.join(" · "))}</small>` : ""}</span></label></li>`;
}

// ---------- tonight: bedtime and tomorrow's alarm ----------
function tomorrowSleep() {
  const now = new Date(), tom = addDays(now, 1);
  const s0 = weekStartOf(tom);
  const p = isoDate(s0) === isoDate(start) ? plan : planWeek({ start: s0, week: db.weeks[isoDate(s0)] || { busy: false, meals: {}, have: {} }, library: library(), commitments, settings: settings() });
  const sl = p.sleep.find((x) => x.day === tom.getDay());
  if (!sl) return null;
  const meal = p.meals.find((m) => m.day === tom.getDay());
  const pk = p.pack[tom.getDay()] && !((db.weeks[isoDate(s0)] || {}).meals || {})[tom.getDay()]?.lunch ? p.pack[tom.getDay()] : null;
  const lunch = pk && meal && meal.lunch ? (allRecipes().find((r) => r.id === meal.lunch) || {}).name : null;
  return { ...sl, date: isoDate(tom), label: DAY_NAMES[tom.getDay()], pack: lunch ? { name: lunch, how: pk } : null };
}
function drawTonight() {
  const sl = tomorrowSleep();
  if (!sl) { $("#tonight").hidden = true; return; }
  $("#tonight").hidden = false;
  const bed = ((sl.bed % 1440) + 1440) % 1440;
  const set = db.alarmSet && db.alarmSet.date === sl.date ? db.alarmSet : null;
  $("#tonightText").innerHTML = sl.out
    ? `Out tonight, home about ${hm(sl.home)}. Alarm <b>${hm(sl.alarm)}</b> ${sl.label}${sl.short ? `, under ${settings().sleepHours} hours` : ""}.`
    : `Bed by <b>${hm(bed)}</b> for the <b>${hm(sl.alarm)}</b> alarm ${sl.label} (${alarmWhy(sl).split(", ").slice(1).join(", ")}).`;
  if (sl.pack) $("#tonightText").innerHTML += ` Lunch to pack in the morning: <b>${esc(sl.pack.name)}</b>, ${sl.pack.how === "cold" ? "eaten cold" : "for the microwave"}.`;
  $("#setAlarm").textContent = set && set.time === hm(sl.alarm) ? `Alarm set for ${set.time}` : `Set alarm for ${hm(sl.alarm)}`;
  $("#autoAlarm").checked = !!settings().autoAlarm;
}
$("#setAlarm").onclick = async () => {
  const sl = tomorrowSleep();
  if (!sl) return;
  try {
    const r = await fetch("/api/sleep/alarm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alarms: [{ time: hm(sl.alarm) }] }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
    db.alarmSet = { date: sl.date, time: hm(sl.alarm) }; save();
    $("#alarmStatus").textContent = "Set on the Mac (replaces the other alarms).";
  } catch (err) {
    $("#alarmStatus").textContent = "Couldn't set it: " + err.message;
  }
  drawTonight();
};
$("#autoAlarm").onchange = (e) => { db.settings.autoAlarm = e.target.checked; save(); };

function drawLive() {
  const el = $("#gymLive");
  if (!gym.connected || !gym.live || gym.live.pct == null) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<i style="--p:${gym.live.pct}%"></i>Gym now <b>${gym.live.pct}%</b> full${gym.live.count != null ? ` · ${gym.live.count} in` : ""}`;
  el.title = `${gym.live.gym || "Your gym"}, live from The Gym Group`;
}

function drawStatus() {
  drawLive();
  const w = wk();
  const n = plan.blocks.filter((b) => b.day >= 0).length;
  $("#ttNote").textContent = ttState === "off"
    ? "Your timetable isn't reachable (the fashion tool is off), so this ignores your classes. Start it and reload."
    : ttState === "loading" ? "Reading your timetable…"
      : `${plan.term && !w.busy ? "Term time: 10 to 5 blocked, plus lessons and travel. " : ""}Planned around ${n} timetable ${n === 1 ? "entry" : "entries"}. Gym, cooking${w.busy ? ", work" : ""} and what you add go in, so the task scheduler plans around them.`;
  let s = w.sentAt ? `Sent ${new Date(w.sentAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  if (plan.missedGym > 0) s = `${plan.missedGym} gym session${plan.missedGym > 1 ? "s" : ""} didn't fit this week.`;
  $("#sendStatus").textContent = s;
  const has = w.tasks && Object.keys(w.tasks).length;
  $("#shopStatus").textContent = has ? "In your to-dos" : "";
  $("#shopTask").textContent = has ? "Update shopping tasks" : "Make shopping a task";
  $("#shopTask").hidden = plan.shopped;
  $("#gotShop").textContent = plan.shopped ? "Undo: not shopped yet" : "Got the shopping";
  if (plan.shopped) $("#shopStatus").textContent = "Shopping done. Missed meals now leave spare food.";
}

function drawDetail() {
  const e = picked != null ? plan.events[picked] : null;
  const box = $("#detail");
  if (!e) { box.hidden = true; return; }
  const lib = library(), byId = Object.fromEntries(allRecipes().map((r) => [r.id, r]));
  let body = "";
  if (e.kind === "gym") {
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)}, ${crowdWord(e.crowd)} (about ${e.crowd}% full). Leave at ${hm(e.start - settings().gymTravel)}.</p><ol class="ex">${(e.session.exercises || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
  } else if (e.kind === "cook") {
    const lunches = e.box ? ` Ends with boxing ${e.box} packed lunch${e.box === 1 ? "" : "es"} for the days before the next cook.` : "";
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)}. Quantities ×${plan.scale}.${lunches}</p>` + e.recipes.map((id) => {
      const r = byId[id];
      const m = e.mult && e.mult[id] != null ? e.mult[id] : 1;
      const ings = (r.ingredients || []).filter((g) => g.unit !== "portion" && !/portion of batch recipe/i.test(g.item)).map((g) => {
        return `<li>${esc(amountText(g, plan.scale * m, plan.stretch))}${stretchFor(g, plan.stretch) ? " <i>(all you bought)</i>" : ""}</li>`;
      }).join("");
      const portions = Math.round(r.servings * m * 10) / 10;
      return `<details><summary>${esc(r.name)} <span>${r.minutes} min · ${portions} portion${portions === 1 ? "" : "s"}${e.fresh && e.fresh[id] ? " · for packed lunches" : ""}</span></summary><ul class="ings">${ings}</ul>${useByText(id, plan) ? `<p class="useby">${esc(useByText(id, plan))}</p>` : ""}<p>${esc(r.method).replace(/ (\d+)\. /g, "<br>$1. ")}</p><button type="button" class="link" data-recipe="${esc(id)}">Full recipe card</button></details>`;
    }).join("");
  } else if (e.kind === "shop") {
    const st = e.store === "Co-op" ? ["Co-op"] : ["Lidl", "Sainsbury's", undefined];
    const items = plan.shopping.filter((x) => st.includes(x.store) && !x.staple && !x.have);
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)} · ${items.length} items${e.store ? "" : lib.shop ? `<br>${esc(lib.shop.split(";")[0])}` : ""}</p>`;
  } else if (e.kind === "water") {
    const b = plan.water.buys.find((x) => x.run && x.day === e.day && x.store === e.store);
    const n = plan.water.needs;
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)}${e.onWay ? ", on the way back" : ""}. ${b ? `${b.packs} × ${esc(b.product)} (${b.litres} L${b.price != null ? `, ${gbp(b.price)}` : ""})` : ""}.</p><p class="sub">You drink about ${settings().waterPerDay} L a day, ${settings().waterPerDay + settings().waterGym} L on gym days: ${Math.round(plan.water.perWeek * 10) / 10} L this week. You carry at most ${settings().carryKg} kg, so the big shop takes what fits next to the food and the rest comes on short runs to the ${esc(settings().waterStore)}.</p>`;
  } else if (e.kind === "laundry" && e.chore === "bins") {
    body = `<p class="sub">${hm(e.start)}${e.onWay ? ", on your way out" : ""}. Yours and the kitchen's. ${settings().binsPerWeek} times a week, on laundry trips or on the way out where it can.</p>`;
  } else if (e.kind === "laundry") {
    const L = plan.laundry, s = settings();
    body = `<p class="sub">${esc(L.text)}. Wash ${s.washMin} min and dry ${s.dryMin} min, both with 10 minutes spare. ${L.onWay} of the 3 trips line up with heading out or coming back.</p><p class="sub">Leave it at most ${s.laundryWait} minutes once done, ${s.laundryWaitBusy} when the laundry room is busy (weekday evenings, weekend days).</p>`;
  } else if (e.kind === "work") {
    body = `<p class="sub">Busy week: at least 10:00 to 20:00. Change the hours at the top.</p>`;
  }
  box.innerHTML = `<div class="panel-head"><h2>${esc(e.title)}</h2><button type="button" class="link" id="closeDetail">Close</button></div>${body}`;
  box.hidden = false;
}

// ---------- routine ----------
function drawRoutine() {
  const s = settings();
  const found = detectTerms(commitments);
  const terms = s.terms && s.terms.length ? s.terms : found;
  $("#termList").innerHTML = terms.length
    ? terms.map((t, i) => `<li><input type="date" data-term="${i}" data-end="0" value="${t.start}"> to <input type="date" data-term="${i}" data-end="1" value="${t.end}"></li>`).join("")
    : `<li class="empty">${ttState === "ok" ? "No term weeks found in your timetable." : "Your timetable isn't reachable, so no terms yet."}</li>`;
  $("#termNote").textContent = s.terms && s.terms.length ? "Your own dates." : found.length ? "Found from the weeks with lessons in your timetable. Change a date to fix it." : "";
  $("#resetTerms").hidden = !(s.terms && s.terms.length);
  for (const [id, v] of Object.entries({ rUniFrom: hm(s.termHours[0]), rUniTo: hm(s.termHours[1]), rFree: hm(s.freeWake) })) $("#" + id).value = v;
  for (const [id, v] of Object.entries({ rCommute: s.commute, rPrep: s.morningPrep, rSleep: s.sleepHours, rWater: s.waterPerDay, rWaterGym: s.waterGym, rCarry: s.carryKg, rStore: s.waterStore, rBins: s.binsPerWeek })) $("#" + id).value = v;
  $("#rLaundry").checked = !!s.laundry;
  $("#waterNote").innerHTML = WATER_PRODUCTS.map((p) => `${esc(p.name)}: ${p.price != null ? gbp(p.price) : "price not found"}`).join("<br>");
}
$("#routine").addEventListener("change", (e) => {
  const t = e.target, s = db.settings;
  if (t.dataset.term != null) {
    const terms = JSON.parse(JSON.stringify(settings().terms && settings().terms.length ? settings().terms : detectTerms(commitments)));
    terms[+t.dataset.term][t.dataset.end === "1" ? "end" : "start"] = t.value;
    s.terms = terms;
  } else if (t.id === "rUniFrom" || t.id === "rUniTo") s.termHours = [toMin($("#rUniFrom").value), toMin($("#rUniTo").value)];
  else if (t.id === "rFree") s.freeWake = toMin(t.value);
  else if (t.id === "rCommute") s.commute = Math.max(0, +t.value || 0);
  else if (t.id === "rPrep") s.morningPrep = Math.max(0, +t.value || 0);
  else if (t.id === "rSleep") s.sleepHours = Math.min(12, Math.max(5, +t.value || 8));
  else if (t.id === "rWater") s.waterPerDay = Math.min(6, Math.max(0, +t.value || 0));
  else if (t.id === "rWaterGym") s.waterGym = Math.min(3, Math.max(0, +t.value || 0));
  else if (t.id === "rCarry") s.carryKg = Math.min(30, Math.max(2, +t.value || 12));
  else if (t.id === "rStore") s.waterStore = t.value;
  else if (t.id === "rLaundry") s.laundry = t.checked;
  else if (t.id === "rBins") s.binsPerWeek = Math.min(7, Math.max(0, +t.value | 0));
  save(); drawRoutine(); render();
});
$("#resetTerms").onclick = () => { db.settings.terms = null; save(); drawRoutine(); render(); };

// ---------- connections ----------
function drawGymLink() {
  const box = $("#gymLink");
  if (!box) return;
  if (gym.offline) { box.innerHTML = `<p class="sub">The dashboard server isn't answering.</p>`; return; }
  if (!gym.connected) {
    box.innerHTML = `<p class="sub">Your Gym Group login gives the live headcount, your visits, and, after a few weeks of readings, your own gym's busy hours for planning. It stays on this Mac and goes only to The Gym Group. Unofficial: it uses the app's own connection, so it can break if they change the app.</p>
      <form id="gymForm" class="gymform"><input name="email" type="email" placeholder="Gym Group email" autocomplete="off"><input name="password" type="password" placeholder="PIN or password" autocomplete="off"><button type="submit" class="key dark">Connect</button></form><span class="status" id="gymStatus"></span>`;
    return;
  }
  const v = gym.visits || [];
  const month = isoDate(new Date()).slice(0, 7);
  const thisMonth = v.filter((x) => x.start.startsWith(month));
  const last = v[v.length - 1];
  const n = (gym.curve && gym.curve.samples) || 0;
  box.innerHTML = `<p class="sub">${gym.live ? `<b>${esc(gym.live.gym || "Your gym")}</b>: ${gym.live.pct ?? "?"}% full now. ` : ""}${gym.error ? esc(gym.error) + " " : ""}</p>
    <p class="sub">${thisMonth.length} visit${thisMonth.length === 1 ? "" : "s"} this month${last ? `, last ${new Date(last.start).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${last.minutes ? ` (${last.minutes} min)` : ""}` : ""}.</p>
    <p class="sub">${n ? `${n} readings of your gym so far; hours with 3 or more use them.` : "Readings of your gym start now, every 15 minutes while the dashboard runs."}</p>
    <button type="button" class="link" id="gymForget">Disconnect</button>`;
}
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "gymForm") return;
  e.preventDefault();
  const fd = new FormData(e.target);
  $("#gymStatus").textContent = "Checking with The Gym Group…";
  const r = await fetch("/api/gymgroup/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: fd.get("email"), password: fd.get("password") }) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) { $("#gymStatus").textContent = j.error || "Couldn't reach the dashboard server."; return; }
  loadGym();
});
document.addEventListener("click", async (e) => {
  if (e.target.id === "gymForget") { await fetch("/api/gymgroup/forget", { method: "POST" }); loadGym(); }
  if (e.target.id === "healthSave") {
    await fetch("/api/health/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folder: $("#healthFolder").value }) });
    loadAte();
  }
});
function drawHealthLink() {
  const box = $("#healthLink");
  if (!box) return;
  const days = Object.keys(ate).sort();
  const last = days[days.length - 1];
  $("#healthFolder").value = healthCfg.folder || "";
  $("#healthNote").textContent = days.length
    ? `${days.length} days in, latest ${new Date(last + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.${healthCfg.folder && !healthCfg.folderFound ? " The folder isn't there." : ""}`
    : healthCfg.folder && !healthCfg.folderFound ? "That folder isn't on this Mac." : "Nothing in yet.";
}
$("#healthFile").onchange = async (e) => {
  const out = [];
  for (const f of e.target.files) {
    const r = await fetch("/api/health/import", { method: "POST", headers: { "Content-Type": "text/plain" }, body: await f.text() }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    out.push(r && r.ok ? `${f.name}: ${j.days} days (${j.kind}).` : `${f.name}: ${j.error || "failed"}`);
  }
  $("#healthStatus").textContent = out.join(" ");
  e.target.value = "";
  loadAte();
};

// ---------- recipe card: everything about one recipe this week ----------
function openCard(id) {
  const r = allRecipes().find((x) => x.id === id);
  if (!r || !plan) return;
  const i = recipeInfo(r, plan, allRecipes());
  const now = isoDate(new Date()), real = cookDoc(logCtx(), id, now), weigh = i.lines.length > 0;
  if (real) i.macros = Object.fromEntries(Object.entries(real.per).map(([k, v]) => [k, Math.round(v * (k === "kcal" ? 1 : 10)) / (k === "kcal" ? 1 : 10)]));
  const m = i.macros, lib = library(), t = (lib && lib.targets) || {};
  const pct = (k) => (t[k] && m[k] != null ? ` <em>${Math.round((m[k] / t[k]) * 100)}% of the day</em>` : "");
  $("#recipeCard").innerHTML = `<div class="rc-in" role="dialog" aria-label="${esc(i.name)}">
    <div class="panel-head"><h2>${esc(i.name)}</h2><button type="button" class="link" id="closeCard">Close</button></div>
    <p class="sub">${esc(i.made)}${i.estimate ? " Macros are estimates." : ""}${i.tweaked ? " " + esc(i.tweaked) : ""}${i.usesUp ? " " + esc(i.usesUp) : ""}</p>
    ${i.useBy ? `<p class="useby">${esc(i.useBy)}</p>` : ""}
    ${i.days.length ? `<h3>This week</h3><p class="sub">${esc(i.days.join(" · "))}</p>` : ""}
    ${Object.keys(m).length ? `<h3>Per portion ${real ? "with your amounts" : `(×${i.scale})`}</h3><div class="rc-mac">${m.kcal != null ? `<span><b>${m.kcal}</b> kcal${pct("kcal")}</span>` : ""}${m.protein != null ? `<span><b>${m.protein}</b> g protein${pct("protein")}</span>` : ""}${m.carbs != null ? `<span><b>${m.carbs}</b> g carbs</span>` : ""}${m.fat != null ? `<span><b>${m.fat}</b> g fat</span>` : ""}${m.fibre != null ? `<span><b>${m.fibre}</b> g fibre</span>` : ""}</div>` : ""}
    <h3>You need, for ${esc(i.amountsFor)}</h3>
    <ul class="ings">${i.parts.map((p) => `<li>${p.qty === 1 ? "1 portion" : p.qty + " portions"} of ${p.id ? `<button type="button" class="link" data-recipe="${esc(p.id)}">${esc(p.name)}</button>` : esc(p.name)}</li>`).join("")}${i.ings.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    ${weigh ? `<button type="button" class="key dark" data-weigh="${esc(id)}" data-date="${real ? esc(real.date) : now}">${real ? "Change your amounts" : "Cooking it? Enter your amounts"}</button>` : ""}
    <h3>Method${i.minutes ? ` · ${i.minutes} min` : ""}</h3>
    <ol class="rc-steps">${i.method.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
  </div>`;
  $("#recipeCard").hidden = false;
}
const closeCard = () => { $("#recipeCard").hidden = true; };
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-recipe]");
  if (b) { e.preventDefault(); openCard(b.dataset.recipe); return; }
  const wb = e.target.closest("[data-weigh]");
  if (wb) { ui.openCook(wb.dataset.weigh, wb.dataset.date); return; }
  if (e.target.id === "closeCard" || e.target.id === "recipeCard") closeCard();
});
addEventListener("keydown", (e) => { if (e.key === "Escape") { closeCard(); closeLog(); } });

// ---------- phone: Reminders + Calendar (fitness/phonesync.py), and the phone page's snapshot ----------
const phoneCfg = () => ({ list: "Shopping", cal: "Food & gym", reminders: true, events: true, lessons: true, auto: false, sig: {}, ...(db.phone || {}) });
const setPhone = (o) => { db.phone = { ...phoneCfg(), ...o }; save(); };
const thisWeek = () => weekStartOf(new Date());
const planFor = (s0) => isoDate(s0) === isoDate(start) && plan ? plan
  : planWeek({ start: s0, week: db.weeks[isoDate(s0)] || { busy: false, meals: {}, have: {} }, library: library(), commitments, settings: settings(), carry: carryInto(s0) });
// weeks the phone keeps: this one and the next, so it has a plan after days without the Mac,
// and the one on screen when that's a week later
const phoneWeeks = () => {
  const t = thisWeek(), out = [t, addDays(t, 7)];
  if (isoDate(start) === isoDate(addDays(t, 14))) out.push(start);
  return out;
};
function payloadFor(s0, p) {
  const c = phoneCfg();
  return phonePayload(p, s0, allRecipes(), settings(), STORE_ORDER, { listName: c.list, calendarName: c.cal, reminders: c.reminders, calendar: c.events, lessons: c.lessons });
}
async function sendPhone(s0, quiet) {
  const p = planFor(s0), body = payloadFor(s0, p);
  if (!quiet) $("#phoneStatus").textContent = "Sending to Reminders and Calendar…";
  const r = await fetch("/api/phone/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok) { $("#phoneStatus").textContent = r ? (j.error || "That didn't work.") : "The dashboard server isn't answering."; return false; }
  const sig = { ...phoneCfg().sig, [body.week]: JSON.stringify(body) };
  for (const k of Object.keys(sig)) if (k < isoDate(addDays(thisWeek(), -7))) delete sig[k];
  setPhone({ sig, sentAt: Date.now() });
  $("#phoneStatus").textContent = `Sent ${fmtDay(s0)} week: ${j.reminders ?? 0} to buy, ${j.events ?? 0} calendar entries.`;
  if (j.errors && j.errors.length) $("#phoneStatus").textContent += " " + j.errors.join(" ");
  return true;
}
let phoneTimer = null, phoneBusy = false;
function phoneSoon() {
  clearTimeout(phoneTimer);
  phoneTimer = setTimeout(phonePush, 2500);
}
async function phonePush() {
  if (!library() || phoneBusy) return;
  phoneBusy = true;
  try {
    for (const s0 of phoneWeeks()) {
      const p = planFor(s0);
      await fetch("/api/phone/snapshot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(makeSnap(p, s0)) }).catch(() => null);
      const c = phoneCfg();
      // auto-resend only when what would go out has changed, and only once a week has been sent by hand
      if (c.auto && c.sig[isoDate(s0)] && c.sig[isoDate(s0)] !== JSON.stringify(payloadFor(s0, p))) await sendPhone(s0, true);
    }
  } finally { phoneBusy = false; }
}
// ticks made on the phone come back into the week's list
async function pullTicks() {
  let changed = false;
  for (const s0 of phoneWeeks()) {
    const r = await fetch(`/api/phone/ticks?week=${isoDate(s0)}`).catch(() => null);
    if (!r || !r.ok) continue;
    const { ticks } = await r.json().catch(() => ({ ticks: {} }));
    if (!Object.keys(ticks || {}).length) continue;
    const w = db.weeks[isoDate(s0)] ||= { busy: false, meals: {}, have: {} };
    w.have ||= {};
    for (const [k, v] of Object.entries(ticks)) {
      if (k.startsWith("water:")) continue;
      if (!!w.have[k] !== !!v) { changed = true; if (v) w.have[k] = true; else delete w.have[k]; }
    }
  }
  if (changed) { save(); render(); }
}
setInterval(pullTicks, 60 * 1000);
addEventListener("focus", pullTicks);
function drawPhone() {
  const c = phoneCfg();
  $("#phoneAuto").checked = !!c.auto;
  const sent = c.sig[isoDate(start)];
  if (!$("#phoneStatus").textContent && sent) $("#phoneStatus").textContent = `Sent ${new Date(c.sentAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`;
}
function drawPhoneSetup() {
  const c = phoneCfg();
  $("#pList").value = c.list; $("#pCal").value = c.cal;
  $("#pRem").checked = c.reminders; $("#pEv").checked = c.events; $("#pLessons").checked = c.lessons;
}
$("#phoneSend").onclick = async () => { if (plan) await sendPhone(start); };
$("#phoneAuto").onchange = (e) => { setPhone({ auto: e.target.checked }); };
$("#phoneSetup").addEventListener("change", () => {
  setPhone({ list: $("#pList").value.trim() || "Shopping", cal: $("#pCal").value.trim() || "Food & gym", reminders: $("#pRem").checked, events: $("#pEv").checked, lessons: $("#pLessons").checked });
});

// ---------- library ----------
function drawPresets() {
  const lib = library();
  if (!lib) { $("#presetList").innerHTML = ""; return; }
  const ps = planWeek({ start, week: wk(), library: lib, commitments, settings: settings() }).presets;
  $("#presetList").innerHTML = ps.map((p) => `<li><b>${esc(p.name)}</b><span>${p.avg.kcal} kcal · ${p.avg.protein} g protein a day · ×${p.scale}${p.gym === "busy" ? " · busy gym" : ""}</span><p>${esc(p.blurb || "")}</p></li>`).join("");
}

function drawLibrary() {
  drawRoutine();
  drawPresets();
  drawGymLink();
  drawHealthLink();
  drawPhoneSetup();
  const lib = library();
  $("#recipeCount").textContent = lib ? `${lib.recipes.length}` : "";
  $("#libEmpty").hidden = !!lib;
  if (!lib) { $("#recipes").innerHTML = ""; $("#gymPlans").innerHTML = ""; }
  else {
    $("#recipes").innerHTML = allRecipes().map((r) => `<li><details><summary><b>${esc(r.name)}</b><span>${esc(r.meal)}${r.estimate ? " · added for the term weeks, macros estimated" : ""} · ${r.minutes} min · ${r.servings} portion${r.servings > 1 ? "s" : ""}${r.macros ? ` · ${Math.round(r.macros.kcal)} kcal, ${Math.round(r.macros.protein)} g protein` : ""}</span></summary><small>${esc((r.ingredients || []).map((i) => i.item.replace(/ \(portion of batch recipe\)/i, " (portion)")).join(", "))}</small><p>${esc(r.method)}</p></details></li>`).join("");
    const sess = (l) => (l || []).map((s) => `<li><details><summary>${esc(s.short || s.name)} <span>${s.minutes} min</span></summary><ol>${(s.exercises || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol></details></li>`).join("") || "<li class=empty>None</li>";
    $("#gymPlans").innerHTML = `<div><h3>Normal week</h3><ol>${sess(lib.gym?.normal)}</ol></div><div><h3>Busy week</h3><ol>${sess(lib.gym?.busy)}</ol></div>`;
    $("#libSource").textContent = `Imported ${new Date(lib.importedAt || Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${lib.products ? `, with ${lib.products.length} products and prices` : ", without the extras file (no stores or prices yet)"}.`;
  }
  const b = settings().busyness;
  const learned = gym.curve && gym.curve.samples;
  $("#crowdNote").textContent = learned
    ? `Sessions go where these bars are lowest. Orange bars are your gym's own readings (${gym.curve.samples} so far); grey is a typical gym, where there aren't enough yet.`
    : "Sessions go where these bars are lowest. This is a typical gym's pattern until readings from your gym come in.";
  const own = (dow, h) => (b.byDow && typeof b.byDow[dow]?.[h] === "number" ? b.byDow[dow][h] : null);
  const bar = (c, i, extra, dows) => {
    const o = dows.map((d) => own(d, i)).filter((v) => v != null);
    const v = o.length ? Math.round(o.reduce((a, x) => a + x, 0) / o.length) : c[i] + extra;
    return `<i class="${o.length ? "own" : ""}" style="height:${Math.max(2, v)}%" title="${i}:00 · ${v}%${o.length ? " (your gym)" : ""}"></i>`;
  };
  const rowc = (name, c, x, dows) => `<div class="crow"><span>${name}</span>${Array.from({ length: 17 }, (_, k) => bar(c, k + 6, k + 6 >= 17 && k + 6 < 20 ? x : 0, dows)).join("")}</div>`;
  $("#crowd").innerHTML = rowc("Mon–Tue", b.weekday, b.monTueExtra, [1, 2]) + rowc("Wed–Fri", b.weekday, 0, [3, 4, 5]) + rowc("Sat", b.sat, 0, [6]) + rowc("Sun", b.sun, 0, [0])
    + `<div class="crow axis"><span></span>${Array.from({ length: 17 }, (_, i) => `<em>${(i + 6) % 3 ? "" : i + 6}</em>`).join("")}</div>`;
}

// ---------- actions ----------
function setWeek(s) { start = s; picked = null; render(); }
$("#prevWeek").onclick = () => setWeek(addDays(start, -7));
$("#nextWeek").onclick = () => setWeek(addDays(start, 7));
$("#thisWeek").onclick = () => setWeek(weekStartOf(new Date()));
$("#busyToggle").onclick = () => {
  const w = wk();
  w.busy = !w.busy;
  w.meals = {}; // the busy plan has its own meals; swaps belonged to the other plan
  picked = null; save(); render();
};
$("#workStart").onchange = (e) => { wk().workStart = Math.min(WORK.start, toMin(e.target.value || "10:00")); save(); render(); };
$("#workEnd").onchange = (e) => { wk().workEnd = Math.max(WORK.end, toMin(e.target.value || "20:00")); save(); render(); };

$("#meals").addEventListener("change", (e) => {
  if (e.target.id === "startPick") {
    const w = wk(), d = +e.target.value;
    if (d) { w.startDay = d; delete w.startAt; } else { delete w.startDay; delete w.startAt; }
    save(); render(); return;
  }
  const s = e.target.closest("select[data-day]");
  if (!s) return;
  const w = wk();
  w.meals ||= {};
  w.meals[s.dataset.day] = { ...(w.meals[s.dataset.day] || {}), [s.dataset.slot]: s.value || null };
  const key = `${s.dataset.day}:${s.dataset.slot}`;
  if (w.skip) delete w.skip[key];
  save(); render();
  const x = mealInfo(logCtx(), logCtx().days[+s.dataset.day], s.dataset.slot);
  if (x.logged && x.state !== "planned") putMeal(key, { state: "planned" });
});
$("#meals").addEventListener("click", (e) => {
  const h = e.target.closest("[data-had],[data-day-log]");
  if (h) {
    const [d, slot] = (h.dataset.had || `${h.dataset.dayLog}:snack`).split(":");
    ui.openMeal(isoDate(addDays(start, +d)), slot); return;
  }
  const b = e.target.closest("[data-skip],[data-unskip],[data-push]");
  if (b) {
    const w = wk();
    w.skip ||= {};
    if (b.dataset.skip) w.skip[b.dataset.skip] = "skip";
    if (b.dataset.push) w.skip[b.dataset.push] = "push";
    if (b.dataset.unskip) delete w.skip[b.dataset.unskip];
    save(); render();
    // the phone and the day's total follow at once
    if (b.dataset.skip) putMeal(b.dataset.skip, { state: "missed" });
    if (b.dataset.unskip) putMeal(b.dataset.unskip, { state: "planned" });
    return;
  }
  if (e.target.id === "resetMeals") { wk().meals = {}; save(); render(); }
  if (e.target.id === "startToday") {
    const now = new Date(), w = wk(), at = Math.ceil((now.getHours() * 60 + now.getMinutes() + 15) / 15) * 15;
    // too late to shop tonight: the shop and the cook go to tomorrow
    if (at > 1200) { if (now.getDay() === 6) { delete w.startDay; delete w.startAt; } else { w.startDay = now.getDay() + 1; delete w.startAt; } }
    else { w.startDay = now.getDay(); w.startAt = at; }
    save(); render();
  }
  if (e.target.id === "startReset") { const w = wk(); delete w.startDay; delete w.startAt; save(); render(); }
});
$("#gotShop").onclick = () => {
  const w = wk();
  if (w.bought) { delete w.bought; delete w.skipBeforeShop; }
  else { w.bought = snapshotBought(plan.shopping.filter((x) => !x.have)); w.skipBeforeShop = { ...(w.skip || {}) }; }
  save(); render();
};
$("#shopList").addEventListener("click", (e) => {
  const b = e.target.closest("[data-swap]");
  if (!b) return;
  const sw = plan.swaps[+b.dataset.swap], w = wk();
  w.meals ||= {};
  for (const d of sw.days) w.meals[d] = { ...(w.meals[d] || {}), [sw.slot]: sw.to };
  save(); render();
});
$("#shopList").addEventListener("change", (e) => {
  const k = e.target.dataset.have;
  if (!k) return;
  const w = wk();
  w.have ||= {};
  if (e.target.checked) w.have[k] = true; else delete w.have[k];
  fetch("/api/phone/have", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ week: isoDate(start), key: k, have: e.target.checked }) }).catch(() => null);
  save(); render();
});
$("#timetable").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ev]");
  if (b) {
    const ev = plan.events[+b.dataset.ev];
    if (ev.custom) { openForm(ev.tail ? ev.day - 1 : ev.day, null, ev.custom); return; }
    if (ev.kind === "meal") { openCard(ev.recipes[0]); return; }
    const i = +b.dataset.ev;
    picked = picked === i ? null : i;
    drawTimetable(); drawDetail();
    return;
  }
  const col = e.target.closest(".tt-col"), body = e.target.closest(".tt-body");
  if (!col || !body || +col.dataset.day < 0) return;
  const r = body.getBoundingClientRect();
  const min = H0 * 60 + ((e.clientY - r.top) / r.height) * (H1 - H0) * 60;
  openForm(+col.dataset.day, Math.floor(min / 30) * 30);
});

// ---------- busy time and nights out ----------
const timeOpts = (from, to, sel) => {
  let o = "";
  for (let m = from; m <= to; m += 15) o += `<option value="${m}"${m === sel ? " selected" : ""}>${hm(m % 1440)}${m >= 1440 ? " (next day)" : ""}</option>`;
  return o;
};
function openForm(day, at, id) {
  const w = wk();
  const c = id ? (w.custom || []).find((x) => x.id === id) : { kind: "busy", day, start: at, end: at + 120, title: "" };
  if (!c) return;
  const f = $("#evForm");
  f.innerHTML = `<div class="panel-head"><h2>${id ? "Edit" : "Add to"} ${DAY_NAMES[c.day]} ${addDays(start, c.day).getDate()}</h2><button type="button" class="link" data-x="close">Close</button></div>
    <div class="seg"><button type="button" data-k="busy" aria-pressed="${c.kind !== "out"}">Busy</button><button type="button" data-k="out" aria-pressed="${c.kind === "out"}">Going out</button></div>
    <label>What <input name="title" value="${esc(c.title || "")}" placeholder="${c.kind === "out" ? "Going out" : "Busy"}"></label>
    <div class="two"><label>From <select name="start">${timeOpts(360, 1425, c.start)}</select></label>
    <label>Until <select name="end">${timeOpts(375, c.kind === "out" ? 1440 + 360 : 1440, c.end)}</select></label></div>
    <p class="sub">${c.kind === "out" ? "Home time sets the next alarm: a lie-in if the next morning is free." : "Gym, cooking and shopping move around it."}</p>
    <div class="actions"><button type="button" class="key dark" data-x="save">Save</button>${id ? `<button type="button" class="link" data-x="del">Remove</button>` : ""}</div>`;
  f.hidden = false;
  f.dataset.id = id || "";
  f.dataset.day = c.day;
  f.dataset.kind = c.kind;
}
$("#evForm").addEventListener("click", (e) => {
  const f = $("#evForm"), w = wk();
  const k = e.target.dataset.k, x = e.target.dataset.x;
  if (k) {
    f.dataset.kind = k;
    f.querySelectorAll("[data-k]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.k === k)));
    const endSel = f.querySelector("[name=end]"), cur = +endSel.value;
    endSel.innerHTML = timeOpts(375, k === "out" ? 1440 + 360 : 1440, Math.min(cur, k === "out" ? 1800 : 1440));
    f.querySelector(".sub").textContent = k === "out" ? "Home time sets the next alarm: a lie-in if the next morning is free." : "Gym, cooking and shopping move around it.";
    return;
  }
  if (x === "close") { f.hidden = true; return; }
  w.custom ||= [];
  if (x === "del") { w.custom = w.custom.filter((c) => c.id !== f.dataset.id); f.hidden = true; save(); render(); return; }
  if (x === "save") {
    const s0 = +f.querySelector("[name=start]").value, e0 = +f.querySelector("[name=end]").value;
    if (e0 <= s0) { f.querySelector(".sub").textContent = "Until has to be after From."; return; }
    const item = { id: f.dataset.id || "c" + Date.now().toString(36), kind: f.dataset.kind, day: +f.dataset.day, start: s0, end: e0, title: f.querySelector("[name=title]").value.trim() };
    w.custom = w.custom.filter((c) => c.id !== item.id).concat(item);
    f.hidden = true; save(); render();
  }
});
$("#detail").addEventListener("click", (e) => { if (e.target.id === "closeDetail") { picked = null; drawTimetable(); drawDetail(); } });

// Shopping becomes one task per trip: the Saturday big shop, and the Wednesday Co-op top-up.
$("#shopTask").onclick = async () => {
  const w = wk();
  const trips = plan.events.filter((e) => e.kind === "shop" || e.kind === "water");
  $("#shopStatus").textContent = "Saving…";
  try {
    w.tasks ||= {};
    for (const t of trips) {
      if (t.kind === "water") {
        const b = plan.water.buys.find((x) => x.run && x.day === t.day && x.store === t.store);
        const key = `water${t.day}`;
        const body = {
          title: `Water from ${t.store} (${DAY_NAMES[(t.day + 7) % 7]})`,
          description: `${b ? `${b.packs} × ${b.product}` : "Water"}\n${t.onWay ? "On the way back, planned at " : "Planned at "}${hm(t.start)}.\n\nFrom the dashboard's food planner.`,
          deadline: isoDate(addDays(start, t.day)), est_minutes: t.end - t.start,
          is_domestic: true, importance: 3, importance_source: "user", est_minutes_source: "user",
        };
        let saved = null;
        if (w.tasks[key]) saved = await api("PUT", `/tasks/${w.tasks[key]}`, body).catch(() => null);
        if (!saved) saved = await api("POST", "/tasks", body);
        w.tasks[key] = saved.id;
        continue;
      }
      const coop = t.store === "Co-op";
      const items = plan.shopping.filter((x) => !x.have && !x.staple && (coop ? x.store === "Co-op" : x.store !== "Co-op"));
      const byStore = STORE_ORDER.filter((s) => items.some((x) => x.store === s));
      let text = byStore.length
        ? byStore.map((s) => `${s}\n${listText(items.filter((x) => x.store === s))}`).join("\n\n")
        : listText(items);
      const wb = plan.water.buys.find((x) => !x.run && x.day === t.day);
      if (wb) text += `\n\nWater: ${wb.packs} × ${wb.product}`;
      const key = coop ? "topup" : "shop";
      const body = {
        title: coop ? `Co-op top-up (week of ${fmtDay(start)})` : `Food shop for the week of ${fmtDay(start)}`,
        description: (items.length ? text : "Nothing left to buy.") + "\n\nFrom the dashboard's food planner.",
        deadline: isoDate(addDays(start, t.day)),
        est_minutes: t.end - t.start,
        is_domestic: true, importance: 4, importance_source: "user", est_minutes_source: "user",
      };
      let saved = null;
      if (w.tasks[key]) saved = await api("PUT", `/tasks/${w.tasks[key]}`, body).catch(() => null);
      if (!saved) saved = await api("POST", "/tasks", body);
      w.tasks[key] = saved.id;
    }
    save();
    drawStatus();
    $("#shopStatus").textContent = trips.length > 1 ? `All ${trips.length} trips are in your to-dos` : "In your to-dos";
  } catch {
    save();
    $("#shopStatus").textContent = "Couldn't reach your task list (is the fashion tool running?)";
  }
};

const KIND = { work: "work", gym: "gym", cook: "cooking", busy: "busy", out: "social", water: "chore", laundry: "chore" };
$("#sendPlan").onclick = async () => {
  const w = wk(), tr = settings().gymTravel;
  $("#sendStatus").textContent = "Sending…";
  try {
    for (const id of w.sent || []) await api("DELETE", `/commitments/${id}`).catch(() => {});
    w.sent = [];
    const evs = plan.events.filter((e) => KIND[e.kind] && !e.tail);
    for (const [i, e] of evs.entries()) {
      const gym = e.kind === "gym";
      const c = await api("POST", "/commitments", {
        title: gym ? `Gym: ${e.title}` : e.title,
        start: isoAt(start, e.day, gym ? e.start - tr : e.start),
        end: e.custom && (wk().custom || []).find((c) => c.id === e.custom)?.end > 1440
          ? isoAt(start, e.day + 1, (wk().custom || []).find((c) => c.id === e.custom).end - 1440)
          : isoAt(start, e.day, gym ? e.end + tr : e.end),
        kind: KIND[e.kind], source: SOURCE, external_uid: `food:${isoDate(start)}:${e.kind}:${e.day}:${i}`,
        support_level: "none", travel_minutes: gym ? tr : null,
      });
      w.sent.push(c.id);
    }
    w.sentAt = Date.now(); save();
    drawStatus();
    $("#sendStatus").textContent = `Sent ${evs.length} entries`;
  } catch {
    save();
    $("#sendStatus").textContent = "Couldn't reach your timetable (is the fashion tool running?)";
  }
};

$("#importFile").onchange = async (e) => {
  const msgs = [];
  // the main export first, so the extras have a library to join
  const files = [...e.target.files].sort((a, b) => /extra/i.test(a.name) - /extra/i.test(b.name));
  for (const f of files) {
    try { msgs.push(applyImport(JSON.parse(await f.text()))); } catch (err) { msgs.push(`${f.name}: ${err.message}`); }
  }
  $("#importStatus").textContent = msgs.join(" ");
  e.target.value = "";
  drawLibrary(); render();
};
$("#importBtn").onclick = () => {
  try {
    $("#importStatus").textContent = applyImport(JSON.parse($("#importText").value));
    $("#importText").value = "";
    drawLibrary(); render();
  } catch (err) {
    $("#importStatus").textContent = "That isn't an export: " + err.message;
  }
};

// tabs
function showTab() {
  const t = (location.hash || "#week").slice(1) === "library" ? "library" : "week";
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("active", s.id === "tab-" + t));
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + t));
  if (t === "library") drawLibrary();
}
addEventListener("hashchange", showTab);
addEventListener("storage", (e) => { if (e.key === KEY) { db = load(); render(); } });

$("#homeLink").onclick = (e) => {
  if (window.parent === window) return;
  e.preventDefault();
  window.parent.postMessage({ type: "dash:home" }, "*");
};

showTab();
render();
autoImport().then(() => { showTab(); render(); loadTimetable(); loadGym(); loadAte(); pullTicks(); addQuick(); log.load(); });
