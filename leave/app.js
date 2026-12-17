// Leaving page: pick where you're going (one or several), tick off one merged list, and see
// what to wear from /api/weather. Lists and ticks live in localStorage "dash.leave".
import { COLOURS, DEFAULTS, hex, merge, title, minutesOut, wear, normalise, expireTicks, newId, QUICK_MINUTES } from "./lists.js";

const STORE = "dash.leave";
const $ = (s) => document.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k);
  return el;
};

let state = load();
let weather = null, weatherFailed = false, editing = false;

function load() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE)); } catch {}
  return expireTicks(normalise(saved || DEFAULTS));
}
function save() { localStorage.setItem(STORE, JSON.stringify(state)); }

const act = (id) => state.activities.find((a) => a.id === id);

// ---------- what I'm doing ----------
function toggle(id) {
  const on = state.selected.includes(id);
  state.selected = on ? state.selected.filter((x) => x !== id) : [...state.selected, id];
  save(); render();
}

function renderGoing() {
  const sel = state.selected;
  const doing = $("#doing");
  if (!sel.length) doing.replaceChildren(h("span", { className: "none", textContent: "Pick where you're going" }));
  else {
    const t = title(state.activities, sel);
    const parts = t.split(/( \+ |, )/);
    doing.replaceChildren(...parts.map((p) => (p === " + " || p === ", ") ? h("span", { className: "plus", textContent: p }) : p));
  }
  document.title = sel.length ? "Leaving · " + title(state.activities, sel) : "Leaving";

  $("#acts").replaceChildren(...state.activities.map((a, i) => {
    const b = h("button", { type: "button", className: "act", title: `${a.name} (${i + 1})` },
      h("span", { className: "name", textContent: a.name }),
      h("span", { className: "meta" }, h("span", { textContent: a.items.length + (a.items.length === 1 ? " thing" : " things") }), i < 9 ? h("span", { textContent: i + 1 }) : null));
    b.style.setProperty("--c", hex(a.colour));
    b.setAttribute("aria-pressed", String(sel.includes(a.id)));
    b.addEventListener("click", () => toggle(a.id));
    return b;
  }));

  const colours = sel.map((id) => hex(act(id).colour));
  $("#band").replaceChildren(...colours.map((c) => { const i = h("i"); i.style.background = c; return i; }));
  document.documentElement.style.setProperty("--lead", colours.length === 1 ? colours[0] : colours.length ? "var(--char)" : "");
}

// ---------- take ----------
function renderTake() {
  const list = merge(state.activities, state.selected, state.always);
  $("#sheet").classList.toggle("empty", !state.selected.length);
  const ul = $("#items");
  if (!state.selected.length) {
    ul.replaceChildren(h("li", { className: "empty", textContent: "Tap one or more above and the list builds here. Things two trips share only show up once." }));
  } else {
    ul.replaceChildren(...list.map((it) => {
      const box = h("input", { type: "checkbox", checked: !!state.ticked[it.key] });
      box.addEventListener("change", () => {
        if (box.checked) state.ticked[it.key] = true; else delete state.ticked[it.key];
        state.tickedAt = Date.now();
        save(); renderTake();
      });
      const dots = h("span", { className: "dots" }, ...(it.from.length ? it.from : [null]).map((id) => {
        if (!id) return h("i", { className: "every", title: "Every time" });
        const i = h("i", { title: act(id)?.name || "" }); i.style.setProperty("--c", hex(act(id)?.colour)); return i;
      }));
      return h("li", { className: state.ticked[it.key] ? "done" : "" }, h("label", {}, box, h("span", { className: "t", textContent: it.text }), dots));
    }));
  }
  const done = list.filter((i) => state.ticked[i.key]).length;
  $("#count").textContent = state.selected.length ? `${done} of ${list.length}` : "";
  $("#meterFill").style.width = list.length && state.selected.length ? (done / list.length) * 100 + "%" : "0";
  $("#ready").hidden = !(state.selected.length && list.length && done === list.length);
  $("#clearBtn").hidden = !Object.keys(state.ticked).length;
}

// ---------- wear ----------
function renderWear() {
  const body = $("#wearBody");
  if (weatherFailed && !weather) { body.replaceChildren(h("p", { className: "muted", textContent: "No weather right now. The dashboard's server couldn't reach the forecast." })); return; }
  if (!weather) return;
  const mins = minutesOut(state.activities, state.selected);
  const w = wear(weather, mins);
  if (!w) return;
  const word = ["", "One layer", "Two layers", "Three layers", "Four layers"][w.count] || w.count + " layers";
  const pips = h("div", { className: "pips", title: word }, ...[0, 1, 2, 3].map((i) => h("i", { className: i < w.count ? "on" : "" })));
  const deg = (n) => (Object.is(n, -0) ? 0 : n) + "°";
  const why = w.quick
    ? `Out for about ${mins} min, so this is for how it feels right now: ${deg(w.feels)}${w.sky ? ", " + w.sky.toLowerCase() : ""}.`
    : `Feels ${deg(w.feels)} now${w.low != null && w.low < w.feels ? `, down to ${deg(w.low)}${w.until ? " by " + w.until : ""}` : ""}. Dressed for the coldest part, since you can take a layer off but not put on one you left at home.` +
      (w.rain != null ? ` Rain chance ${w.rain}%.` : "") + (!state.selected.length ? ` Pick a trip of ${QUICK_MINUTES} min or less for quick-trip advice.` : "");
  body.replaceChildren(pips,
    h("p", { className: "head", textContent: word + (w.quick ? ", quick trip" : "") }),
    h("ol", {}, ...w.items.map((t) => h("li", { textContent: t }))),
    w.extras.length ? h("ul", { className: "extras" }, ...w.extras.map((t) => h("li", { textContent: t[0].toUpperCase() + t.slice(1) }))) : null,
    h("p", { className: "why", textContent: why + (weather.stale ? " Last known reading; couldn't refresh." : "") }));
}

async function loadWeather() {
  try {
    const r = await fetch("/api/weather");
    if (!r.ok) throw new Error(r.status);
    weather = await r.json(); weatherFailed = false;
  } catch { weatherFailed = true; }
  renderWear();
}

// ---------- editing ----------
function renderEditor() {
  const ed = $("#editor");
  const card = (title, colour, items, onItems, extra) => {
    const ul = h("ul");
    const draw = () => ul.replaceChildren(...items.map((t, i) => {
      const inp = h("input", { type: "text", value: t, "aria-label": "Item" });
      inp.addEventListener("change", () => { const v = inp.value.trim(); if (v) items[i] = v; else items.splice(i, 1); onItems(); draw(); });
      const x = h("button", { type: "button", className: "x", title: "Remove", textContent: "×" });
      x.addEventListener("click", () => { items.splice(i, 1); onItems(); draw(); });
      return h("li", {}, inp, x);
    }));
    draw();
    const add = h("input", { type: "text", placeholder: "Add a thing…" });
    const addIt = () => { const v = add.value.trim(); if (!v) return; items.push(v); add.value = ""; onItems(); draw(); add.focus(); };
    add.addEventListener("keydown", (e) => { if (e.key === "Enter") addIt(); });
    const addBtn = h("button", { type: "button", className: "key", textContent: "Add" });
    addBtn.addEventListener("click", addIt);
    const c = h("div", { className: "card ed" }, title, extra?.top, ul, h("div", { className: "add" }, add, addBtn), extra?.foot);
    if (colour) c.style.setProperty("--c", hex(colour));
    return c;
  };

  const cards = state.activities.map((a, idx) => {
    const nm = h("input", { type: "text", className: "nm", value: a.name, "aria-label": "Name" });
    nm.addEventListener("change", () => { a.name = nm.value.trim() || a.name; nm.value = a.name; save(); renderGoing(); renderTake(); });
    const mins = h("input", { type: "number", className: "mins", min: 0, step: 5, value: a.minutes, "aria-label": "Minutes out" });
    mins.addEventListener("change", () => { a.minutes = Math.max(0, Number(mins.value) || 0); save(); renderWear(); });
    const sw = h("div", { className: "swatches", role: "group", "aria-label": "Colour" }, ...COLOURS.map((c) => {
      const b = h("button", { type: "button", title: c.id });
      b.style.setProperty("--c", c.hex);
      b.setAttribute("aria-pressed", String(a.colour === c.id));
      b.addEventListener("click", () => { a.colour = c.id; save(); render(); });
      return b;
    }));
    const del = h("button", { type: "button", className: "link", textContent: "Delete list" });
    del.addEventListener("click", () => {
      if (!confirm(`Delete the ${a.name} list?`)) return;
      state.activities.splice(idx, 1); state.selected = state.selected.filter((x) => x !== a.id); save(); render();
    });
    const up = h("button", { type: "button", className: "link", textContent: "Move earlier", disabled: idx === 0 });
    up.addEventListener("click", () => { state.activities.splice(idx - 1, 0, state.activities.splice(idx, 1)[0]); save(); render(); });
    return card(h("div", { className: "ed-row" }, nm, mins, h("span", { className: "unit", textContent: "min out" })), a.colour, a.items,
      () => { save(); renderGoing(); renderTake(); }, { top: sw, foot: h("div", { className: "foot" }, up, del) });
  });

  const always = card(h("div", { className: "ed-row" }, h("h3", { textContent: "Every time" })), null, state.always,
    () => { save(); renderTake(); }, { top: h("p", { className: "ed-note", style: "margin:0 0 10px", textContent: "On the list whatever you pick, e.g. phone or keys." }) });

  const add = h("button", { type: "button", className: "ed-new", textContent: "+ New list" });
  add.addEventListener("click", () => {
    const used = new Set(state.activities.map((a) => a.colour));
    const colour = (COLOURS.find((c) => !used.has(c.id)) || COLOURS[0]).id;
    state.activities.push({ id: newId("list"), name: "New list", colour, minutes: 30, items: [] });
    save(); render();
    const all = $("#editor").querySelectorAll(".nm"); all[all.length - 1]?.select();
  });
  const reset = h("button", { type: "button", className: "link", textContent: "Put the original four lists back" });
  reset.addEventListener("click", () => {
    if (!confirm("Replace your lists with the original Shops, Gym, Laundry and Bins lists?")) return;
    state = normalise({ ...DEFAULTS, v: 2, always: state.always }); save(); render();
  });
  ed.replaceChildren(
    h("p", { className: "ed-note" }, "Write a thing the same way in two lists and it only shows once when you pick both. Write \u201cwallet / keycard\u201d for either-or: it drops out when the other list already brings one. Minutes out: ", QUICK_MINUTES + " or less gets quick-trip clothes. ", reset),
    always, ...cards, add);
}

// ---------- page ----------
function render() {
  renderGoing();
  $("#sheet").hidden = editing;
  $("#editor").hidden = !editing;
  $("#editBtn").setAttribute("aria-pressed", String(editing));
  $("#editBtn").textContent = editing ? "Done" : "Edit lists";
  if (editing) renderEditor(); else { renderTake(); renderWear(); }
}

$("#editBtn").addEventListener("click", () => { editing = !editing; render(); });
$("#clearBtn").addEventListener("click", () => { state.ticked = {}; state.tickedAt = 0; save(); renderTake(); });

const inFrame = window.top !== window;
const home = (e) => { if (!inFrame) return; e?.preventDefault(); window.top.postMessage({ type: "dash:home" }, location.origin); };
$("#back").addEventListener("click", home);
addEventListener("keydown", (e) => {
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.type !== "checkbox") return;
  if (e.key === "Escape") return home(e);
  if (!editing && /^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
    const a = state.activities[Number(e.key) - 1];
    if (a) toggle(a.id);
  }
});
addEventListener("storage", (e) => { if (e.key === STORE) { state = load(); render(); } });
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  const fresh = expireTicks(state);
  if (fresh !== state) { state = fresh; save(); render(); }
  loadWeather();
});

render();
loadWeather();
setInterval(loadWeather, 10 * 60 * 1000);
