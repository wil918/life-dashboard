/* Dashboard homepage: clock, site tiles, and an in-page viewer for embedded sites.
   Everything is stored in this browser's localStorage under "dash.*" keys. */
(() => {
  "use strict";

  const KEY_SITES = "dash.sites";
  const KEY_THEME = "dash.theme";
  const THEMES = ["midnight", "paper", "dusk"];
  const RECHECK_AFTER_MS = 7 * 24 * 3600 * 1000;

  // Used only when server.py isn't running, so we can't read a site's headers.
  const KNOWN_BLOCKED = [
    "google.com", "youtube.com", "twitch.tv", "github.com", "x.com", "twitter.com", "instagram.com",
    "facebook.com", "reddit.com", "linkedin.com", "netflix.com", "amazon.com", "outlook.live.com",
    "outlook.office.com", "icloud.com", "discord.com", "spotify.com", "notion.so", "chatgpt.com",
    "claude.ai", "pinterest.com", "tiktok.com", "apple.com", "microsoft.com",
  ];

  // Guesses at a useful starting set; the person can change all of these.
  const DEFAULT_SITES = [
    { name: "Twitch", url: "https://www.twitch.tv/directory/following" },
    { name: "YouTube", url: "https://www.youtube.com/" },
    { name: "Trackers", url: "trackers/index.html", icon: "✓" },
    { name: "Gmail", url: "https://mail.google.com/" },
    { name: "Outlook", url: "https://outlook.live.com/mail/" },
    { name: "iCloud Mail", url: "https://www.icloud.com/mail" },
    { name: "MangaDex", url: "https://mangadex.org/" },
    { name: "Wikipedia", url: "https://en.wikipedia.org/" },
  ];

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    for (const k of kids) n.append(k);
    return n;
  };
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- state ----------
  let sites = load();
  let editing = false;
  let serverAvailable = null; // null = unknown, true/false after first check
  const frames = new Map(); // site id -> iframe
  let activeId = null;

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY_SITES));
      if (Array.isArray(raw)) return raw.filter((s) => s && s.name && s.url);
    } catch (e) { /* fall through */ }
    return defaults();
  }
  function defaults() {
    return DEFAULT_SITES.map((s) => ({ id: uid(), mode: "auto", icon: "", ...s }));
  }
  function save() { localStorage.setItem(KEY_SITES, JSON.stringify(sites)); }
  const byId = (id) => sites.find((s) => s.id === id);

  // ---------- URLs ----------
  function normalizeUrl(input) {
    const v = input.trim();
    if (/^https?:\/\//i.test(v)) return v;
    if (/^(\.{0,2}\/)/.test(v) || /^[\w-]+(\/[\w.-]+)*\.html?([?#].*)?$/i.test(v)) return v; // local page
    return "https://" + v.replace(/^\/+/, "");
  }
  const isLocal = (url) => !/^https?:\/\//i.test(url) || new URL(url, location.href).origin === location.origin;
  const hostOf = (url) => { try { return new URL(url, location.href).hostname.replace(/^www\./, ""); } catch { return ""; } };

  const TWITCH_RESERVED = new Set(["directory", "videos", "settings", "downloads", "p", "search", "subscriptions",
    "inventory", "drops", "wallet", "following", "turbo", "jobs", "store", "prime", "friends", "messages"]);

  // Turns a normal page address into one built to be embedded, when the site offers one.
  function embedUrl(url) {
    let u;
    try { u = new URL(url, location.href); } catch { return null; }
    const host = u.hostname.replace(/^www\.|^m\./, "");
    const parts = u.pathname.split("/").filter(Boolean);
    const parent = location.hostname || "localhost";

    if (host === "twitch.tv") {
      if (parts[0] === "videos" && parts[1]) return `https://player.twitch.tv/?video=${parts[1]}&parent=${parent}`;
      if (parts.length === 1 && !TWITCH_RESERVED.has(parts[0].toLowerCase()))
        return `https://player.twitch.tv/?channel=${encodeURIComponent(parts[0])}&parent=${parent}`;
    }
    if (host === "youtube.com") {
      const v = u.searchParams.get("v");
      if (parts[0] === "watch" && v) return `https://www.youtube.com/embed/${encodeURIComponent(v)}`;
      if ((parts[0] === "shorts" || parts[0] === "live") && parts[1]) return `https://www.youtube.com/embed/${encodeURIComponent(parts[1])}`;
      const list = u.searchParams.get("list");
      if (parts[0] === "playlist" && list) return `https://www.youtube.com/embed/videoseries?list=${encodeURIComponent(list)}`;
    }
    if (host === "youtu.be" && parts[0]) return `https://www.youtube.com/embed/${encodeURIComponent(parts[0])}`;
    return null;
  }

  // Decide how a site opens: { how: "embed" | "tab", src, verified }
  function plan(site) {
    const special = embedUrl(site.url);
    if (site.mode === "tab") return { how: "tab" };
    if (site.mode === "embed") return { how: "embed", src: special || site.url, verified: true };
    if (special) return { how: "embed", src: special, verified: true };
    if (isLocal(site.url)) return { how: "embed", src: site.url, verified: true };
    if (site.embeddable === false) return { how: "tab" };
    if (site.embeddable === true) return { how: "embed", src: site.url, verified: true };
    const h = hostOf(site.url);
    if (KNOWN_BLOCKED.some((d) => h === d || h.endsWith("." + d))) return { how: "tab" };
    return { how: "embed", src: site.url, verified: false };
  }

  // ---------- embed checks via server.py ----------
  async function check(site, force = false) {
    if (site.mode !== "auto" || embedUrl(site.url) || isLocal(site.url)) return;
    if (!force && site.checkedAt && Date.now() - site.checkedAt < RECHECK_AFTER_MS) return;
    if (serverAvailable === false || location.protocol === "file:") return;
    try {
      const r = await fetch("/api/frame-check?url=" + encodeURIComponent(site.url));
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      serverAvailable = true;
      if (data.embeddable === null) return;
      const s = byId(site.id);
      if (!s) return;
      s.embeddable = data.embeddable;
      s.embedReason = data.reason;
      s.checkedAt = Date.now();
      save();
      render();
    } catch {
      serverAvailable = false;
    }
  }
  const checkAll = (force) => sites.reduce((p, s) => p.then(() => check(s, force)), Promise.resolve());

  // ---------- icons ----------
  function colorFor(name) {
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h} 45% 45%)`;
  }
  function glyph(site, cls = "glyph") {
    const g = el("span", { className: cls });
    g.style.background = colorFor(site.name);
    if (site.icon) { g.textContent = site.icon; return g; }
    const mono = () => { g.classList.remove("has-img"); g.textContent = site.name.trim()[0]?.toUpperCase() || "?"; };
    if (isLocal(site.url)) { mono(); return g; }
    mono();
    try {
      const img = el("img", { alt: "", referrerPolicy: "no-referrer" });
      img.onload = () => { if (img.naturalWidth > 1) { g.replaceChildren(img); g.classList.add("has-img"); } };
      img.src = new URL("/favicon.ico", new URL(site.url)).href;
    } catch { /* keep the letter */ }
    return g;
  }

  // ---------- home ----------
  const grid = $("#grid");
  function render() {
    const q = $("#search").value.trim().toLowerCase();
    grid.replaceChildren();
    sites.forEach((site, i) => {
      if (q && !(site.name.toLowerCase().includes(q) || site.url.toLowerCase().includes(q))) return;
      const p = plan(site);
      const li = el("li", { className: "tile", draggable: editing });
      li.dataset.id = site.id;
      const open = el("button", { className: "open", type: "button",
        title: editing ? `Edit ${site.name}` : `${site.name}${p.how === "tab" ? " (opens in a new tab)" : ""}`,
        ariaLabel: editing ? `Edit ${site.name}` : `Open ${site.name}` });
      open.addEventListener("click", () => (editing ? openDialog(site) : openSite(site)));
      open.addEventListener("keydown", (e) => {
        if (editing && e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          move(site.id, i + (e.key === "ArrowLeft" ? -1 : 1));
          grid.querySelector(`[data-id="${site.id}"] .open`)?.focus({ preventScroll: true });
        }
      });
      const del = el("button", { className: "del", type: "button", textContent: "✕", ariaLabel: `Remove ${site.name}` });
      del.addEventListener("click", (e) => { e.stopPropagation(); remove(site.id); });
      li.append(open, glyph(site), el("span", { className: "name", textContent: site.name }));
      if (p.how === "tab") li.append(el("span", { className: "badge", textContent: "↗", title: "Opens in a new tab" }));
      if (i < 9) li.append(el("span", { className: "key", textContent: String(i + 1) }));
      li.append(del);
      grid.append(li);
    });
    const add = el("li", { className: "tile add" });
    const addBtn = el("button", { className: "open", type: "button", ariaLabel: "Add a site", title: "Add a site" });
    addBtn.addEventListener("click", () => openDialog());
    add.append(addBtn, el("span", { className: "glyph", textContent: "+" }), el("span", { className: "name", textContent: "Add site" }));
    grid.append(add);
  }

  function tick() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" }).formatToParts(now);
    const clock = $("#clock");
    clock.replaceChildren();
    for (const part of parts) {
      if (part.type === "dayPeriod") clock.append(el("span", { className: "ampm", textContent: part.value }));
      else if (part.type !== "literal" || part.value.trim()) clock.append(part.value);
    }
    $("#date").textContent = now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
    const h = now.getHours();
    $("#greeting").textContent = h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  }

  // ---------- full email on the central hologram ----------
  let reader = null;
  function openEmail(m) {
    if (!window.MailReader) { location.href = "mail/?open=" + encodeURIComponent(window.MailWidget.keyOf(m)); return; }
    reader?.close();
    if (!$("#holoAsk").hidden) { $("#holoAsk").hidden = true; }
    $("#holoHome").hidden = true;
    $("#holoEmail").hidden = false;
    $("#holoMain").classList.add("reading");
    const body = $("#holoEmailBody");
    reader = window.MailReader.open(body, m, { hideClose: true, onClose: restoreHome });
  }
  function restoreHome() {
    reader = null;
    $("#holoEmail").hidden = true;
    $("#holoHome").hidden = false;
    $("#holoMain").classList.remove("reading");
  }
  $("#holoEmailClose").addEventListener("click", () => (reader ? reader.close() : restoreHome()));

  // ---------- local assistant on the central hologram ----------
  let asst = null;
  function openAsk() {
    if (!window.AssistantPanel) { location.href = "assistant/"; return; }
    reader?.close();
    $("#holoHome").hidden = true;
    $("#holoAsk").hidden = false;
    $("#holoMain").classList.add("reading");
    if (!asst) asst = window.AssistantPanel.mount($("#holoAskBody"), { onOpenSite: (site) => { closeAsk(); openSite(site); } });
    setTimeout(() => $("#holoAskBody textarea, #holoAskBody input")?.focus(), 50);
  }
  function closeAsk() {
    if ($("#holoAsk").hidden) return;
    $("#holoAsk").hidden = true;
    $("#holoHome").hidden = false;
    $("#holoMain").classList.remove("reading");
  }
  $("#askBtn").addEventListener("click", openAsk);
  // Hold the right Option key anywhere on the homepage to talk to the assistant.
  document.addEventListener("keydown", (e) => {
    if (e.code !== "AltRight" || e.repeat || !$("#holoAsk").hidden || document.body.classList.contains("at-wall") || !$("#viewer").hidden) return;
    openAsk();
    asst?.startListening();
  });
  $("#holoAskClose").addEventListener("click", closeAsk);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#holoAsk").hidden && !document.body.classList.contains("at-wall") && $("#viewer").hidden) { e.stopImmediatePropagation(); closeAsk(); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && reader && !document.body.classList.contains("at-wall") && $("#viewer").hidden) { e.stopImmediatePropagation(); reader.close(); }
  }, true);

  // ---------- charts pinned from the Markets page ----------
  const chartCache = {};
  function pinnedCharts() {
    try { return (JSON.parse(localStorage.getItem("dash.stocks")) || {}).pinned || []; } catch { return []; }
  }
  function sparkSVG(points, up) {
    if (points.length < 2) return "";
    const W = 340, H = 86, xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), lo = Math.min(...ys), hi = Math.max(...ys);
    const X = (t) => ((t - x0) / (x1 - x0 || 1)) * W, Y = (v) => H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 8);
    const d = points.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <path class="area" d="${d}L${W},${H}L0,${H}Z"/><path class="line ${up ? "up" : "down"}" d="${d}"/></svg>`;
  }
  function fmtPrice(v, cur) {
    if (v == null) return "—";
    if (cur === "GBp" || cur === "GBX") { v /= 100; cur = "GBP"; }
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency: cur || "USD", maximumFractionDigits: 2 }).format(v); }
    catch { return v.toFixed(2); }
  }
  const RANGE_SHORT = { "1d": "1D", "5d": "5D", "1mo": "1M", "6mo": "6M", ytd: "YTD", "1y": "1Y", "5y": "5Y" };
  async function renderCharts(force) {
    const box = $("#holoCharts");
    if (!box) return;
    const pins = pinnedCharts();
    box.hidden = !pins.length;
    if (!pins.length) { box.innerHTML = ""; return; }
    box.innerHTML = pins.map((p) => `<button class="holo-chart" type="button" data-sym="${escapeAttr(p.symbol)}" title="Open ${escapeAttr(p.name)} on the Markets wall">
      <span class="hc-head"><b>${escapeAttr(p.symbol)}</b><span class="hc-price">…</span><span class="hc-move"></span></span>
      <span class="hc-plot"></span><span class="hc-foot">${escapeAttr(p.name)} · ${RANGE_SHORT[p.range] || "1Y"}</span></button>`).join("");
    await Promise.all(pins.map(async (p) => {
      const key = p.symbol + "|" + (p.range || "1y");
      try {
        if (force || !chartCache[key] || Date.now() - chartCache[key].at > 10 * 60e3) {
          const r = await fetch(`/api/stocks/chart?symbol=${encodeURIComponent(p.symbol)}&range=${encodeURIComponent(p.range || "1y")}`);
          if (!r.ok) throw new Error(r.status);
          chartCache[key] = { at: Date.now(), data: await r.json() };
        }
        const { meta, points } = chartCache[key].data;
        const first = p.range === "1d" ? meta.prevClose : points[0]?.[1];
        const pct = first ? ((meta.price - first) / first) * 100 : null;
        const el = box.querySelector(`[data-sym="${CSS.escape(p.symbol)}"]`);
        if (!el) return;
        el.querySelector(".hc-price").textContent = fmtPrice(meta.price, meta.currency);
        const mv = el.querySelector(".hc-move");
        mv.textContent = pct == null ? "" : `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%`;
        mv.className = "hc-move " + (pct >= 0 ? "up" : "down");
        el.querySelector(".hc-plot").innerHTML = sparkSVG(points, pct == null || pct >= 0);
      } catch {
        const el = box.querySelector(`[data-sym="${CSS.escape(p.symbol)}"]`);
        if (el) el.querySelector(".hc-price").textContent = "no data";
      }
    }));
  }
  function escapeAttr(v) { return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".holo-chart");
    if (!b) return;
    try { // show this ticker on the Markets wall, then fly there
      const db = JSON.parse(localStorage.getItem("dash.stocks")) || {};
      db.selected = b.dataset.sym; localStorage.setItem("dash.stocks", JSON.stringify(db));
    } catch { /* ignore */ }
    if (!goToStation("stocks")) location.href = "stocks/index.html";
  });
  addEventListener("storage", (e) => { if (e.key === "dash.stocks") renderCharts(); });
  setInterval(() => renderCharts(), 10 * 60e3);

  // ---------- "Today" panel: open tasks from the shared task list ----------
  // Tasks live in the fashion tool (shared with the Trackers page), reached through /api/fashion/tasks.
  // Older browser-only to-dos in "dash.trackers" that were never moved across still show too.
  let todayTasks = [];
  async function loadToday() {
    try {
      const r = await fetch("/api/fashion/tasks", { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      todayTasks = (await r.json())
        .filter((t) => t && t.status !== "done" && t.status !== "abandoned")
        .map((t) => ({ text: t.title, due: (t.deadline || "").slice(0, 10), high: (t.importance || 0) >= 4 }));
    } catch { /* fashion tool not running: keep what we had */ }
    renderToday();
  }
  function renderToday() {
    const list = $("#todayList");
    if (!list) return;
    let local = [];
    try {
      local = ((JSON.parse(localStorage.getItem("dash.trackers")) || {}).todos || []).filter((t) => t && !t.done)
        .map((t) => ({ text: t.text, due: t.due || "", high: (t.priority || 0) >= 3 }));
    } catch { /* none */ }
    const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
    const open = [...todayTasks, ...local]
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || (b.high - a.high))
      .slice(0, 5);
    list.replaceChildren();
    if (!open.length) { list.append(el("li", { className: "empty", textContent: "Nothing due. Clear skies." })); return; }
    for (const t of open) {
      let when = "", overdue = false;
      if (t.due) {
        overdue = t.due < today;
        when = t.due === today ? "Today" : overdue ? "Overdue"
          : new Date(t.due + "T12:00").toLocaleDateString([], { day: "numeric", month: "short" });
      }
      list.append(el("li", { className: overdue ? "overdue" : "" }, el("span", { textContent: t.text }), el("span", { className: "when", textContent: when })));
    }
  }
  window.addEventListener("storage", (e) => { if (e.key === "dash.trackers") renderToday(); });
  document.addEventListener("dash:viewer", (e) => { if (!e.detail.open) loadToday(); });
  window.addEventListener("dash:tasks", loadToday); // sent by the assistant and the Trackers page after a change
  window.addEventListener("focus", loadToday);
  setInterval(loadToday, 2 * 60e3);

  // ---------- reorder / remove ----------
  function move(id, to) {
    const from = sites.findIndex((s) => s.id === id);
    to = Math.max(0, Math.min(sites.length - 1, to));
    if (from < 0 || from === to) return;
    const [s] = sites.splice(from, 1);
    sites.splice(to, 0, s);
    save(); render();
  }
  function remove(id) {
    const idx = sites.findIndex((s) => s.id === id);
    if (idx < 0) return;
    const [gone] = sites.splice(idx, 1);
    closeFrame(id);
    save(); render();
    toast(`Removed ${gone.name}`, "Undo", () => { sites.splice(idx, 0, gone); save(); render(); });
  }

  let dragId = null;
  grid.addEventListener("dragstart", (e) => {
    const li = e.target.closest(".tile:not(.add)");
    if (!editing || !li) return e.preventDefault();
    dragId = li.dataset.id;
    li.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragId);
  });
  grid.addEventListener("dragover", (e) => {
    if (!dragId) return;
    e.preventDefault();
    grid.querySelectorAll(".drop-target").forEach((n) => n.classList.remove("drop-target"));
    e.target.closest(".tile:not(.add)")?.classList.add("drop-target");
  });
  grid.addEventListener("drop", (e) => {
    e.preventDefault();
    const target = e.target.closest(".tile:not(.add)");
    if (dragId && target) move(dragId, sites.findIndex((s) => s.id === target.dataset.id));
  });
  grid.addEventListener("dragend", () => {
    dragId = null;
    grid.querySelectorAll(".dragging, .drop-target").forEach((n) => n.classList.remove("dragging", "drop-target"));
  });

  function setEditing(on) {
    editing = on;
    document.body.classList.toggle("editing", on);
    $("#editBtn").setAttribute("aria-pressed", on);
    $("#editHint").hidden = !on;
    render();
  }

  // ---------- add / edit dialog ----------
  const dlg = $("#siteDialog");
  const form = $("#siteForm");
  let editingId = null;

  function openDialog(site) {
    editingId = site?.id || null;
    $("#dialogTitle").textContent = site ? `Edit ${site.name}` : "Add a site";
    form.name.value = site?.name || "";
    form.url.value = site?.url || "";
    form.mode.value = site?.mode || "auto";
    form.icon.value = site?.icon || "";
    $("#deleteSite").hidden = !site;
    updateNote();
    dlg.showModal();
    (site ? form.name : form.url).focus({ preventScroll: true });
  }
  function updateNote() {
    const raw = form.url.value.trim();
    const note = $("#dialogNote");
    if (!raw) { note.textContent = "Tip: twitch.tv/<channel> and YouTube video links play inside the dashboard."; return; }
    const url = normalizeUrl(raw);
    const existing = editingId && byId(editingId);
    const tmp = { ...(existing && existing.url === url ? existing : {}), url, mode: form.mode.value };
    const p = plan(tmp);
    if (embedUrl(url)) note.textContent = "This will play in the dashboard using the site's embed player.";
    else if (p.how === "tab") note.textContent = tmp.embedReason
      ? `Opens in a new tab: this site blocks embedding (${tmp.embedReason}).`
      : "Opens in a new tab.";
    else if (!p.verified) note.textContent = "Will try to show this inside the dashboard, and check whether the site allows it after saving.";
    else note.textContent = "Opens inside the dashboard.";
  }
  form.url.addEventListener("input", updateNote);
  form.mode.addEventListener("change", updateNote);

  dlg.addEventListener("close", () => {
    if (dlg.returnValue !== "save") return;
    const url = normalizeUrl(form.url.value);
    const data = { name: form.name.value.trim(), url, mode: form.mode.value, icon: form.icon.value.trim() };
    let site;
    if (editingId) {
      site = byId(editingId);
      if (site.url !== url) { delete site.embeddable; delete site.checkedAt; delete site.embedReason; closeFrame(site.id); }
      Object.assign(site, data);
    } else {
      site = { id: uid(), ...data };
      sites.push(site);
    }
    save(); render();
    check(site, true);
  });
  $("#deleteSite").addEventListener("click", () => { dlg.close("cancel"); remove(editingId); });

  // ---------- viewer ----------
  const viewer = $("#viewer");
  const framesBox = $("#frames");

  // Local pages that live on a wall screen in the 3D room (scene/walls.js).
  function stationFor(url) {
    if (!isLocal(url)) return null;
    const path = new URL(url, location.href).pathname;
    if (/\/trackers\//.test(path)) return "trackers";
    if (/\/mail\/?/.test(path)) return "mail";
    if (/\/fashion\//.test(path)) return "fashion";
    if (/\/stocks\//.test(path)) return "stocks";
    if (/\/food\//.test(path)) return "food";
    return null;
  }
  function goToStation(station, hash = "") {
    if (!document.body.classList.contains("scene-on")) return false;
    document.dispatchEvent(new CustomEvent("dash:goto", { detail: { station, hash } }));
    return true;
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-station]");
    if (a && goToStation(a.dataset.station, a.dataset.hash || "")) e.preventDefault();
  });

  function openSite(site) {
    const station = stationFor(site.url);
    if (station && goToStation(station, new URL(site.url, location.href).hash)) return;
    const p = plan(site);
    if (p.how === "tab") { window.open(site.url, "_blank", "noopener"); return; }
    let f = frames.get(site.id);
    if (!f) {
      f = el("iframe", {
        src: p.src, title: site.name, referrerPolicy: "strict-origin-when-cross-origin",
        allow: "autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media",
      });
      f.allowFullscreen = true;
      f.dataset.verified = p.verified;
      frames.set(site.id, f);
      framesBox.append(f);
    }
    show(site.id);
  }
  function show(id) {
    activeId = id;
    viewer.hidden = false;
    document.getElementById("home").inert = true;
    for (const [fid, f] of frames) f.hidden = fid !== id;
    const f = frames.get(id);
    $("#fallback").hidden = f?.dataset.verified !== "false";
    renderPills();
    history.replaceState(null, "", "#" + encodeURIComponent(byId(id)?.name || ""));
    document.dispatchEvent(new CustomEvent("dash:viewer", { detail: { open: true } }));
  }
  function goHome() {
    viewer.hidden = true;
    document.getElementById("home").inert = false;
    activeId = null;
    history.replaceState(null, "", location.pathname);
    document.activeElement?.blur();
    document.dispatchEvent(new CustomEvent("dash:viewer", { detail: { open: false } }));
  }
  function closeFrame(id) {
    const f = frames.get(id);
    if (!f) return;
    f.remove();
    frames.delete(id);
    if (activeId === id) {
      const next = [...frames.keys()].pop();
      next ? show(next) : goHome();
    } else renderPills();
  }
  function renderPills() {
    const box = $("#pills");
    box.replaceChildren();
    for (const id of frames.keys()) {
      const s = byId(id);
      if (!s) continue;
      const b = el("button", { className: "pill" + (id === activeId ? " active" : ""), type: "button" },
        glyph(s, "mini"), s.name);
      b.addEventListener("click", () => show(id));
      b.addEventListener("auxclick", (e) => { if (e.button === 1) closeFrame(id); });
      box.append(b);
    }
  }

  $("#homeBtn").addEventListener("click", goHome);
  $("#closeBtn").addEventListener("click", () => activeId && closeFrame(activeId));
  $("#reloadBtn").addEventListener("click", () => { const f = frames.get(activeId); if (f) f.src = f.src; });
  $("#popBtn").addEventListener("click", () => { const s = byId(activeId); if (s) window.open(s.url, "_blank", "noopener"); });
  $("#fallbackOpen").addEventListener("click", () => $("#popBtn").click());
  $("#fallbackAlways").addEventListener("click", () => {
    const s = byId(activeId);
    if (!s) return;
    s.mode = "tab"; save();
    window.open(s.url, "_blank", "noopener");
    closeFrame(s.id); render();
    toast(`${s.name} will open in a new tab from now on`);
  });
  $("#fallbackDismiss").addEventListener("click", () => {
    $("#fallback").hidden = true;
    const f = frames.get(activeId); if (f) f.dataset.verified = "true";
  });

  // ---------- search ----------
  $("#search").addEventListener("input", render);
  $("#searchForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("#search").value.trim();
    if (!q) return;
    const first = grid.querySelector(".tile:not(.add)");
    if (first && !editing) { openSite(byId(first.dataset.id)); }
    else if (/^\S+\.\S{2,}$/.test(q)) window.open(normalizeUrl(q), "_blank", "noopener");
    else window.open("https://duckduckgo.com/?q=" + encodeURIComponent(q), "_blank", "noopener");
    $("#search").value = ""; render();
  });

  // ---------- theme / menu ----------
  $("#themeBtn").addEventListener("click", () => {
    const cur = document.documentElement.dataset.theme;
    const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
    document.documentElement.dataset.theme = next;
    localStorage.setItem(KEY_THEME, next);
    toast(`Theme: ${next[0].toUpperCase() + next.slice(1)}`);
  });
  $("#editBtn").addEventListener("click", () => setEditing(!editing));
  const menu = $("#menu");
  $("#menuBtn").addEventListener("click", (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; });
  document.addEventListener("click", () => { menu.hidden = true; });
  menu.addEventListener("click", (e) => {
    const a = e.target.dataset.action;
    if (a === "export") {
      const blob = new Blob([JSON.stringify(sites.map(({ name, url, mode, icon }) => ({ name, url, mode, icon })), null, 2)], { type: "application/json" });
      el("a", { href: URL.createObjectURL(blob), download: "dashboard-sites.json" }).click();
    } else if (a === "import") $("#importFile").click();
    else if (a === "recheck") {
      if (location.protocol === "file:" || serverAvailable === false) toast("Start server.py to check sites");
      else { serverAvailable = null; checkAll(true).then(() => toast("Checked every site")); }
    } else if (a === "reset") {
      const old = sites;
      sites = defaults(); save(); render(); checkAll();
      toast("Restored default sites", "Undo", () => { sites = old; save(); render(); });
    }
  });
  $("#importFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const list = JSON.parse(await file.text());
      if (!Array.isArray(list)) throw new Error();
      const added = list.filter((s) => s && typeof s.name === "string" && typeof s.url === "string")
        .map((s) => ({ id: uid(), name: s.name.slice(0, 40), url: normalizeUrl(s.url),
          mode: ["auto", "embed", "tab"].includes(s.mode) ? s.mode : "auto", icon: typeof s.icon === "string" ? s.icon.slice(0, 4) : "" }));
      sites.push(...added); save(); render(); checkAll();
      toast(`Imported ${added.length} site${added.length === 1 ? "" : "s"}`);
    } catch { toast("That file isn't a sites export"); }
  });

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, actionLabel, action) {
    const t = $("#toast");
    t.replaceChildren(msg);
    t.style.pointerEvents = action ? "auto" : "none";
    if (action) {
      const b = el("button", { type: "button", textContent: actionLabel });
      b.style.cssText = "margin-left:12px;border:0;background:none;font-weight:600;color:inherit;text-decoration:underline";
      b.addEventListener("click", () => { action(); t.classList.remove("show"); });
      t.append(b);
    }
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), action ? 6000 : 2500);
  }

  // ---------- keyboard ----------
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (dlg.open) return;
    if (e.key === "Escape") {
      if (!viewer.hidden) goHome();
      else if (editing) setEditing(false);
      else if (typing) { $("#search").value = ""; render(); document.activeElement.blur(); }
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey || !viewer.hidden) return;
    if (e.key === "/") { e.preventDefault(); $("#search").focus({ preventScroll: true }); }
    else if (e.key.toLowerCase() === "e") setEditing(!editing);
    else if (/^[1-9]$/.test(e.key)) { const s = sites[+e.key - 1]; if (s) openSite(s); }
  });

  // ---------- start ----------
  save();
  tick();
  setInterval(tick, 1000);
  render();
  renderToday();
  loadToday();
  renderCharts();
  if (window.MailWidget && $("#inbox")) {
    window.MailWidget.mount($("#inbox"), {
      limit: 7,
      // open the email on the glass, in place of the clock and tiles
      onOpen: (m) => openEmail(m),
    });
  }
  if (window.MailDigest && $("#digest")) window.MailDigest.mount($("#digest"), { onOpen: (m) => openEmail(m) });
  if (window.MailSuggest && $("#mailSuggest")) window.MailSuggest.mount($("#mailSuggest"), { limit: 4, onOpen: (m) => openEmail(m) });
  // Digest / Inbox switch on the right-hand hologram (remembers the last choice)
  const showPane = (name) => {
    for (const b of document.querySelectorAll("#holoRight .holo-seg button")) b.setAttribute("aria-selected", String(b.dataset.pane === name));
    for (const el of document.querySelectorAll("#holoRight [data-pane-el]")) el.hidden = el.dataset.paneEl !== name;
    try { localStorage.setItem("dash.mailPane", name); } catch (e) {}
  };
  for (const b of document.querySelectorAll("#holoRight .holo-seg button")) b.addEventListener("click", () => showPane(b.dataset.pane));
  let pane = "inbox";
  try { pane = window.MailDigest ? localStorage.getItem("dash.mailPane") || "digest" : "inbox"; } catch (e) {}
  showPane(pane);
  checkAll();
})();
