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
  };
}
let db;
try { db = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || "null") || {}); }
catch { db = defaults(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(db));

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
    if (x.type === "textarea") return `${lab}<textarea name="${x.name}" rows="3">${esc(x.value)}</textarea></label>`;
    return `${lab}<input name="${x.name}" type="${x.type || "text"}" value="${esc(x.value)}" ${x.step ? `step="${x.step}"` : ""}></label>`;
  }).join("") + `<div class="row">${onDelete ? '<button type="button" class="ghost danger" data-act="del" style="margin-right:auto">Delete</button>' : ""}<button type="button" class="ghost" data-act="cancel">Cancel</button><button value="ok">Save</button></div>`;
  const d = $("#editDialog");
  f.onclick = (e) => {
    const act = e.target.dataset.act;
    if (act === "cancel") d.close();
    if (act === "del" && confirm("Delete this item?")) { onDelete(); d.close(); }
  };
  f.onsubmit = () => onSave(Object.fromEntries(new FormData(f)));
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

// ---------- to-dos ----------
function currentList() {
  let l = db.lists.find((x) => x.id === db.settings.activeList);
  if (!l) {
    if (!db.lists.length) db.lists.push({ id: uid(), name: "Personal" });
    l = db.lists[0]; db.settings.activeList = l.id; save();
  }
  return l;
}
function renderTodos() {
  const list = currentList();
  $("#todoLists").innerHTML = db.lists.map((l) => {
    const open = db.todos.filter((t) => t.list === l.id && !t.done).length;
    return `<li data-id="${l.id}" class="${l.id === list.id ? "active" : ""}"><span>${esc(l.name)}</span><span class="sub">${open || ""}</span></li>`;
  }).join("");
  $("#todoListTitle").textContent = list.name;
  const today = todayISO();
  const items = db.todos.filter((t) => t.list === list.id).sort((a, b) =>
    (a.done - b.done) || (b.priority - a.priority) || ((a.due || "9999") .localeCompare(b.due || "9999")) || (a.created - b.created));
  $("#todoItems").innerHTML = items.length ? items.map((t) => {
    let due = "";
    if (t.due) {
      const cls = t.done ? "muted" : t.due < today ? "warn" : t.due === today ? "warn" : "";
      const label = t.due < today && !t.done ? "Overdue · " + fmtDate(t.due) : t.due === today ? "Today" : fmtDate(t.due);
      due = `<span class="pill ${cls}">${label}</span>`;
    }
    return `<div class="row-item todo ${t.done ? "done" : ""}" data-id="${t.id}">
      <input type="checkbox" data-act="toggle" ${t.done ? "checked" : ""}>
      <div class="main"><div class="title">${t.priority ? '<span class="high">!</span>' : ""}${esc(t.text)}</div>${t.notes ? `<div class="sub">${esc(t.notes)}</div>` : ""}</div>
      ${due}<button class="icon" data-act="edit" title="Edit">✎</button></div>`;
  }).join("") : '<div class="empty">Nothing here. Add a task above.</div>';
}
$("#todoLists").onclick = (e) => {
  const li = e.target.closest("li"); if (!li) return;
  db.settings.activeList = li.dataset.id; save(); renderTodos();
};
$("#listForm").onsubmit = (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get("name").trim();
  const l = { id: uid(), name }; db.lists.push(l); db.settings.activeList = l.id;
  save(); e.target.reset(); renderTodos();
};
$("#deleteList").onclick = () => {
  const l = currentList();
  if (db.lists.length === 1) return alert("Keep at least one list.");
  if (!confirm(`Delete "${l.name}" and all its tasks?`)) return;
  db.lists = db.lists.filter((x) => x !== l); db.todos = db.todos.filter((t) => t.list !== l.id);
  db.settings.activeList = db.lists[0].id; save(); renderTodos();
};
$("#clearDone").onclick = () => {
  const l = currentList();
  db.todos = db.todos.filter((t) => !(t.list === l.id && t.done)); save(); renderTodos();
};
$("#todoForm").onsubmit = (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  db.todos.push({ id: uid(), list: currentList().id, text: v.text.trim(), due: v.due, priority: +v.priority, done: false, created: Date.now() });
  save(); e.target.reset(); renderTodos();
};
$("#todoItems").onclick = (e) => {
  const act = e.target.dataset.act; if (!act) return;
  const t = db.todos.find((x) => x.id === e.target.closest("[data-id]").dataset.id);
  if (act === "toggle") { t.done = e.target.checked; t.doneAt = t.done ? Date.now() : null; save(); renderTodos(); }
  if (act === "edit") openEdit("Edit task", [
    { name: "text", label: "Task", value: t.text },
    { name: "due", label: "Due", type: "date", value: t.due },
    { name: "priority", label: "Priority", type: "select", value: String(t.priority), options: [["0", "Normal"], ["1", "High"]] },
    { name: "list", label: "List", type: "select", value: t.list, options: db.lists.map((l) => [l.id, esc(l.name)]) },
    { name: "notes", label: "Notes", type: "textarea", value: t.notes },
  ], (v) => { Object.assign(t, v, { priority: +v.priority }); save(); renderTodos(); },
  () => { db.todos = db.todos.filter((x) => x !== t); save(); renderTodos(); });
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
      <div class="head"><div class="head-l">${s.image ? `<img class="cover" src="${esc(s.image)}" alt="" loading="lazy">` : ""}<div><div class="title" style="font-weight:600">${title}</div>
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

function renderAll() { renderSubs(); renderTodos(); renderSeries(); }
// Keep tabs in sync if the same page is open twice (e.g. homepage viewer + own tab).
addEventListener("storage", (e) => { if (e.key === KEY) { db = Object.assign(defaults(), JSON.parse(e.newValue)); renderAll(); } });
showTab(); renderAll();

// Inside the homepage's 3D room the page is framed: ask the parent to fly back instead of reloading it.
$("#homeLink").onclick = (e) => {
  if (window.top === window) return;
  e.preventDefault();
  window.parent.postMessage({ type: "dash:home" }, "*");
};
