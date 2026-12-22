// Small DOM helpers, the shared data store and forms for Explore. No framework, like the rest of the dashboard.

export const API = "/api/explore/";

// ---------- DOM ----------
export function h(tag, attrs, ...kids) {
  const [name, ...classes] = tag.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className += (el.className ? " " : "") + v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "html") el.innerHTML = v;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k.nodeType ? k : String(k));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

// ---------- data ----------
export const store = { s: null, listeners: new Set() };
let loading = null;
export async function api(method, path, body) {
  const r = await fetch(API + path, {
    method, headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) throw new Error((data && data.error) || `Request failed (${r.status})`);
  return data;
}
export async function refresh() {
  loading = loading || api("GET", "state").finally(() => { loading = null; });
  store.s = await loading;
  index();
  for (const f of store.listeners) f();
  return store.s;
}
/** Run a change, then reload the state and redraw. Errors show as a toast. */
export async function act(method, path, body, okText) {
  try {
    const res = await api(method, path, body);
    await refresh();
    if (okText) toast(okText);
    return res;
  } catch (e) { toast(e.message, true); throw e; }
}

// lookups built once per state load
export const by = {};
function index() {
  const s = store.s;
  for (const k of ["interests", "skills", "ideas", "projects", "milestones", "tasks", "blockers", "pathways", "stages",
    "exercises", "resources", "sessions", "media", "conversations"]) by[k] = Object.fromEntries(s[k].map((x) => [x.id, x]));
  by.tags = {};
  for (const t of s.tags) (by.tags[t.entity_type + ":" + t.entity_id] ||= []).push(t.tag);
}
/** Ids linked to `id` through a join table, from either side. */
export function linked(table, id, side = 0) {
  return store.s.links[table].filter((p) => p[side] === id).map((p) => p[1 - side]);
}
export function ideaLinks(id) {
  return store.s.links.idea_links.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
}
export const tagsOf = (type, id) => by.tags[type + ":" + id] || [];
export const notesOf = (type, id, kind) => store.s.notes.filter((n) => n.entity_type === type && n.entity_id === id && (!kind || n.kind === kind));

// ---------- labels ----------
export const LABEL = {
  interest: { active: "Active pursuit", casual: "Casual practice", exploring: "Exploring", idea_library: "Idea library", paused: "Paused", archived: "Archived" },
  idea: { captured: "Captured", exploring: "Exploring", developed: "Developed", ready: "Ready to pursue", converted: "Became a project", archived: "Archived" },
  project: { idea: "Idea", planning: "Planning", ready: "Ready", in_progress: "In progress", learning_required: "Learning required", blocked: "Blocked", paused: "Paused", completed: "Completed", abandoned: "Abandoned" },
  kind: { exercise: "Skill exercise", small: "Small project", ambitious: "Ambitious project" },
  task: { not_started: "Not started", ready: "Ready", in_progress: "In progress", learning_required: "Learning required", blocked: "Blocked", completed: "Completed" },
  level: { not_started: "Not started", exploring: "Exploring", learning: "Learning", practised: "Practised", independent: "Independently capable", proficient: "Confident" },
  stage: { foundations: "Foundations", first_attempt: "First attempt", application: "Application", refinement: "Refinement", practice: "Practice programme" },
  resource: { book: "Book", chapter: "Chapter", article: "Article", video: "Video", tutorial: "Tutorial", documentation: "Documentation", website: "Website", image: "Image", note: "Personal note", material: "Material reference", research: "Research" },
  rstatus: { saved: "Saved", learning: "Currently learning", reference: "Reference", completed: "Completed", archived: "Archived" },
  reading: { to_read: "To read", reading: "Reading", finished: "Finished", paused: "Paused" },
  session: { micro: "Micro session", development: "Development session", project: "Project session" },
  media: { idea: "Initial idea", inspiration: "Inspiration", research: "Research", sketch: "Sketch", development: "Development", material: "Material experiment", failed: "Failed attempt", revision: "Revision", final: "Final outcome", other: "Other" },
  blocker: { identify: "Identify the uncertainty", learn: "Learn the concept", methods: "Explore methods", practice: "Practice exercise", confirm: "Confirm understanding", resolved: "Back to the task" },
};
export const opts = (map) => Object.entries(map).map(([value, label]) => ({ value, label }));

// ---------- dates ----------
export function ago(iso) {
  if (!iso) return "never";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  const days = Math.floor((Date.now() - d) / 86400000);
  if (days <= 0) {
    const m = Math.round((Date.now() - d) / 60000);
    return iso.length === 10 ? "today" : m < 2 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
  }
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}
export function fmtDate(iso, opts = { weekday: "short", day: "numeric", month: "short" }) {
  if (!iso) return "";
  return new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString("en-GB", opts);
}
export function fmtMin(m) {
  if (!m && m !== 0) return "";
  if (m < 60) return `${m} min`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh} h ${mm}` : `${hh} h`;
}
export function localIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------- feedback ----------
export function toast(text, bad) {
  for (const old of document.querySelectorAll(".toast")) old.remove();
  const t = h("div.toast" + (bad ? ".bad" : ""), { role: "status" }, text);
  document.body.append(t);
  setTimeout(() => t.classList.add("out"), bad ? 5000 : 2400);
  setTimeout(() => t.remove(), bad ? 5600 : 3000);
}

// ---------- forms ----------
/**
 * A form in a dialog. fields: [{ name, label, type: text|textarea|select|number|date|datetime|checks|check, options, hint, required }]
 * onSave(values) may throw to keep the dialog open.
 */
export function formDialog({ title, fields, values = {}, save = "Save", onSave, extra }) {
  const dlg = h("dialog.modal");
  const form = h("form", { method: "dialog" });
  const inputs = {};
  for (const f of fields) {
    const v = values[f.name];
    let input;
    if (f.type === "textarea") input = h("textarea", { name: f.name, rows: f.rows || 4, placeholder: f.placeholder || "" }, v ?? "");
    else if (f.type === "select") {
      input = h("select", { name: f.name }, (f.blank ? [h("option", { value: "" }, f.blank)] : []).concat(
        f.options.map((o) => h("option", { value: o.value, selected: String(v ?? "") === String(o.value) }, o.label))));
    } else if (f.type === "checks") {
      const set = new Set(v || []);
      input = h("div.checks", {}, f.options.length ? f.options.map((o) => h("label.chk", {}, h("input", { type: "checkbox", value: o.value, checked: set.has(o.value) }), o.label))
        : h("span.muted", {}, f.empty || "Nothing to choose yet"));
    } else if (f.type === "check") input = h("input", { type: "checkbox", name: f.name, checked: !!v });
    else input = h("input", {
      name: f.name, type: f.type === "datetime" ? "datetime-local" : f.type || "text", value: v ?? "",
      placeholder: f.placeholder || "", min: f.min, max: f.max, step: f.step,
    });
    if (f.required) input.required = true;
    inputs[f.name] = input;
    form.append(f.type === "check" ? h("label.field.inline", {}, input, h("span", {}, f.label))
      : h("label.field", {}, h("span.lbl", {}, f.label), input, f.hint ? h("span.hint", {}, f.hint) : null));
  }
  const err = h("p.err", { hidden: true });
  form.append(err, extra || "", h("div.form-actions", {},
    h("button.key", { type: "button", onclick: () => dlg.close() }, "Cancel"),
    h("button.key.dark", { type: "submit" }, save)));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const i = inputs[f.name];
      if (f.type === "checks") out[f.name] = [...i.querySelectorAll("input:checked")].map((x) => x.value);
      else if (f.type === "check") out[f.name] = i.checked;
      else if (f.type === "number") out[f.name] = i.value === "" ? null : Number(i.value);
      else out[f.name] = i.value;
    }
    try { await onSave(out); dlg.close(); } catch (x) { err.hidden = false; err.textContent = x.message; }
  });
  dlg.append(h("h2.modal-title", {}, title), form);
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  const first = form.querySelector("input:not([type=checkbox]),textarea,select");
  first?.focus();
  return dlg;
}
export function confirmDialog(text, yes = "Yes") {
  return new Promise((res) => {
    const dlg = h("dialog.modal.small", {}, h("p", {}, text), h("div.form-actions", {},
      h("button.key", { type: "button", onclick: () => { dlg.close(); res(false); } }, "Cancel"),
      h("button.key.dark", { type: "button", onclick: () => { dlg.close(); res(true); } }, yes)));
    dlg.addEventListener("close", () => { dlg.remove(); res(false); });
    document.body.append(dlg); dlg.showModal();
  });
}

/** Send what is in a box for new things and empty it; if that fails the words come back. The shell keeps such a
    box's text through redraws (it needs an id), so saving something else on the page doesn't lose it. */
export async function submit(el, send) {
  const text = el.value.trim();
  if (!text) return;
  el.value = "";
  try { await send(text); } catch { const now = document.getElementById(el.id); if (now && !now.value) now.value = text; }
}
/** A one-line box that adds something on Enter. */
export function addInput(id, placeholder, send) {
  const el = h("input.add", { id, placeholder, "aria-label": placeholder });
  el.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(el, send); });
  return el;
}

/** Editable text that saves on blur. */
export function inlineText(value, onSave, { multiline = false, placeholder = "", cls = "" } = {}) {
  const el = h(multiline ? "textarea" : "input", { class: "inline " + cls, placeholder, rows: multiline ? 1 : undefined, value: value || "" });
  if (multiline) { el.value = value || ""; const fit = () => { el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; }; el.addEventListener("input", fit); requestAnimationFrame(fit); }
  el.addEventListener("change", () => { if (el.value !== (value || "")) onSave(el.value); });
  if (!multiline) el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });
  return el;
}
export function select(map, value, onChange, cls = "") {
  return h("select", { class: "pill-select " + cls, onchange: (e) => onChange(e.target.value) },
    Object.entries(map).filter(([, v]) => v !== undefined).map(([k, v]) => h("option", { value: k, selected: k === value }, v)));
}
export function empty(text, ...actions) { return h("div.empty", {}, h("p.soft", {}, text), actions.length ? h("div.actions", {}, actions) : null); }
export function section(title, ...kids) { return h("section.block", {}, h("div.block-head", {}, ...[].concat(title)), ...kids); }

/** The line under the main pages: the way back, what this is, and whatever goes with it. The shell puts it in place. */
export function bar(backHref, backText, title, ...rest) {
  return h("div.bar", {}, h("a.back", { href: backHref }, backText), h("h1", {}, title), rest);
}
/** A name that is edited where it stands, as wide as its text. */
export function titleInput(value, onSave, placeholder = "") {
  const el = inlineText(value, onSave, { cls: "title-input", placeholder });
  const fit = () => { el.size = Math.max(6, (el.value || placeholder).length); };
  el.setAttribute("aria-label", "Name"); el.addEventListener("input", fit); fit();
  return el;
}
/** A page's name, with its actions beside it. */
export const pageHead = (title, ...actions) => h("div.page-head", {}, h("h1", {}, title), actions.length ? h("div.actions", {}, actions) : null);
export const cols = (...names) => h("div.r4.head", { "aria-hidden": "true" }, names.map((x) => h("span", {}, x)));
/** One term and its value, for the column of facts beside a page's work. */
export const fact = (k, ...v) => h("div.fact", {}, h("p.soft", {}, k), h("div", {}, v));

/** Pick image files and read them as data URLs. */
export function pickImages(multiple = true) {
  return new Promise((res) => {
    const i = h("input", { type: "file", accept: "image/jpeg,image/png,image/webp,image/gif", multiple });
    i.addEventListener("change", async () => {
      const out = [];
      for (const f of i.files) out.push(await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }));
      res(out);
    });
    i.click();
  });
}
export const mediaSrc = (m) => (m.file ? `${API}media/${m.id}/file` : m.url);
