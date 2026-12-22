// Trackers: subscriptions, to-dos, series. All data lives in localStorage
// under "dash.trackers" (one JSON object) so it can be exported/imported whole.
const KEY = "dash.trackers";
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const todayISO = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time

function defaults() {
  const listId = uid();
  return {
    version: 1,
    settings: { currency: "GBP", seriesFilter: "active", activeList: listId },
    subs: [],
    lists: [{ id: listId, name: "Personal" }],
    todos: [],
    series: [],
    habits: [{ id: uid(), name: "Sleep", target: 7 }, { id: uid(), name: "Gym", target: 3 }, { id: uid(), name: "Reading", target: 7 }],
    habitLog: {},
  };
}
let db;
try { db = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || "null") || {}); }
catch { db = defaults(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(db));
// Keep the starter habits' ids stable: store them the first time they appear.
try { if (!(JSON.parse(localStorage.getItem(KEY) || "null") || {}).habits) save(); } catch { /* unreadable: leave it */ }

// ---------- tabs ----------
function showTab() {
  const t = (location.hash || "#subs").slice(1);
  document.querySelectorAll(".tab").forEach((el) => el.classList.toggle("active", el.id === "tab-" + t));
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === t));
}
addEventListener("hashchange", showTab);

// ---------- edit dialog (shared) ----------
function openEdit(title, fields, onSave, onDelete) {
  const f = $("#editForm");
  f.innerHTML = `<h2>${esc(title)}</h2>` + fields.map((x) => {
    const lab = `<label>${esc(x.label)}`;
    if (x.type === "select")
      return `${lab}<select name="${x.name}">${x.options.map(([v, l]) => `<option value="${v}" ${String(x.value) === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>`;
    if (x.type === "checks")
      return `${lab}<div class="cat-checks">${x.options.length ? x.options.map(([v, l]) => `<label><input type="checkbox" name="${x.name}" value="${esc(v)}" ${x.value.includes(v) ? "checked" : ""}>${esc(l)}</label>`).join("") : '<span class="sub">None yet</span>'}</div></label>`;
    if (x.type === "textarea") return `${lab}<textarea name="${x.name}" rows="3">${esc(x.value)}</textarea></label>`;
    return `${lab}<input name="${x.name}" type="${x.type || "text"}" value="${esc(x.value)}" ${x.step ? `step="${x.step}"` : ""} ${x.required ? "required" : ""}></label>`;
  }).join("") + `<div class="row">${onDelete ? '<button type="button" class="ghost danger" data-act="del" style="margin-right:auto">Delete</button>' : ""}<button type="button" class="ghost" data-act="cancel">Cancel</button><button value="ok">Save</button></div>`;
  const d = $("#editDialog");
  f.onclick = (e) => {
    const act = e.target.dataset.act;
    if (act === "cancel") d.close();
    if (act === "del" && confirm("Delete this item?")) { onDelete(); d.close(); }
  };
  f.onsubmit = () => { const fd = new FormData(f); onSave(Object.fromEntries(fd), fd); };
  d.showModal();
}

// ---------- subscriptions ----------
const PER_MONTH = { weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };
const money = (n) => new Intl.NumberFormat(undefined, { style: "currency", currency: db.settings.currency || "GBP" }).format(n);
function addCycle(iso, cycle) {
  const [y, m, d] = iso.split("-").map(Number);
  let dt;
  if (cycle === "weekly") dt = new Date(y, m - 1, d + 7);
  else {
    const months = cycle === "yearly" ? 12 : 1;
    const last = new Date(y, m - 1 + months + 1, 0).getDate(); // clamp e.g. 31 Jan -> 28 Feb
    dt = new Date(y, m - 1 + months, Math.min(d, last));
  }
  return dt.toLocaleDateString("en-CA");
}
function rollRenewals() {
  const today = todayISO();
  let changed = false;
  for (const s of db.subs) {
    if (!s.active || !s.next) continue;
    let guard = 0;
    while (s.next < today && guard++ < 500) { s.next = addCycle(s.next, s.cycle); changed = true; }
  }
  if (changed) save();
}
const daysUntil = (iso) => Math.round((new Date(iso + "T00:00") - new Date(todayISO() + "T00:00")) / 864e5);
const fmtDate = (iso) => new Date(iso + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: iso.slice(0, 4) === todayISO().slice(0, 4) ? undefined : "numeric" });

function renderSubs() {
  rollRenewals();
  const active = db.subs.filter((s) => s.active);
  const monthly = active.reduce((t, s) => t + s.cost * PER_MONTH[s.cycle], 0);
  const soon = active.filter((s) => daysUntil(s.next) <= 7);
  const cur = db.settings.currency;
  $("#subStats").innerHTML = `
    <div class="card stat"><div class="label">Per month</div><div class="value">${money(monthly)}</div></div>
    <div class="card stat"><div class="label">Per year</div><div class="value">${money(monthly * 12)}</div></div>
    <div class="card stat"><div class="label">Renewing in 7 days</div><div class="value">${soon.length}</div></div>
    <div class="card stat"><div class="label">Currency</div><div class="value"><select id="currencySel">${["GBP", "EUR", "USD", "JPY", "AUD", "CAD"].map((c) => `<option ${c === cur ? "selected" : ""}>${c}</option>`).join("")}</select></div></div>`;
  $("#currencySel").onchange = (e) => { db.settings.currency = e.target.value; save(); renderSubs(); };

  const sorted = [...db.subs].sort((a, b) => (b.active - a.active) || a.next.localeCompare(b.next));
  $("#subList").innerHTML = sorted.length ? sorted.map((s) => {
    const d = daysUntil(s.next);
    const when = d === 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`;
    const pill = !s.active ? '<span class="pill muted">Paused</span>' : d <= 7 ? `<span class="pill warn">Renews ${when}</span>` : `<span class="pill">${fmtDate(s.next)}</span>`;
    return `<div class="row-item ${s.active ? "" : "inactive"}" data-id="${s.id}">
      <div class="main"><div class="title">${esc(s.name)}</div>
        <div class="sub">${esc(s.cycle)}${s.category ? " · " + esc(s.category) : ""}${s.account ? " · " + esc(s.account) : ""} · next ${fmtDate(s.next)}</div></div>
      ${pill}
      <div class="price">${money(s.cost)}<div class="sub">${s.cycle === "monthly" ? "" : money(s.cost * PER_MONTH[s.cycle]) + "/mo"}</div></div>
      <button class="icon" data-act="edit" title="Edit">✎</button></div>`;
  }).join("") : '<div class="empty">No subscriptions yet. Add one above.</div>';
}
$("#subForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  db.subs.push({ id: uid(), name: v.name.trim(), cost: +v.cost, cycle: v.cycle, next: v.next, category: v.category.trim(), account: v.account.trim(), active: true });
  save(); e.target.reset(); renderSubs();
};
$("#subList").onclick = (e) => {
  if (e.target.dataset.act !== "edit") return;
  const s = db.subs.find((x) => x.id === e.target.closest("[data-id]").dataset.id);
  openEdit("Edit subscription", [
    { name: "name", label: "Name", value: s.name },
    { name: "cost", label: "Cost", type: "number", step: "0.01", value: s.cost },
    { name: "cycle", label: "Billing cycle", type: "select", value: s.cycle, options: [["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]] },
    { name: "next", label: "Next renewal", type: "date", value: s.next },
    { name: "category", label: "Category", value: s.category },
    { name: "account", label: "Paid with / account", value: s.account },
    { name: "active", label: "Status", type: "select", value: s.active ? "1" : "0", options: [["1", "Active"], ["0", "Paused / cancelled"]] },
    { name: "notes", label: "Notes", type: "textarea", value: s.notes },
  ], (v) => { Object.assign(s, v, { cost: +v.cost, active: v.active === "1" }); save(); renderSubs(); },
  () => { db.subs = db.subs.filter((x) => x !== s); save(); renderSubs(); });
};

// ---------- subscriptions found in email ----------
// The mail service (mail/subscriptions.py) reads receipts and renewals with the model on this Mac.
// Each service it finds waits here until it's added or dismissed. Nothing shows without a mail account.
const found = { data: null, showDismissed: false, timer: null };
async function loadFound() {
  clearTimeout(found.timer);
  const q = db.subs.map((s) => "tracked=" + encodeURIComponent(s.name)).join("&");
  try {
    const r = await fetch("/api/mail/subscriptions?" + q);
    found.data = r.ok ? await r.json() : null;
  } catch { found.data = null; }
  renderFound();
  found.timer = setTimeout(loadFound, found.data?.scan.running ? 3000 : 60000);
}
const inCurrency = (n, c) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c }).format(n); } catch { return `${n} ${c}`; } };
const sameCurrency = (s) => !s.currency || s.currency === (db.settings.currency || "GBP");
function foundNext(s) { // the email's own date, or one billing period after the last payment
  let next = s.next_date;
  if (!next && s.last_paid && s.cycle) next = addCycle(s.last_paid, s.cycle);
  while (next && s.cycle && next < todayISO()) next = addCycle(next, s.cycle);
  return next && next >= todayISO() ? next : "";
}
const foundComplete = (s) => s.amount && sameCurrency(s) && s.cycle && foundNext(s);
function foundRow(s, dismissed) {
  const next = foundNext(s);
  const facts = [
    s.amount ? inCurrency(s.amount, s.currency || db.settings.currency || "GBP") + (s.cycle ? " " + s.cycle : "") : s.cycle || "",
    next ? (s.kind === "trial" ? "trial ends " : "next ") + fmtDate(next) : "",
    s.account_label,
  ].filter(Boolean).map(esc).join(" · ");
  const day = new Date(s.sent_at).toLocaleDateString("en-CA");
  return `<div class="row-item" data-key="${esc(s.key)}"><div class="main"><div class="title">${esc(s.name)}</div>
      <div class="sub">${facts}</div>
      <div class="sub">From “${esc(s.subject)}”, ${fmtDate(day)}${s.similar_to ? `. You already track ${esc(s.similar_to)}.` : ""}</div></div>
    ${dismissed ? '<button class="ghost" data-act="restore">Put back</button>'
      : `<button data-act="add">${foundComplete(s) ? "Add" : "Check and add"}</button><button class="ghost" data-act="dismiss">Dismiss</button>`}</div>`;
}
function renderFound() {
  const d = found.data, el = $("#subFound");
  if (!d || !d.accounts) { el.innerHTML = ""; return; }
  const sc = d.scan;
  const status = sc.running ? (sc.total ? `Reading email ${Math.min(sc.done + 1, sc.total)} of ${sc.total}` : "Searching your inboxes")
    : sc.errors.length ? sc.errors.join(" ")
    : sc.left ? `${sc.left} older emails still to read. Press the button again to carry on.`
    : sc.last ? `Past year checked ${fmtDate(new Date(sc.last).toLocaleDateString("en-CA"))}` : "";
  const list = (items, dismissed) => items.length ? `<div class="list">${items.map((s) => foundRow(s, dismissed)).join("")}</div>` : "";
  if (!d.dismissed.length) found.showDismissed = false;
  el.innerHTML = `<div class="found-head"><h2>Found in your email</h2><span class="sub ${sc.errors.length ? "bad" : ""}">${esc(status)}</span>
      ${d.dismissed.length ? `<button class="ghost" data-act="dismissed">${found.showDismissed ? "Hide" : "Show"} dismissed (${d.dismissed.length})</button>` : ""}
      <button class="ghost" data-act="scan" ${sc.running ? "disabled" : ""}>Look through the past year</button></div>
    ${list(d.suggestions, false)}${found.showDismissed ? list(d.dismissed, true) : ""}`;
}
async function decideFound(s, decision) {
  try {
    const r = await fetch(`/api/mail/subscriptions/decide?key=${encodeURIComponent(s.key)}&decision=${decision}`, { method: "POST" });
    if (!r.ok) throw new Error();
  } catch { alert("Couldn't save that. Is the dashboard server running?"); }
  loadFound();
}
function addFound(s, v) {
  db.subs.push({ id: uid(), name: v.name.trim() || s.name, cost: +v.cost, cycle: v.cycle, next: v.next, category: "", account: v.account.trim(), active: true });
  save(); renderSubs(); decideFound(s, "added");
}
$("#subFound").onclick = async (e) => {
  const act = e.target.dataset.act; if (!act) return;
  if (act === "dismissed") { found.showDismissed = !found.showDismissed; return renderFound(); }
  if (act === "scan") {
    try { await fetch("/api/mail/subscriptions/scan", { method: "POST" }); } catch { /* loadFound clears the section */ }
    return loadFound();
  }
  const key = e.target.closest("[data-key]").dataset.key;
  const s = [...found.data.suggestions, ...found.data.dismissed].find((x) => x.key === key);
  if (act === "dismiss") return decideFound(s, "dismissed");
  if (act === "restore") return decideFound(s, "");
  const v = { name: s.name, cost: s.amount, cycle: s.cycle, next: foundNext(s), account: s.account_label || "" };
  if (foundComplete(s)) return addFound(s, v);
  const cur = db.settings.currency || "GBP";
  const cost = s.amount && !sameCurrency(s) ? `Cost in ${cur} (the email says ${inCurrency(s.amount, s.currency)})` : "Cost";
  openEdit("Add subscription", [
    { name: "name", label: "Name", value: v.name, required: true },
    { name: "cost", label: cost, type: "number", step: "0.01", value: sameCurrency(s) ? v.cost : "", required: true },
    { name: "cycle", label: v.cycle ? "Billing cycle" : "Billing cycle (the email doesn't say)", type: "select", value: v.cycle || "monthly", options: [["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]] },
    { name: "next", label: "Next renewal", type: "date", value: v.next, required: true },
    { name: "account", label: "Paid with / account", value: v.account },
  ], (x) => addFound(s, x));
};

// ---------- to-dos (shared with the fashion reference tool) ----------
// Tasks and categories live in the fashion tool's database, reached through
// the dashboard server's /api/fashion/* proxy. Nothing is kept in localStorage
// except which category is open and whether completed tasks are shown.
// Old browser-only lists/todos stay in db.lists/db.todos until moved across.
const FA = "/api/fashion";
const todo = { tasks: [], cats: [], error: null, loaded: false };
async function api(method, path, body) {
  let r;
  try {
    r = await fetch(FA + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error("The dashboard server isn't running. Start it with python3 server.py."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || (r.status === 404 ? "The dashboard server needs restarting to reach your tasks." : `Error ${r.status}`));
  return data;
}
async function loadTodos() {
  try {
    [todo.tasks, todo.cats] = await Promise.all([api("GET", "/tasks"), api("GET", "/categories")]);
    todo.error = null;
  } catch (e) { todo.error = e.message; }
  todo.loaded = true; renderTodos();
}
const due = (t) => (t.deadline || "").slice(0, 10);
const isDone = (t) => t.status === "done";
function renderTodos() {
  const sel = db.settings.todoCat || "all";
  const cat = todo.cats.find((c) => c.id === sel);
  if (sel !== "all" && todo.loaded && !todo.error && !cat) { db.settings.todoCat = "all"; save(); return renderTodos(); }
  const open = (t) => !isDone(t) && t.status !== "abandoned";
  const inCat = (t, id) => id === "all" || (t.categories || []).some((c) => c.id === id);
  $("#todoLists").innerHTML = [{ id: "all", name: "All tasks" }, ...todo.cats].map((c) => {
    const n = todo.tasks.filter((t) => open(t) && inCat(t, c.id)).length;
    const dot = c.colour ? `<span class="cat-dot" style="background:${esc(c.colour)}"></span>` : "";
    return `<li data-id="${esc(c.id)}" class="${c.id === sel ? "active" : ""}"><span>${dot}${esc(c.name)}</span><span class="sub">${n || ""}</span></li>`;
  }).join("");
  $("#todoListTitle").textContent = cat ? cat.name : "All tasks";
  $("#deleteList").hidden = !cat;
  $("#clearDone").textContent = db.settings.showDone === false ? "Show completed" : "Hide completed";

  const local = db.todos.length;
  $("#todoNotice").innerHTML = todo.error
    ? `<div class="card notice bad"><span>Can't reach your tasks: ${esc(todo.error)}</span><button class="ghost" data-act="retry">Try again</button></div>`
    : local ? `<div class="card notice"><span>${local} task${local > 1 ? "s" : ""} from before are only saved in this browser.</span><button data-act="migrate">Move them to the shared list</button></div>` : "";
  $("#todoForm").hidden = !!todo.error;

  const today = todayISO();
  const items = todo.tasks.filter((t) => inCat(t, sel) && t.status !== "abandoned" && (db.settings.showDone !== false || !isDone(t)))
    .sort((a, b) => (isDone(a) - isDone(b)) || ((b.importance || 0) - (a.importance || 0)) || (due(a) || "9999").localeCompare(due(b) || "9999") || String(a.created_at).localeCompare(String(b.created_at)));
  $("#todoItems").innerHTML = !todo.loaded ? '<div class="empty">Loading…</div>' : todo.error ? "" : items.length ? items.map((t) => {
    const d = due(t), done = isDone(t);
    let pill = "";
    if (d) {
      const late = d < today && !done;
      pill = `<span class="pill ${done ? "muted" : late || d === today ? "warn" : ""}">${late ? "Overdue · " + fmtDate(d) : d === today ? "Today" : fmtDate(d)}</span>`;
    }
    const cats = (t.categories || []).filter((c) => c.id !== sel).map((c) => c.name).join(", ");
    const sub = [cats, t.description].filter(Boolean).map(esc).join(" · ");
    return `<div class="row-item todo ${done ? "done" : ""}" data-id="${esc(t.id)}">
      <input type="checkbox" data-act="toggle" ${done ? "checked" : ""}>
      <div class="main"><div class="title">${(t.importance || 0) >= 4 ? '<span class="high">!</span>' : ""}${esc(t.title)}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</div>
      ${pill}<button class="icon" data-act="edit" title="Edit">✎</button></div>`;
  }).join("") : '<div class="empty">Nothing here. Add a task above.</div>';
}
async function todoDo(fn) {
  try { await fn(); } catch (e) { alert(e.message); }
  await loadTodos();
  try { window.top.dispatchEvent(new CustomEvent("dash:tasks")); } catch { /* not framed by the homepage */ }
}
$("#todoNotice").onclick = (e) => {
  if (e.target.dataset.act === "retry") { todo.loaded = false; renderTodos(); loadTodos(); }
  if (e.target.dataset.act === "migrate") todoDo(migrateLocalTodos);
};
async function migrateLocalTodos() {
  // Each old list becomes a category with the same name (created if missing).
  const byName = Object.fromEntries(todo.cats.map((c) => [c.name.toLowerCase(), c.id]));
  for (const l of db.lists) {
    const key = l.name.toLowerCase();
    if (!db.todos.some((t) => t.list === l.id) || byName[key]) continue;
    // "Uni" -> University: reuse a category whose name starts with the list's name.
    const near = key.length >= 3 && todo.cats.find((c) => c.name.toLowerCase().startsWith(key));
    if (near) { byName[key] = near.id; continue; }
    const c = await api("POST", "/categories", { name: l.name });
    byName[c.name.toLowerCase()] = c.id;
  }
  for (const t of [...db.todos]) {
    const l = db.lists.find((x) => x.id === t.list);
    const created = await api("POST", "/tasks", {
      client_id: "dash-todo-" + t.id, title: t.text, deadline: t.due || null, description: t.notes || null,
      importance: t.priority ? 5 : 3, importance_source: "user", categories: l ? [byName[l.name.toLowerCase()]] : [],
    });
    if (t.done) await api("POST", `/tasks/${created.id}/complete`, { client_id: "dash-todo-done-" + t.id });
    db.todos = db.todos.filter((x) => x !== t); save(); // drop each one as it lands, so a retry can't duplicate it
  }
}
$("#todoLists").onclick = (e) => {
  const li = e.target.closest("li"); if (!li) return;
  db.settings.todoCat = li.dataset.id; save(); renderTodos();
};
$("#listForm").onsubmit = (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get("name").trim();
  todoDo(async () => { const c = await api("POST", "/categories", { name }); db.settings.todoCat = c.id; save(); e.target.reset(); });
};
$("#deleteList").onclick = () => {
  const c = todo.cats.find((x) => x.id === db.settings.todoCat); if (!c) return;
  if (!confirm(`Delete the category "${c.name}"? Its tasks stay, they just lose this tag. This also changes it in your fashion tool.`)) return;
  todoDo(async () => { await api("DELETE", `/categories/${c.id}`); db.settings.todoCat = "all"; save(); });
};
$("#clearDone").onclick = () => { db.settings.showDone = db.settings.showDone === false; save(); renderTodos(); };
$("#todoForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  const body = { title: v.text.trim(), deadline: v.due || null, importance: +v.priority, importance_source: "user" };
  if (db.settings.todoCat && db.settings.todoCat !== "all") body.categories = [db.settings.todoCat];
  todoDo(async () => { await api("POST", "/tasks", body); e.target.reset(); });
};
$("#todoItems").onclick = (e) => {
  const act = e.target.dataset.act; if (!act) return;
  const t = todo.tasks.find((x) => x.id === e.target.closest("[data-id]").dataset.id);
  if (act === "toggle") {
    t.status = e.target.checked ? "done" : "pending"; renderTodos(); // show it straight away
    todoDo(() => e.target.checked ? api("POST", `/tasks/${t.id}/complete`, {}) : api("PUT", `/tasks/${t.id}`, { status: "pending" }));
  }
  if (act === "edit") openEdit("Edit task", [
    { name: "title", label: "Task", value: t.title },
    { name: "deadline", label: "Due", type: "date", value: due(t) },
    { name: "importance", label: "Priority", type: "select", value: (t.importance || 0) >= 4 ? "5" : "3", options: [["3", "Normal"], ["5", "High"]] },
    { name: "categories", label: "Categories", type: "checks", value: (t.categories || []).map((c) => c.id), options: todo.cats.map((c) => [c.id, c.name]) },
    { name: "description", label: "Notes", type: "textarea", value: t.description },
  ], (v, fd) => {
    const body = { title: v.title.trim(), deadline: v.deadline || null, description: v.description || null, categories: fd.getAll("categories") };
    if ((+v.importance >= 4) !== ((t.importance || 0) >= 4)) Object.assign(body, { importance: +v.importance, importance_source: "user" });
    todoDo(() => api("PUT", `/tasks/${t.id}`, body));
  }, () => todoDo(() => api("DELETE", `/tasks/${t.id}`)));
};
// Tasks suggested from dates in emails (mail/suggest.js). Opening one goes to the Mail page.
window.MailSuggest?.mount($("#todoSuggest"), {
  onChange: loadTodos,
  onOpen: (m) => { location.href = "../mail/?open=" + encodeURIComponent(`${m.account}:${m.uidvalidity}:${m.uid}`); },
});
// Pick up changes made in the fashion tool when coming back to this page.
addEventListener("focus", () => { if (todo.loaded) loadTodos(); });

// ---------- habits ----------
// A habit is either daily (target 7) or "N times a week" (target 1-6, weeks start Monday).
// Daily streak = days in a row; weekly streak = weeks in a row that hit the target.
// Today/this week not done yet doesn't break a streak until it's over.
// Stored in dash.trackers: habits [{id, name, target}], habitLog {id: ["YYYY-MM-DD", ...]}.
const isoAdd = (iso, n) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d + n).toLocaleDateString("en-CA"); };
const weekStart = (iso) => { const day = (new Date(iso + "T00:00").getDay() + 6) % 7; return isoAdd(iso, -day); }; // Monday
function habitStats(h) {
  const done = new Set(db.habitLog[h.id] || []);
  const today = todayISO();
  if (h.target >= 7) {
    const run = (from, step) => { let n = 0; for (let d = from; done.has(d); d = isoAdd(d, step)) n++; return n; };
    const current = done.has(today) ? run(today, -1) : run(isoAdd(today, -1), -1);
    let best = 0;
    for (const d of done) if (!done.has(isoAdd(d, -1))) best = Math.max(best, run(d, 1));
    return { current, best, unit: "day", doneToday: done.has(today) };
  }
  const weekCount = (ws) => { let n = 0; for (let i = 0; i < 7; i++) if (done.has(isoAdd(ws, i))) n++; return n; };
  const thisWeek = weekStart(today), thisCount = weekCount(thisWeek);
  let current = thisCount >= h.target ? 1 : 0;
  for (let ws = isoAdd(thisWeek, -7); weekCount(ws) >= h.target; ws = isoAdd(ws, -7)) current++;
  const weeks = [...new Set([...done].map(weekStart))].sort();
  let best = 0, run = 0, prev = null;
  for (const ws of weeks) {
    if (weekCount(ws) < h.target) { run = 0; prev = ws; continue; }
    run = prev && isoAdd(prev, 7) === ws && run ? run + 1 : 1; best = Math.max(best, run); prev = ws;
  }
  return { current, best, unit: "week", doneToday: done.has(today), thisCount };
}
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function renderHabits() {
  const today = todayISO();
  const days = Array.from({ length: 14 }, (_, i) => isoAdd(today, i - 13));
  $("#habitList").innerHTML = db.habits.length ? db.habits.map((h) => {
    const st = habitStats(h), log = new Set(db.habitLog[h.id] || []);
    const goal = h.target >= 7 ? "Every day" : `${plural(h.target, "time")} a week · ${st.thisCount} so far`;
    return `<div class="card habit-card" data-id="${h.id}">
      <div class="head"><div><div class="title" style="font-weight:600">${esc(h.name)}</div><div class="sub">${goal}</div></div>
        <div style="text-align:right"><div class="streak">${st.current}<small>${st.unit}${st.current === 1 ? "" : "s"}</small></div><div class="sub">best ${plural(st.best, st.unit)}</div></div></div>
      <div class="habit-days">${days.map((d) => {
        const wd = new Date(d + "T00:00").toLocaleDateString(undefined, { weekday: "narrow" });
        return `<button type="button" data-act="day" data-day="${d}" class="${log.has(d) ? "on" : ""} ${d === today ? "today" : ""}" title="${fmtDate(d)}">${wd}</button>`;
      }).join("")}</div>
      <div class="actions"><button class="done-btn ${st.doneToday ? "ghost" : ""}" data-act="today">${st.doneToday ? "Done today ✓" : "Mark today done"}</button>
        <button class="icon" data-act="edit" title="Edit">✎</button></div></div>`;
  }).join("") : '<div class="empty">No habits yet. Add one above.</div>';
}
function toggleHabitDay(id, day) {
  const set = new Set(db.habitLog[id] || []);
  set.has(day) ? set.delete(day) : set.add(day);
  db.habitLog[id] = [...set].sort(); save(); renderHabits();
}
$("#habitForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  db.habits.push({ id: uid(), name: v.name.trim(), target: +v.target }); save(); e.target.reset(); renderHabits();
};
$("#habitList").onclick = (e) => {
  const btn = e.target.closest("[data-act]"); if (!btn) return;
  const h = db.habits.find((x) => x.id === btn.closest("[data-id]").dataset.id);
  if (btn.dataset.act === "day") toggleHabitDay(h.id, btn.dataset.day);
  if (btn.dataset.act === "today") toggleHabitDay(h.id, todayISO());
  if (btn.dataset.act === "edit") openEdit("Edit habit", [
    { name: "name", label: "Name", value: h.name },
    { name: "target", label: "How often", type: "select", value: String(h.target),
      options: [["7", "Every day"], ...[6, 5, 4, 3, 2, 1].map((n) => [String(n), n === 1 ? "Once a week" : `${n} times a week`])] },
  ], (v) => { Object.assign(h, { name: v.name.trim() || h.name, target: +v.target }); save(); renderHabits(); },
  () => { db.habits = db.habits.filter((x) => x !== h); delete db.habitLog[h.id]; save(); renderHabits(); });
};

// ---------- series ----------
const KIND = { manga: ["Manga", "Ch."], anime: ["Anime", "Ep."], tv: ["TV", "Ep."], webtoon: ["Webtoon", "Ch."], book: ["Books", "Vol."] };
const STATUS = { active: "In progress", plan: "Plan to start", hold: "On hold", done: "Completed", dropped: "Dropped" };
function renderSeries() {
  const f = db.settings.seriesFilter || "active";
  const counts = Object.fromEntries(Object.keys(STATUS).map((k) => [k, db.series.filter((s) => s.status === k).length]));
  $("#seriesFilters").innerHTML = [["all", "All", db.series.length], ...Object.entries(STATUS).map(([k, l]) => [k, l, counts[k]])]
    .map(([k, l, n]) => `<button data-f="${k}" class="${k === f ? "active" : ""}">${l} ${n ? `<span class="sub">${n}</span>` : ""}</button>`).join("");
  const items = db.series.filter((s) => f === "all" || s.status === f).sort((a, b) => b.updated - a.updated);
  $("#seriesList").innerHTML = items.length ? items.map((s) => {
    const [kindLabel, unit] = KIND[s.kind] || KIND.manga;
    const pct = s.total ? Math.min(100, (s.current / s.total) * 100) : null;
    const pillCls = s.status === "done" ? "ok" : s.status === "active" ? "" : "muted";
    const title = s.link ? `<a href="${esc(s.link)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title);
    return `<div class="card series-card" data-id="${s.id}">
      <div class="head"><div class="head-l">${s.image ? `<img class="cover" src="${esc(s.image)}" alt="" referrerpolicy="no-referrer">` : ""}<div><div class="title" style="font-weight:600">${title}</div>
        <div class="sub">${kindLabel}${s.malId ? " · MAL" : ""} · updated ${new Date(s.updated).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</div></div></div>
        <span class="pill ${pillCls}">${STATUS[s.status]}</span></div>
      ${pct !== null ? `<div class="bar"><div style="width:${pct}%"></div></div>` : ""}
      <div class="counter"><button class="ghost" data-act="dec" title="Back one">−</button>
        <span class="num">${unit} ${s.current}${s.total ? ` / ${s.total}` : ' <span class="sub">ongoing</span>'}</span>
        <button data-act="inc" title="Mark next as read/watched">+1</button>
        <button class="icon" data-act="edit" title="Edit">✎</button></div></div>`;
  }).join("") : `<div class="empty">No ${f === "all" ? "" : STATUS[f].toLowerCase() + " "}series yet.</div>`;
}
function setProgress(s, n) {
  s.current = Math.max(0, n);
  if (s.total && s.current >= s.total) { s.current = s.total; s.status = "done"; }
  else if (s.status === "done" || s.status === "plan") s.status = "active";
  s.updated = Date.now();
}
$("#seriesFilters").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  db.settings.seriesFilter = b.dataset.f; save(); renderSeries();
};
$("#seriesForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  const s = { id: uid(), title: v.title.trim(), kind: v.kind, current: +v.current || 0, total: v.total ? +v.total : null, link: v.link.trim(), status: +v.current ? "active" : "plan", updated: Date.now() };
  setProgress(s, s.current); if (!+v.current) s.status = "plan";
  db.series.push(s); save(); e.target.reset(); renderSeries();
};
$("#seriesList").onclick = (e) => {
  const act = e.target.dataset.act; if (!act) return;
  const s = db.series.find((x) => x.id === e.target.closest("[data-id]").dataset.id);
  if (act === "inc") { setProgress(s, s.current + 1); save(); renderSeries(); }
  if (act === "dec") { setProgress(s, s.current - 1); save(); renderSeries(); }
  if (act === "edit") openEdit("Edit series", [
    { name: "title", label: "Title", value: s.title },
    { name: "kind", label: "Type", type: "select", value: s.kind, options: Object.entries(KIND).map(([k, [l]]) => [k, l]) },
    { name: "current", label: "Reached (episode / chapter / volume)", type: "number", value: s.current },
    { name: "total", label: "Total (leave blank if ongoing)", type: "number", value: s.total ?? "" },
    { name: "status", label: "Status", type: "select", value: s.status, options: Object.entries(STATUS) },
    { name: "link", label: "Link", type: "url", value: s.link },
    { name: "notes", label: "Notes", type: "textarea", value: s.notes },
  ], (v) => {
    Object.assign(s, v, { current: +v.current || 0, total: v.total ? +v.total : null, updated: Date.now() });
    if (s.total && s.current >= s.total && s.status === "active") s.status = "done";
    save(); renderSeries();
  }, () => { db.series = db.series.filter((x) => x !== s); save(); renderSeries(); });
};

// ---------- MyAnimeList import ----------
// Two ways in: live sync through the local server (needs username + MAL Client ID),
// or the XML export file from myanimelist.net/panel.php?go=export (no setup).
const MAL_STATUS = { "watching": "active", "reading": "active", "completed": "done", "on-hold": "hold", "dropped": "dropped", "plan to watch": "plan", "plan to read": "plan" };
function mergeMal(items) {
  let added = 0, updated = 0;
  const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  for (const m of items) {
    let s = db.series.find((x) => x.malId === m.malId)
      || db.series.find((x) => !x.malId && norm(x.title) === norm(m.title) && (x.kind === "anime") === (m.kind === "anime"));
    const malTime = Date.parse(m.malUpdated) || Date.now();
    if (!s) {
      db.series.push({ id: uid(), ...m, notes: "", updated: malTime }); added++;
      continue;
    }
    const before = JSON.stringify(s);
    const localAhead = s.current > m.current; // you +1'd here after your last MAL update
    Object.assign(s, { malId: m.malId, link: s.link || m.link, image: m.image || s.image, total: m.total ?? s.total });
    if (!localAhead) Object.assign(s, { current: m.current, status: m.status });
    if (JSON.stringify(s) !== before) { s.updated = Math.max(s.updated, malTime); updated++; }
  }
  db.settings.mal = { ...(db.settings.mal || {}), lastSync: Date.now() };
  save(); renderSeries();
  return `${added} added, ${updated} updated`;
}
async function malSync({ quiet } = {}) {
  const cfg = db.settings.mal || {};
  if (!cfg.user || !cfg.clientId) throw new Error("Add your username and Client ID first.");
  const all = [];
  for (const kind of ["anime", "manga"]) {
    const r = await fetch(`/api/mal/list?user=${encodeURIComponent(cfg.user)}&kind=${kind}`, { headers: { "X-MAL-CLIENT-ID": cfg.clientId } })
      .catch(() => { throw new Error("The dashboard server isn't running. Start it with python3 server.py."); });
    const data = await r.json().catch(() => ({ error: "The dashboard server needs restarting to pick up MyAnimeList support." }));
    if (data.error) throw new Error(data.error);
    all.push(...data.items);
  }
  const msg = mergeMal(all);
  if (!quiet) return msg;
}
function parseMalXml(text) {
  const doc = new DOMParser().parseFromString(text, "text/xml");
  if (doc.querySelector("parsererror")) throw new Error("That file isn't a MyAnimeList export.");
  const g = (el, tag) => el.querySelector(tag)?.textContent.trim() ?? "";
  const out = [];
  for (const el of doc.querySelectorAll("anime")) {
    const id = g(el, "series_animedb_id");
    out.push({ malId: `anime:${id}`, title: g(el, "series_title"), kind: "anime", current: +g(el, "my_watched_episodes") || 0,
      total: +g(el, "series_episodes") || null, status: MAL_STATUS[g(el, "my_status").toLowerCase()] || "plan", link: `https://myanimelist.net/anime/${id}` });
  }
  for (const el of doc.querySelectorAll("manga")) {
    const id = g(el, "manga_mangadb_id");
    out.push({ malId: `manga:${id}`, title: g(el, "manga_title"), kind: "manga", current: +g(el, "my_read_chapters") || 0,
      total: +g(el, "manga_chapters") || null, status: MAL_STATUS[g(el, "my_status").toLowerCase()] || "plan", link: `https://myanimelist.net/manga/${id}` });
  }
  if (!out.length) throw new Error("No anime or manga found in that file.");
  return out;
}
async function readMalFile(file) {
  if (file.name.endsWith(".gz")) {
    const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }
  return await file.text();
}
function renderMalStatus() {
  const m = db.settings.mal;
  $("#malStatus").textContent = m?.lastSync ? "· synced " + new Date(m.lastSync).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
}
$("#malBtn").onclick = () => {
  const m = db.settings.mal || {};
  const f = $("#editForm");
  f.innerHTML = `<h2>MyAnimeList</h2>
    <p class="mal-help">Live sync reads your public anime and manga lists. It needs a free Client ID: go to
      <a href="https://myanimelist.net/apiconfig" target="_blank" rel="noopener">myanimelist.net/apiconfig</a>, press Create ID, pick app type <b>web</b>,
      and use <b>http://localhost:8787</b> as the redirect URL. Copy the Client ID here.</p>
    <label>MyAnimeList username<input name="user" value="${esc(m.user)}" autocomplete="off"></label>
    <label>Client ID<input name="clientId" value="${esc(m.clientId)}" autocomplete="off"></label>
    <label style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="auto" ${m.auto !== false ? "checked" : ""}> Sync automatically when I open this page (at most every 6 hours)</label>
    <p class="mal-help">No Client ID? Export your list at <a href="https://myanimelist.net/panel.php?go=export" target="_blank" rel="noopener">myanimelist.net/panel.php?go=export</a> and load the downloaded file here (anime and manga are separate files).</p>
    <label class="ghost btn" style="text-align:center">Import MAL export file…<input type="file" id="malFile" accept=".xml,.gz" hidden multiple></label>
    <div class="mal-msg" id="malMsg"></div>
    <div class="row"><button type="button" class="ghost" data-act="cancel">Close</button><button type="button" data-act="sync">Save &amp; sync now</button></div>`;
  const msg = (t, bad) => { $("#malMsg").textContent = t; $("#malMsg").style.color = bad ? "var(--danger)" : "var(--ok)"; };
  f.onsubmit = (e) => e.preventDefault();
  f.onclick = async (e) => {
    const act = e.target.dataset.act;
    if (act === "cancel") $("#editDialog").close();
    if (act === "sync") {
      const v = new FormData(f);
      db.settings.mal = { ...m, user: v.get("user").trim(), clientId: v.get("clientId").trim(), auto: !!v.get("auto") }; save();
      msg("Syncing…"); e.target.disabled = true;
      try { msg("Done: " + await malSync()); renderMalStatus(); } catch (err) { msg(err.message, true); }
      e.target.disabled = false;
    }
  };
  $("#malFile").onchange = async (e) => {
    try {
      const items = [];
      for (const file of e.target.files) items.push(...parseMalXml(await readMalFile(file)));
      msg("Done: " + mergeMal(items)); renderMalStatus();
    } catch (err) { msg(err.message, true); }
    e.target.value = "";
  };
  $("#editDialog").showModal();
};
renderMalStatus();
{ const m = db.settings.mal;
  if (m?.user && m?.clientId && m.auto !== false && Date.now() - (m.lastSync || 0) > 6 * 3600e3)
    malSync({ quiet: true }).then(renderMalStatus).catch((e) => console.warn("MAL sync:", e.message)); }

// ---------- export / import ----------
$("#exportBtn").onclick = () => {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `trackers-${todayISO()}.json` });
  a.click(); URL.revokeObjectURL(a.href);
};
$("#importInput").onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.subs) || !Array.isArray(data.todos) || !Array.isArray(data.series)) throw new Error("not a trackers export");
    if (!confirm("Replace all current tracker data with this file?")) return;
    db = Object.assign(defaults(), data); save(); renderAll();
  } catch (err) { alert("Couldn't import: " + err.message); }
  e.target.value = "";
};

function renderAll() { renderSubs(); renderTodos(); renderHabits(); renderSeries(); }
loadTodos(); loadFound();
// Keep tabs in sync if the same page is open twice (e.g. homepage viewer + own tab).
addEventListener("storage", (e) => { if (e.key === KEY) { db = Object.assign(defaults(), JSON.parse(e.newValue)); renderAll(); } });
showTab(); renderAll();

// Inside the homepage's 3D room the page is framed: ask the parent to fly back instead of reloading it.
$("#homeLink").onclick = (e) => {
  if (window.top === window) return;
  e.preventDefault();
  window.parent.postMessage({ type: "dash:home" }, "*");
};
