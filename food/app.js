// Food and gym planner page. The planning itself is in planner.js; this file keeps the
// state (localStorage "dash.food"), draws the week and talks to the shared timetable and
// task list through the dashboard's /api/fashion/* proxy.
import {
  planWeek, weekStartOf, isoDate, addDays, hm, toMin, isoAt, importExport, importExtras, isExtras,
  DAY_NAMES, MEAL_SLOTS, DEFAULT_SETTINGS, WORK, STORE_ORDER, listText, qtyText,
} from "./planner.js";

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
const settings = () => ({ ...DEFAULT_SETTINGS, ...db.settings });

// From Saturday on (shopping day) the page shows the coming week.
let start = weekStartOf(new Date());
if (new Date().getDay() === 6) start = addDays(start, 7);
const wk = () => (db.weeks[isoDate(start)] ||= { busy: false, meals: {}, have: {} });

let commitments = [], ttState = "loading", plan = null, picked = null;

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
function applyImport(data) {
  if (isExtras(data)) {
    if (!db.library) throw new Error("load food-export.json first, then the extras");
    Object.assign(db.library, importExtras(data));
    save();
    return `Added ${db.library.products.length} products and ${db.library.stores.length} stores.`;
  }
  const { library: lib, settings: s } = importExport(data);
  if (!lib.recipes.length) throw new Error("no recipes in it");
  if (db.library?.products) { lib.products = db.library.products; lib.stores = db.library.stores; }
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
  document.body.classList.toggle("empty", !lib);
  if (!lib) {
    $("#timetable").innerHTML = `<div class="empty-note"><b>No food plan yet.</b> Open <a href="#library">Library</a> and import <i>food-export.json</i> from the Food project.</div>`;
    $("#meals").innerHTML = ""; $("#shopList").innerHTML = ""; $("#detail").hidden = true;
    return;
  }
  plan = planWeek({ start, week: w, library: lib, commitments, settings: settings() });
  drawTimetable();
  drawMeals();
  drawShopping();
  drawStatus();
  drawDetail();
}

function drawTimetable() {
  const cols = [-1, 0, 1, 2, 3, 4, 5, 6];
  const today = isoDate(new Date());
  const rows = H1 - H0;
  let html = `<div class="tt-hours"><div class="tt-head"></div><div class="tt-body">${Array.from({ length: rows }, (_, i) => `<span style="top:${(i / rows) * 100}%">${String(H0 + i).padStart(2, "0")}</span>`).join("")}</div></div>`;
  for (const d of cols) {
    const date = addDays(start, d);
    const head = d < 0 ? `Sat ${date.getDate()}<small>shop</small>` : `${DAY_NAMES[d]} ${date.getDate()}`;
    const items = plan.blocks.filter((b) => b.day === d).concat(plan.events.filter((e) => e.day === d));
    const body = items.map((e) => {
      const top = ((Math.max(e.start, H0 * 60) - H0 * 60) / (rows * 60)) * 100;
      const h = ((Math.min(e.end, H1 * 60) - Math.max(e.start, H0 * 60)) / (rows * 60)) * 100;
      if (h <= 0) return "";
      const i = plan.events.indexOf(e);
      const meta = e.kind === "gym" ? `${hm(e.start)} · ${crowdWord(e.crowd)}` : e.end - e.start < 60 ? hm(e.start) : `${hm(e.start)}–${hm(e.end)}`;
      const short = e.end - e.start < 60 ? " short" : "";
      return `<button type="button" class="ev ${e.kind}${short}${picked === i ? " picked" : ""}" ${i >= 0 ? `data-ev="${i}"` : "disabled"} style="top:${top}%;height:${h}%" title="${esc(e.title)} ${hm(e.start)}–${hm(e.end)}"><b>${esc(e.title)}</b><span>${meta}</span></button>`;
    }).join("");
    html += `<div class="tt-col${d < 0 ? " before" : ""}${isoDate(date) === today ? " today" : ""}"><div class="tt-head">${head}</div><div class="tt-body">${gridLines(rows)}${body}</div></div>`;
  }
  $("#timetable").innerHTML = html;
}
const gridLines = (rows) => Array.from({ length: rows }, (_, i) => `<i style="top:${(i / rows) * 100}%"></i>`).join("");
const crowdWord = (c) => (c <= 30 ? "quiet" : c <= 50 ? "fairly quiet" : c <= 70 ? "busy" : "packed");

function recipeSelect(day, slot, sel, overridden) {
  const lib = library(), groups = { breakfast: [], lunch: [], dinner: [], snack: [] };
  for (const r of lib.recipes) (groups[r.meal] || groups.dinner).push(r);
  const order = slot === "breakfast" ? ["breakfast", "snack", "lunch", "dinner"] : ["lunch", "dinner", "breakfast", "snack"];
  const opts = order.map((g) => `<optgroup label="${g[0].toUpperCase() + g.slice(1)}">${groups[g].map((r) => `<option value="${esc(r.id)}"${r.id === sel ? " selected" : ""}>${esc(r.name)}</option>`).join("")}</optgroup>`).join("");
  return `<select data-day="${day}" data-slot="${slot}" class="${overridden ? "swapped" : ""}"><option value="">—</option>${opts}</select>`;
}

function drawMeals() {
  const w = wk(), lib = library();
  const byId = Object.fromEntries(lib.recipes.map((r) => [r.id, r]));
  const cookDays = new Map(plan.cooks.map((c) => [c.day, c]));
  let html = `<div class="meals-head"><h2>${w.busy ? "Busy" : "Normal"} week meals</h2><span class="sub">Portions ×${plan.scale} to hit your targets. Swap any meal; the shopping list and cooks follow.</span>${Object.keys(w.meals || {}).length ? `<button type="button" class="link" id="resetMeals">Back to the plan</button>` : ""}</div><div class="days">`;
  for (const m of plan.meals) {
    const o = (w.meals || {})[m.day] || {};
    const cook = cookDays.get(m.day);
    html += `<div class="day${cook ? " cookday" : ""}"><h3>${DAY_NAMES[m.day]}${cook ? `<em title="${esc(cook.recipes.map((id) => byId[id]?.name).join(", "))}">cook</em>` : ""}</h3>`;
    for (const s of MEAL_SLOTS) html += `<label class="slot"><span>${s}</span>${recipeSelect(m.day, s, m[s], s in o)}</label>`;
    html += `<div class="snacks">${(m.snacks || []).map((id) => esc(byId[id]?.name || "")).join(" · ")}</div></div>`;
  }
  $("#meals").innerHTML = html + "</div>";
}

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
    if (st) html += `<li class="store"><b>${esc(st)}</b><span>${st === "Co-op" ? "Wed top-up" : "Sat"}${total ? ` · ≈${gbp(total)}` : ""}</span></li>`;
    html += items.map(row).join("");
  }
  const staples = list.filter((x) => x.staple);
  if (staples.length) html += `<li class="store"><b>Check the cupboard</b></li>` + staples.map(row).join("");
  $("#shopList").innerHTML = html || `<li class="empty">Nothing to buy.</li>`;
}
function row(x) {
  const packs = x.packs ? `<small>${x.packs} × ${x.packSize >= 1000 ? x.packSize / 1000 + (x.unit === "ml" ? " l" : " kg") : x.packSize + (x.unit || "")}</small>` : "";
  return `<li class="${x.have ? "have" : ""}"><label title="For ${esc(x.for.join(", "))}"><input type="checkbox" data-have="${esc(x.key)}"${x.have ? " checked" : ""}><span class="q">${esc(qtyText(x))}</span><span class="it">${esc(x.item)}${packs}</span></label></li>`;
}

function drawStatus() {
  const w = wk();
  const n = plan.blocks.filter((b) => b.day >= 0).length;
  $("#ttNote").textContent = ttState === "off"
    ? "Your timetable isn't reachable (the fashion tool is off), so this ignores your classes. Start it and reload."
    : ttState === "loading" ? "Reading your timetable…"
      : `Planned around ${n} timetable ${n === 1 ? "entry" : "entries"}. Gym, cooking${w.busy ? " and work" : ""} go in, so the task scheduler plans around them.`;
  let s = w.sentAt ? `Sent ${new Date(w.sentAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  if (plan.missedGym > 0) s = `${plan.missedGym} gym session${plan.missedGym > 1 ? "s" : ""} didn't fit this week.`;
  $("#sendStatus").textContent = s;
  const has = w.tasks && Object.keys(w.tasks).length;
  $("#shopStatus").textContent = has ? "In your to-dos" : "";
  $("#shopTask").textContent = has ? "Update shopping tasks" : "Make shopping a task";
}

function drawDetail() {
  const e = picked != null ? plan.events[picked] : null;
  const box = $("#detail");
  if (!e) { box.hidden = true; return; }
  const lib = library(), byId = Object.fromEntries(lib.recipes.map((r) => [r.id, r]));
  let body = "";
  if (e.kind === "gym") {
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)}, ${crowdWord(e.crowd)} (about ${e.crowd}% full). Leave at ${hm(e.start - settings().gymTravel)}.</p><ol class="ex">${(e.session.exercises || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
  } else if (e.kind === "cook") {
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)}. Quantities ×${plan.scale}.</p>` + e.recipes.map((id) => {
      const r = byId[id];
      return `<details><summary>${esc(r.name)} <span>${r.minutes} min · ${r.servings} portions</span></summary><p>${esc(r.method).replace(/ (\d+)\. /g, "<br>$1. ")}</p></details>`;
    }).join("");
  } else if (e.kind === "shop") {
    const st = e.store === "Co-op" ? ["Co-op"] : ["Lidl", "Sainsbury's", undefined];
    const items = plan.shopping.filter((x) => st.includes(x.store) && !x.staple && !x.have);
    body = `<p class="sub">${hm(e.start)}–${hm(e.end)} · ${items.length} items${e.store ? "" : lib.shop ? `<br>${esc(lib.shop.split(";")[0])}` : ""}</p>`;
  } else if (e.kind === "work") {
    body = `<p class="sub">Busy week: at least 10:00 to 20:00. Change the hours at the top.</p>`;
  }
  box.innerHTML = `<div class="panel-head"><h2>${esc(e.title)}</h2><button type="button" class="link" id="closeDetail">Close</button></div>${body}`;
  box.hidden = false;
}

// ---------- library ----------
function drawLibrary() {
  const lib = library();
  $("#recipeCount").textContent = lib ? `${lib.recipes.length}` : "";
  $("#libEmpty").hidden = !!lib;
  if (!lib) { $("#recipes").innerHTML = ""; $("#gymPlans").innerHTML = ""; }
  else {
    $("#recipes").innerHTML = lib.recipes.map((r) => `<li><details><summary><b>${esc(r.name)}</b><span>${esc(r.meal)} · ${r.minutes} min · ${r.servings} portion${r.servings > 1 ? "s" : ""}${r.macros ? ` · ${Math.round(r.macros.kcal)} kcal, ${Math.round(r.macros.protein)} g protein` : ""}</span></summary><small>${esc((r.ingredients || []).map((i) => i.item.replace(/ \(portion of batch recipe\)/i, " (portion)")).join(", "))}</small><p>${esc(r.method)}</p></details></li>`).join("");
    const sess = (l) => (l || []).map((s) => `<li><details><summary>${esc(s.short || s.name)} <span>${s.minutes} min</span></summary><ol>${(s.exercises || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ol></details></li>`).join("") || "<li class=empty>None</li>";
    $("#gymPlans").innerHTML = `<div><h3>Normal week</h3><ol>${sess(lib.gym?.normal)}</ol></div><div><h3>Busy week</h3><ol>${sess(lib.gym?.busy)}</ol></div>`;
    $("#libSource").textContent = `Imported ${new Date(lib.importedAt || Date.now()).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${lib.products ? `, with ${lib.products.length} products and prices` : ", without the extras file (no stores or prices yet)"}.`;
  }
  const b = settings().busyness;
  const bar = (c, i, extra = 0) => `<i style="height:${Math.max(2, c[i] + extra)}%" title="${i}:00 · ${c[i] + extra}%"></i>`;
  const rowc = (name, c, x = 0) => `<div class="crow"><span>${name}</span>${Array.from({ length: 17 }, (_, k) => bar(c, k + 6, k + 6 >= 17 && k + 6 < 20 ? x : 0)).join("")}</div>`;
  $("#crowd").innerHTML = rowc("Mon–Tue", b.weekday, b.monTueExtra) + rowc("Wed–Fri", b.weekday) + rowc("Sat", b.sat) + rowc("Sun", b.sun)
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
  const s = e.target.closest("select[data-day]");
  if (!s) return;
  const w = wk();
  w.meals ||= {};
  w.meals[s.dataset.day] = { ...(w.meals[s.dataset.day] || {}), [s.dataset.slot]: s.value || null };
  save(); render();
});
$("#meals").addEventListener("click", (e) => {
  if (e.target.id === "resetMeals") { wk().meals = {}; save(); render(); }
});
$("#shopList").addEventListener("change", (e) => {
  const k = e.target.dataset.have;
  if (!k) return;
  const w = wk();
  w.have ||= {};
  if (e.target.checked) w.have[k] = true; else delete w.have[k];
  save(); render();
});
$("#timetable").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ev]");
  if (!b) return;
  const i = +b.dataset.ev;
  picked = picked === i ? null : i;
  drawTimetable(); drawDetail();
});
$("#detail").addEventListener("click", (e) => { if (e.target.id === "closeDetail") { picked = null; drawTimetable(); drawDetail(); } });

// Shopping becomes one task per trip: the Saturday big shop, and the Wednesday Co-op top-up.
$("#shopTask").onclick = async () => {
  const w = wk();
  const trips = plan.events.filter((e) => e.kind === "shop");
  $("#shopStatus").textContent = "Saving…";
  try {
    w.tasks ||= {};
    for (const t of trips) {
      const coop = t.store === "Co-op";
      const items = plan.shopping.filter((x) => !x.have && !x.staple && (coop ? x.store === "Co-op" : x.store !== "Co-op"));
      const byStore = STORE_ORDER.filter((s) => items.some((x) => x.store === s));
      const text = byStore.length
        ? byStore.map((s) => `${s}\n${listText(items.filter((x) => x.store === s))}`).join("\n\n")
        : listText(items);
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
    $("#shopStatus").textContent = trips.length > 1 ? "Both trips are in your to-dos" : "In your to-dos";
  } catch {
    save();
    $("#shopStatus").textContent = "Couldn't reach your task list (is the fashion tool running?)";
  }
};

const KIND = { work: "work", gym: "gym", cook: "cooking" };
$("#sendPlan").onclick = async () => {
  const w = wk(), tr = settings().gymTravel;
  $("#sendStatus").textContent = "Sending…";
  try {
    for (const id of w.sent || []) await api("DELETE", `/commitments/${id}`).catch(() => {});
    w.sent = [];
    const evs = plan.events.filter((e) => KIND[e.kind]);
    for (const [i, e] of evs.entries()) {
      const gym = e.kind === "gym";
      const c = await api("POST", "/commitments", {
        title: gym ? `Gym: ${e.title}` : e.title,
        start: isoAt(start, e.day, gym ? e.start - tr : e.start),
        end: isoAt(start, e.day, gym ? e.end + tr : e.end),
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
autoImport().then(() => { showTab(); render(); loadTimetable(); });
