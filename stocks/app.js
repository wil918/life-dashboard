// Markets page: a watchlist of stocks/ETFs, a price chart, and news for them.
// Prices and news come through the local server (/api/stocks/*, stocksvc.py).
// The watchlist lives in localStorage "dash.stocks".
(() => {
  const KEY = "dash.stocks";
  // The user's starting list (2026-12-06). VUSA.L (London, GBP, distributing) is a guess
  // for "Vanguard S&P 500"; VUAG.L is the accumulating version.
  const DEFAULT_LIST = [
    { symbol: "VUSA.L", name: "Vanguard S&P 500 UCITS ETF" },
    { symbol: "NVDA", name: "NVIDIA Corporation" },
    { symbol: "IONQ", name: "IonQ, Inc." },
  ];
  const RANGE_LABEL = { "1d": "today", "5d": "5 days", "1mo": "1 month", "6mo": "6 months", ytd: "this year", "1y": "1 year", "5y": "5 years" };

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { db = {}; }
  db.list = Array.isArray(db.list) && db.list.length ? db.list : DEFAULT_LIST.slice();
  db.range = RANGE_LABEL[db.range] ? db.range : "1y";
  db.selected = db.list.some((x) => x.symbol === db.selected) ? db.selected : db.list[0]?.symbol;
  db.newsScope = db.newsScope === "all" ? "all" : "one";
  db.leftPane = db.leftPane === "hold" ? "hold" : "watch";
  db.pinned = Array.isArray(db.pinned) ? db.pinned : []; // charts shown as holograms on the homepage glass
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));

  const rows = {};      // symbol -> {meta, points} from the 1M daily call (watchlist + day change)
  let current = null;   // {meta, points} for the main chart
  let editing = false;
  let hold = { positions: [] };  // IBKR positions from /api/stocks/ibkr (ibkr.py)

  // ---------- formatting ----------
  // London lines are quoted in pence (GBp); show them as pounds.
  function norm(v, cur) { return cur === "GBp" || cur === "GBX" ? v / 100 : v; }
  function curSym(cur) {
    return { GBp: "£", GBX: "£", GBP: "£", USD: "$", EUR: "€", JPY: "¥", CAD: "C$", AUD: "A$", CHF: "CHF ", HKD: "HK$" }[cur] ?? (cur ? cur + " " : "");
  }
  function money(v, cur, digits) {
    if (v == null) return "—";
    const n = norm(v, cur);
    const d = digits ?? (Math.abs(n) >= 1000 ? 0 : 2);
    return curSym(cur) + n.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function plain(v, cur) {
    const n = norm(v, cur);
    const d = Math.abs(n) >= 10000 ? 0 : 2;
    return n.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function change(now, then, cur) {
    if (now == null || then == null || !then) return { cls: "", text: "—", pct: "—" };
    const diff = now - then, pct = (diff / then) * 100;
    const sign = diff > 0 ? "+" : diff < 0 ? "−" : "";
    return {
      cls: diff > 0 ? "up" : diff < 0 ? "down" : "",
      pct: `${sign}${Math.abs(pct).toFixed(2)}%`,
      text: `${sign}${money(Math.abs(diff), cur).replace(/^-/, "")} (${sign}${Math.abs(pct).toFixed(2)}%)`,
    };
  }
  function ago(t) {
    if (!t) return "";
    const s = Date.now() / 1000 - t;
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    if (s < 86400 * 7) return Math.round(s / 86400) + "d ago";
    return new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  }
  function compact(n) {
    if (n == null) return "—";
    return n >= 1e9 ? (n / 1e9).toFixed(1) + "B" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(0) + "K" : String(n);
  }

  async function post(path, body, type = "application/json") {
    const r = await fetch("/api/stocks/" + path, { method: "POST", headers: { "Content-Type": type }, body });
    return r.json().catch(() => ({ error: "bad answer from the local server" }));
  }
  async function api(path) {
    const r = await fetch("/api/stocks/" + path);
    const j = await r.json().catch(() => ({ error: "bad answer from the local server" }));
    if (!r.ok || j.error) throw new Error(j.error || "HTTP " + r.status);
    return j;
  }

  // ---------- watchlist ----------
  function sparkline(points) {
    if (!points || points.length < 2) return "<svg></svg>";
    const ys = points.map((p) => p[1]);
    const lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
    const d = ys.map((y, i) => `${i ? "L" : "M"}${(i / (ys.length - 1)) * 56},${20 - ((y - lo) / span) * 18}`).join("");
    return `<svg viewBox="0 0 56 22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".75"/></svg>`;
  }

  function renderWatch() {
    const ol = $("#watchlist");
    const onWatch = db.leftPane === "watch";
    ol.hidden = !onWatch; $("#holdings").hidden = onWatch; $("#editBtn").hidden = !onWatch;
    document.querySelectorAll("#leftPane button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.pane === db.leftPane));
    if (!onWatch) editing = false;
    renderHoldings();
    if (current) renderDca();
    document.body.classList.toggle("editing", editing);
    $("#editBtn").textContent = editing ? "Done" : "Edit";
    if (!db.list.length) { ol.innerHTML = `<li class="empty">Add a ticker above to start.</li>`; return; }
    ol.innerHTML = db.list.map((it) => {
      const r = rows[it.symbol];
      const m = r?.meta;
      const ch = m ? change(m.price, m.prevClose, m.currency) : null;
      return `<li class="wrow" data-sym="${esc(it.symbol)}" aria-current="${it.symbol === db.selected}" draggable="${editing}" tabindex="0">
        <div><div class="sym">${esc(it.symbol)}</div><div class="nm">${esc(m?.name || it.name || "")}</div></div>
        ${sparkline(r?.points)}
        <div><div class="px">${r?.error ? "—" : m ? plain(m.price, m.currency) : "…"}</div>
          <div class="chg ${ch?.cls || ""}" title="Change today">${r?.error ? "no data" : ch ? ch.pct : ""}</div></div>
        <button class="rm" type="button" title="Remove ${esc(it.symbol)}" aria-label="Remove ${esc(it.symbol)}">Remove</button>
      </li>`;
    }).join("");
  }

  async function loadRow(sym) {
    try {
      rows[sym] = await api(`chart?symbol=${encodeURIComponent(sym)}&range=1mo`);
      const it = db.list.find((x) => x.symbol === sym);
      if (it && rows[sym].meta?.name && it.name !== rows[sym].meta.name) { it.name = rows[sym].meta.name; save(); }
    } catch (e) { rows[sym] = { error: e.message }; }
  }

  async function refreshWatch() {
    const held = hold.positions.map((p) => p.yahoo).filter((y) => y && !db.list.some((x) => x.symbol === y));
    await Promise.all([...db.list.map((it) => it.symbol), ...held].map(loadRow));
    renderWatch();
    if (current) renderQuote();
  }

  $("#watchlist").addEventListener("click", (e) => {
    const li = e.target.closest(".wrow");
    if (!li) return;
    const sym = li.dataset.sym;
    if (e.target.closest(".rm")) {
      db.list = db.list.filter((x) => x.symbol !== sym);
      if (db.selected === sym) db.selected = db.list[0]?.symbol;
      save(); renderWatch(); loadMain(); loadNews();
      return;
    }
    if (editing) return;
    select(sym);
  });
  $("#watchlist").addEventListener("keydown", (e) => {
    const li = e.target.closest(".wrow");
    if (!li) return;
    if (e.key === "Enter") select(li.dataset.sym);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = e.key === "ArrowDown" ? li.nextElementSibling : li.previousElementSibling;
      if (next) { next.focus(); select(next.dataset.sym); }
    }
  });
  $("#editBtn").onclick = () => { editing = !editing; renderWatch(); };

  // drag to reorder while editing
  let dragSym = null;
  $("#watchlist").addEventListener("dragstart", (e) => { dragSym = e.target.closest(".wrow")?.dataset.sym; });
  $("#watchlist").addEventListener("dragover", (e) => {
    const li = e.target.closest(".wrow");
    if (!dragSym || !li) return;
    e.preventDefault();
    document.querySelectorAll(".drag-over").forEach((x) => x.classList.remove("drag-over"));
    li.classList.add("drag-over");
  });
  $("#watchlist").addEventListener("drop", (e) => {
    const li = e.target.closest(".wrow");
    if (!dragSym || !li) return;
    e.preventDefault();
    const from = db.list.findIndex((x) => x.symbol === dragSym);
    const [it] = db.list.splice(from, 1);
    db.list.splice(db.list.findIndex((x) => x.symbol === li.dataset.sym), 0, it);
    dragSym = null; save(); renderWatch();
  });
  $("#watchlist").addEventListener("dragend", () => { dragSym = null; renderWatch(); });

  $("#leftPane").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-pane]");
    if (!b || b.dataset.pane === db.leftPane) return;
    db.leftPane = b.dataset.pane; save(); renderWatch();
  });

  function select(sym) {
    if (sym === db.selected) return;
    db.selected = sym; save();
    renderWatch(); loadMain();
    if (db.newsScope === "one") loadNews();
  }

  // ---------- main quote + chart ----------
  let mainReq = 0;
  async function loadMain() {
    const sym = db.selected, req = ++mainReq;
    document.querySelectorAll("#ranges a").forEach((a) => a.classList.toggle("active", a.dataset.range === db.range));
    if (!sym) { current = null; renderQuote(); drawChart(); return; }
    if (!current || current.meta?.symbol !== sym) chartMsg("Loading…");
    try {
      const data = await api(`chart?symbol=${encodeURIComponent(sym)}&range=${db.range}`);
      if (req !== mainReq) return;
      current = data;
    } catch (e) {
      if (req !== mainReq) return;
      current = { meta: { symbol: sym, name: db.list.find((x) => x.symbol === sym)?.name }, points: [], error: e.message };
    }
    renderQuote(); drawChart();
  }

  // ---------- pin a chart to the homepage glass ----------
  const PIN_MAX = 3;
  function isPinned(sym) { return db.pinned.some((p) => p.symbol === sym); }
  function togglePin(sym) {
    if (isPinned(sym)) db.pinned = db.pinned.filter((p) => p.symbol !== sym);
    else {
      const name = current?.meta?.name || db.list.find((x) => x.symbol === sym)?.name || sym;
      db.pinned.push({ symbol: sym, name, range: db.range });
      if (db.pinned.length > PIN_MAX) db.pinned.shift(); // keep the newest few
    }
    save(); renderQuote();
  }
  // The homepage can pick the ticker to show (clicking a pinned chart on the glass).
  addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue) return;
    let n; try { n = JSON.parse(e.newValue); } catch { return; }
    if (Array.isArray(n.pinned)) db.pinned = n.pinned;
    if (n.selected && n.selected !== db.selected && db.list.some((x) => x.symbol === n.selected)) select(n.selected);
    else renderQuote();
  });
  document.addEventListener("click", (e) => { if (e.target.closest("#pinBtn") && current?.meta?.symbol) togglePin(current.meta.symbol); });

  function renderQuote() {
    const q = $("#quote"), st = $("#stats");
    if (!current) { q.innerHTML = ""; st.innerHTML = ""; return; }
    const m = current.meta, cur = m.currency;
    const day = rows[m.symbol]?.meta || m;
    const today = change(day.price, day.prevClose, cur);
    const first = current.points[0]?.[1];
    const over = change(m.price, db.range === "1d" ? m.prevClose : first, cur);
    const when = m.marketTime ? new Date(m.marketTime * 1000).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
    q.innerHTML = `
      <div class="id"><h2>${esc(m.name || m.symbol)}</h2>
        <div class="meta">${[m.symbol, m.exchange, cur === "GBp" ? "GBP" : cur, m.type === "ETF" ? "ETF" : ""].filter(Boolean).map(esc).join(" · ")}</div></div>
      <button class="pin" id="pinBtn" type="button" aria-pressed="${isPinned(m.symbol)}" title="Show this chart as a hologram on the homepage window">${isPinned(m.symbol) ? "Pinned to glass" : "Pin to glass"}</button>
      <div class="price">${m.price != null ? money(m.price, cur) : "—"}</div>
      <div class="moves">
        <span><b>Today</b><span class="${today.cls}">${today.text}</span></span>
        ${db.range !== "1d" ? `<span><b>${RANGE_LABEL[db.range]}</b><span class="${over.cls}">${over.text}</span></span>` : ""}
        <span><b>${m.state === "open" ? '<i class="state open"></i>Open' : '<i class="state"></i>Closed'}</b>${esc(when)}</span>
      </div>`;
    const bar = (lo, hi, v) => (lo != null && hi != null && v != null && hi > lo) ? `<div class="range"><i style="left:${((v - lo) / (hi - lo)) * 100}%"></i></div>` : "";
    st.innerHTML = `
      <div class="card"><div class="label">Day range</div><div class="value">${m.dayLow != null ? plain(m.dayLow, cur) + " – " + plain(m.dayHigh, cur) : "—"}</div>${bar(m.dayLow, m.dayHigh, m.price)}</div>
      <div class="card"><div class="label">52-week range</div><div class="value">${m.yearLow != null ? plain(m.yearLow, cur) + " – " + plain(m.yearHigh, cur) : "—"}</div>${bar(m.yearLow, m.yearHigh, m.price)}</div>
      <div class="card"><div class="label">Previous close</div><div class="value">${money(day.prevClose, cur)}</div></div>
      <div class="card"><div class="label">Volume</div><div class="value">${compact(m.volume)}</div></div>`;
    renderDca();
  }

  // ---------- average down (DCA) for a holding at a loss ----------
  const dcaIn = {}; // per symbol: what was typed, kept while the page is open
  function heldPosition(sym) {
    const ps = (hold.positions || []).filter((p) => p.yahoo === sym && p.qty > 0);
    if (!ps.length) return null;
    const qty = ps.reduce((a, p) => a + p.qty, 0);
    const cost = ps.every((p) => p.cost != null) ? ps.reduce((a, p) => a + p.cost, 0)
      : ps.every((p) => p.costPrice != null) ? ps.reduce((a, p) => a + p.costPrice * p.qty, 0) : null;
    const price = livePrice(ps[0]) ?? ps[0].price;
    if (cost == null || price == null) return null;
    return { qty, avg: cost / qty, price, currency: ps[0].currency };
  }
  const num = (v) => { const n = parseFloat(String(v).replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : null; };
  const fix2 = (v) => (Math.round(v * 100) / 100).toFixed(2);

  function renderDca() {
    const box = $("#dca"), detail = box.closest(".detail");
    const sym = current?.meta?.symbol;
    const h = sym && heldPosition(sym);
    const under = h && h.price < h.avg;
    box.hidden = !under;
    detail.classList.toggle("has-dca", !!under);
    if (!under) { box.innerHTML = ""; box.dataset.sym = ""; return; }
    if (box.contains(document.activeElement) && box.dataset.sym === sym) return dcaOut(); // don't wipe what's being typed
    const st = dcaIn[sym] || (dcaIn[sym] = { target: fix2((h.price + h.avg) / 2), buyAt: fix2(h.price), extra: "" });
    const c = h.currency, loss = (h.price - h.avg) * h.qty, back = (h.avg / h.price - 1) * 100;
    box.dataset.sym = sym;
    box.innerHTML = `
      <div class="dca-head"><span class="label">Average down</span>
        <span>${(+h.qty).toLocaleString("en-GB")} at ${money(h.avg, c)} avg · now ${money(h.price, c)} · <span class="down">${signed(loss, c)} (${((h.price / h.avg - 1) * 100).toFixed(1).replace("-", "−")}%)</span> · even again at +${back.toFixed(1)}%</span></div>
      <div class="dca-row">To be even if it gets back to <input name="target" value="${esc(st.target)}" inputmode="decimal" aria-label="Target price">
        buying at <input name="buyAt" value="${esc(st.buyAt)}" inputmode="decimal" aria-label="Price you'd buy at">
        <output id="dcaA"></output></div>
      <div class="dca-row">Or buy <input name="extra" value="${esc(st.extra)}" inputmode="numeric" placeholder="n" aria-label="Shares to buy" class="short"> more at that price
        <output id="dcaB"></output></div>
      <p class="dca-note">Uses IBKR's cost basis, before commissions${c !== "GBP" ? ` and in ${esc(c)}, so currency moves aren't included` : ""}.</p>`;
    dcaOut();
  }
  function dcaOut() {
    const box = $("#dca"), sym = box.dataset.sym, h = heldPosition(sym);
    if (!h) return;
    const st = dcaIn[sym], c = h.currency;
    const target = num(st.target), buyAt = num(st.buyAt), extra = num(st.extra);
    const r = DCA.sharesToReach({ qty: h.qty, avg: h.avg, buyAt, target });
    $("#dcaA").innerHTML =
      r.kind === "ok" ? `→ buy <b>${r.shares}</b> more${Math.abs(r.exact - r.shares) > 1e-6 ? ` <span class="sub">(${r.exact.toFixed(2)} exactly)</span>` : ""} for <b>${money(r.spend, c)}</b>. New average ${money(r.newAvg, c)}.`
      : r.kind === "already" ? "→ you're even at that price without buying more."
      : r.kind === "impossible" ? "→ not possible: the target has to be above the price you buy at."
      : "";
    const a = extra ? DCA.afterBuying({ qty: h.qty, avg: h.avg, buyAt, extra }) : null;
    $("#dcaB").innerHTML = a && buyAt
      ? `→ new average <b>${money(a.newAvg, c)}</b> for ${money(a.spend, c)}; even again at ${a.newAvg > h.price ? "+" : ""}${((a.newAvg / h.price - 1) * 100).toFixed(1)}% from now.`
      : "";
  }
  $("#dca").addEventListener("input", (e) => {
    const sym = $("#dca").dataset.sym;
    if (!sym || !e.target.name) return;
    dcaIn[sym][e.target.name] = e.target.value;
    dcaOut();
  });

  function chartMsg(text) {
    $("#chart").innerHTML = `<div class="msg">${esc(text)}</div>`;
  }

  function niceTicks(lo, hi, n = 5) {
    const span = hi - lo || Math.abs(hi) || 1;
    const raw = span / n, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => span / s <= n) || 10 * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }

  function timeLabel(t, rng, tz) {
    const d = new Date(t * 1000), o = { timeZone: tz || undefined };
    if (rng === "1d") return d.toLocaleTimeString("en-GB", { ...o, hour: "2-digit", minute: "2-digit" });
    if (rng === "5d") return d.toLocaleDateString("en-GB", { ...o, weekday: "short" });
    if (rng === "5y") return d.toLocaleDateString("en-GB", { ...o, year: "numeric" });
    if (rng === "1mo") return d.toLocaleDateString("en-GB", { ...o, day: "numeric", month: "short" });
    return d.toLocaleDateString("en-GB", { ...o, month: "short" });
  }

  function drawChart() {
    const box = $("#chart");
    if (!current) { chartMsg("Add a ticker to see its chart."); return; }
    if (current.error) { chartMsg(`Couldn't load ${current.meta.symbol}: ${current.error}`); return; }
    const pts = current.points, m = current.meta, cur = m.currency;
    if (pts.length < 2) { chartMsg("No prices for this range yet."); return; }
    const W = box.clientWidth || 700, H = box.clientHeight || 330;
    const pad = { l: 4, r: 56, t: 10, b: 24 };
    const ys = pts.map((p) => p[1]);
    const base = db.range === "1d" ? m.prevClose : null;
    let lo = Math.min(...ys, base ?? Infinity), hi = Math.max(...ys, base ?? -Infinity);
    const padY = (hi - lo) * 0.08 || hi * 0.01 || 1;
    lo -= padY; hi += padY;
    const ticks = niceTicks(lo, hi, 5);
    const x = (i) => pad.l + (i / (pts.length - 1)) * (W - pad.l - pad.r);
    const y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");

    // x labels: about one per 110px, skipping repeats (e.g. same month twice)
    const want = Math.max(2, Math.floor((W - pad.r) / 110));
    const xl = []; let last = "";
    for (let k = 0; k <= want; k++) {
      const i = Math.round((k / want) * (pts.length - 1));
      const lab = timeLabel(pts[i][0], db.range, m.timezone);
      if (lab !== last) { xl.push([i, lab]); last = lab; }
    }
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m.symbol)} price over ${esc(RANGE_LABEL[db.range])}">
      <g class="grid">${ticks.map((v) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/>`).join("")}</g>
      <g class="axis">${ticks.map((v) => `<text x="${W - pad.r + 8}" y="${y(v) + 3.5}">${plain(v, cur)}</text>`).join("")}
        ${xl.map(([i, lab]) => `<text x="${Math.min(Math.max(x(i), 14), W - pad.r - 14)}" y="${H - 6}" text-anchor="middle">${esc(lab)}</text>`).join("")}</g>
      ${base != null ? `<line class="base" x1="${pad.l}" x2="${W - pad.r}" y1="${y(base)}" y2="${y(base)}"/><text class="axis" x="${pad.l + 2}" y="${y(base) - 5}" fill="#86837b" font-size="10.5">Previous close</text>` : ""}
      <path class="line" d="${d}"/>
      <g class="hover" visibility="hidden"><line class="cross" y1="${pad.t}" y2="${H - pad.b}"/><circle class="dot" r="4.5"/></g>
      <rect class="hit" x="0" y="0" width="${W - pad.r}" height="${H}" fill="transparent"/>
    </svg><div class="tip" hidden></div>`;

    const svg = box.querySelector("svg"), hov = svg.querySelector(".hover"), tip = box.querySelector(".tip");
    const move = (clientX) => {
      const r = svg.getBoundingClientRect();
      const px = ((clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(pts.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (pts.length - 1))));
      const [t, v] = pts[i];
      hov.setAttribute("visibility", "visible");
      hov.querySelector(".cross").setAttribute("x1", x(i)); hov.querySelector(".cross").setAttribute("x2", x(i));
      hov.querySelector(".dot").setAttribute("cx", x(i)); hov.querySelector(".dot").setAttribute("cy", y(v));
      const dt = new Date(t * 1000);
      const when = ["1d", "5d"].includes(db.range)
        ? dt.toLocaleString("en-GB", { timeZone: m.timezone, weekday: "short", hour: "2-digit", minute: "2-digit" })
        : dt.toLocaleDateString("en-GB", { timeZone: m.timezone, day: "numeric", month: "short", year: "numeric" });
      const vsStart = change(v, db.range === "1d" ? m.prevClose : pts[0][1], cur);
      tip.innerHTML = `${money(v, cur)}<small>${esc(when)}</small><small class="${vsStart.cls}">${vsStart.pct}</small>`;
      tip.hidden = false;
      const sx = (x(i) / W) * r.width;
      tip.style.left = Math.min(Math.max(sx - tip.offsetWidth / 2, 0), r.width - tip.offsetWidth) + "px";
      tip.style.top = Math.max((y(v) / H) * r.height - 38, 0) + "px";
    };
    svg.addEventListener("pointermove", (e) => move(e.clientX));
    svg.addEventListener("pointerleave", () => { hov.setAttribute("visibility", "hidden"); tip.hidden = true; });
  }
  let lastW = 0;
  new ResizeObserver(([e]) => {
    const w = Math.round(e.contentRect.width);
    if (w === lastW) return;
    lastW = w; clearTimeout(drawChart.t); drawChart.t = setTimeout(drawChart, 80);
  }).observe($("#chart"));

  $("#ranges").addEventListener("click", (e) => {
    const a = e.target.closest("a[data-range]");
    if (!a) return;
    e.preventDefault();
    db.range = a.dataset.range; save(); loadMain();
  });

  // ---------- news ----------
  let newsReq = 0;
  async function loadNews() {
    const req = ++newsReq;
    $("#scopeOne").textContent = db.selected || "—";
    document.querySelectorAll("#newsScope button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.scope === db.newsScope));
    const all = [...db.list];
    for (const p of hold.positions) if (p.yahoo && !all.some((x) => x.symbol === p.yahoo)) all.push({ symbol: p.yahoo, name: p.description || "" });
    const picked = db.newsScope === "all" ? all : (all.filter((x) => x.symbol === db.selected).length ? all.filter((x) => x.symbol === db.selected) : [{ symbol: db.selected, name: "" }]);
    const syms = picked.map((x) => x.symbol);
    const names = picked.map((x) => "&name=" + encodeURIComponent(rows[x.symbol]?.meta?.name || x.name || "")).join("");
    const ol = $("#newsList");
    if (!syms.length) { ol.innerHTML = `<li class="empty">No tickers yet.</li>`; return; }
    ol.innerHTML = `<li class="empty">Loading headlines…</li>`;
    try {
      const { items } = await api("news?symbols=" + encodeURIComponent(syms.join(",")) + names);
      if (req !== newsReq) return;
      ol.innerHTML = items.length ? items.slice(0, 30).map((n) => `<li class="nrow"><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">
          <div class="t">${esc(n.title)}</div>
          <div class="s">${db.newsScope === "all" ? `<span class="tk">${esc(n.for)}</span>` : ""}<span>${esc(n.publisher)}</span><span>${ago(n.time)}</span></div></a></li>`).join("")
        : `<li class="empty">No recent headlines.</li>`;
    } catch (e) {
      if (req !== newsReq) return;
      ol.innerHTML = `<li class="empty">Couldn't load news: ${esc(e.message)}</li>`;
    }
  }
  $("#newsScope").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-scope]");
    if (!b || b.dataset.scope === db.newsScope) return;
    db.newsScope = b.dataset.scope; save(); loadNews();
  });

  // ---------- add a ticker ----------
  const input = $("#addInput"), sug = $("#suggest");
  let sugItems = [], sugIdx = -1, sugT;
  function showSuggest() {
    if (!sugItems.length) { sug.hidden = true; return; }
    sug.innerHTML = sugItems.map((s, i) => s.msg
      ? `<li class="msg">${esc(s.msg)}</li>`
      : `<li data-i="${i}" aria-selected="${i === sugIdx}"><span class="sym">${esc(s.symbol)}</span><span class="nm">${esc(s.name)}</span><span class="ex">${esc(s.exchange)}${s.type === "ETF" ? " · ETF" : ""}</span></li>`).join("");
    sug.hidden = false;
  }
  input.addEventListener("input", () => {
    clearTimeout(sugT);
    const q = input.value.trim();
    if (!q) { sugItems = []; showSuggest(); return; }
    sugT = setTimeout(async () => {
      try {
        const { items } = await api("search?q=" + encodeURIComponent(q));
        if (input.value.trim() !== q) return;
        sugItems = items.length ? items : [{ msg: `Nothing found. Press Enter to add “${q.toUpperCase()}” anyway.` }];
      } catch (e) { sugItems = [{ msg: "Search unavailable. Press Enter to add the ticker as typed." }]; }
      sugIdx = sugItems[0]?.msg ? -1 : 0;
      showSuggest();
    }, 220);
  });
  input.addEventListener("keydown", (e) => {
    const real = sugItems.filter((s) => !s.msg).length;
    if (e.key === "ArrowDown" && real) { e.preventDefault(); sugIdx = (sugIdx + 1) % real; showSuggest(); }
    if (e.key === "ArrowUp" && real) { e.preventDefault(); sugIdx = (sugIdx - 1 + real) % real; showSuggest(); }
    if (e.key === "Escape") { sugItems = []; showSuggest(); input.blur(); }
  });
  sug.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (li) { e.preventDefault(); add(sugItems[+li.dataset.i]); }
  });
  input.addEventListener("blur", () => setTimeout(() => { sug.hidden = true; }, 150));
  $("#addForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const pick = sugItems[sugIdx];
    if (pick && !pick.msg) add(pick);
    else if (input.value.trim()) add({ symbol: input.value.trim().toUpperCase() });
  });
  async function add(it) {
    input.value = ""; sugItems = []; showSuggest();
    if (!db.list.some((x) => x.symbol === it.symbol)) {
      db.list.push({ symbol: it.symbol, name: it.name || "" });
      save(); renderWatch();
      await loadRow(it.symbol);
    }
    db.selected = it.symbol; save();
    renderWatch(); loadMain(); loadNews();
  }

  // ---------- IBKR holdings ----------
  // London lines come back from Yahoo in pence while IBKR reports pounds; norm() lines them up.
  function livePrice(p) {
    const m = p.yahoo && rows[p.yahoo]?.meta;
    if (!m || m.price == null) return null;
    const yc = m.currency === "GBp" || m.currency === "GBX" ? "GBP" : m.currency;
    return yc === p.currency ? norm(m.price, m.currency) : null;
  }
  function holdingView(p) {
    const lp = livePrice(p);
    const value = lp != null ? p.qty * lp : p.value;
    const pnl = p.cost != null && value != null ? value - p.cost : p.pnl;
    return { value, pnl, pct: p.cost ? (pnl / Math.abs(p.cost)) * 100 : null, live: lp != null };
  }
  function baseCurrency() {
    const one = hold.positions.find((p) => p.fx === 1);
    return one ? one.currency : "GBP"; // guess when no position is in the base currency
  }
  const signed = (v, cur) => (v > 0 ? "+" : v < 0 ? "−" : "") + money(Math.abs(v), cur);
  const cls = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");

  function renderHoldings() {
    const box = $("#holdings");
    if (db.leftPane !== "hold") return;
    const ps = hold.positions || [];
    if (!ps.length) {
      box.innerHTML = `<div class="hold-empty">${hold.loading ? "Loading…" : hold.configured
        ? `No open positions in the last report.${hold.error ? `<br><span class="down">${esc(hold.error)}</span>` : ""}<br><button type="button" data-act="sync">Sync now</button>`
        : `Bring in your Interactive Brokers positions. Read-only: it can't trade or move money.<br><button type="button" data-act="setup">Set up</button>`}</div>`;
      return;
    }
    const base = baseCurrency();
    let total = 0, cost = 0, pl = 0, allCost = true;
    const views = ps.map((p) => {
      const v = holdingView(p);
      const fx = p.fx ?? 1;
      if (v.value != null) total += v.value * fx;
      if (v.pnl != null) pl += v.pnl * fx;
      if (p.cost != null) cost += p.cost * fx; else allCost = false;
      return [p, v];
    }).sort((a, b) => ((b[1].value ?? 0) * (b[0].fx ?? 1)) - ((a[1].value ?? 0) * (a[0].fx ?? 1)));
    const plPct = allCost && cost ? ` (${pl >= 0 ? "+" : "−"}${Math.abs((pl / cost) * 100).toFixed(2)}%)` : "";
    box.innerHTML = `
      <div class="hold-sum"><div class="label">Value · ${esc(base)}</div>
        <div class="total">${money(total, base, 0)}</div>
        <div class="pl ${cls(pl)}" title="Unrealised, against IBKR's cost basis">${signed(pl, base)}${plPct} unrealised</div></div>
      <ol class="list" style="border-top:0">${views.map(([p, v]) => {
        const chart = !!p.yahoo;
        return `<li class="hrow${chart ? "" : " nochart"}" ${chart ? `data-sym="${esc(p.yahoo)}" tabindex="0"` : ""} aria-current="${chart && p.yahoo === db.selected}">
          <div><div class="sym nm-1">${esc(p.yahoo || (p.description || p.symbol))}</div><div class="nm">${(+p.qty).toLocaleString("en-GB")} ${
            p.yahoo ? `× ${v.live ? "" : "~"}${esc(money(v.value != null && p.qty ? v.value / p.qty : p.price, p.currency))}`
                    : esc(({ OPT: "option", FUT: "future", CASH: "cash", BOND: "bond", WAR: "warrant" })[(p.asset || "").toUpperCase()] || (p.asset || "").toLowerCase())}</div></div>
          <div><div class="px">${money(v.value, p.currency, Math.abs(v.value) >= 1000 ? 0 : 2)}</div>
            <div class="chg ${cls(v.pnl)}">${v.pct != null ? (v.pct >= 0 ? "+" : "−") + Math.abs(v.pct).toFixed(1) + "%" : "—"}</div></div></li>`;
      }).join("")}</ol>
      <div class="hold-foot"><span>IBKR${hold.accounts?.length ? " · " + hold.accounts.map(esc).join(", ") : ""} · ${hold.fetchedAt ? (hold.source === "upload" ? "file loaded " : "synced ") + ago(hold.fetchedAt) : ""}</span>
        <span class="grow"></span>${hold.configured ? `<button class="link" type="button" data-act="sync">${hold.syncing ? "Syncing…" : "Sync"}</button>` : ""}<button class="link" type="button" data-act="setup">Set up</button>
        ${hold.error ? `<span class="err">${esc(hold.error)}</span>` : ""}</div>`;
  }

  async function loadHoldings() {
    try {
      hold = await (await fetch("/api/stocks/ibkr")).json();
    } catch { hold = { positions: [], error: "local server unavailable" }; }
    hold.positions = hold.positions || [];
    renderWatch(); renderDca();
    const stale = !hold.fetchedAt || Date.now() / 1000 - hold.fetchedAt > 12 * 3600;
    if (hold.configured && stale) syncHoldings();
    else refreshWatch();
  }
  async function syncHoldings() {
    if (hold.syncing) return;
    hold.syncing = true; renderWatch();
    const out = await post("ibkr/sync", "{}");
    hold = Object.assign({ positions: [] }, out, { syncing: false });
    renderWatch(); refreshWatch();
    return out;
  }

  $("#holdings").addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "sync") return syncHoldings();
    if (act === "setup") return openSetup();
    const li = e.target.closest(".hrow[data-sym]");
    if (li) select(li.dataset.sym);
  });
  $("#holdings").addEventListener("keydown", (e) => {
    const li = e.target.closest(".hrow[data-sym]");
    if (li && e.key === "Enter") select(li.dataset.sym);
  });

  const dlg = $("#ibkrDialog"), msg = $("#ibkrMsg");
  function say(text, err) { msg.textContent = text || ""; msg.classList.toggle("err", !!err); }
  function openSetup() {
    say(hold.configured ? "A token is saved. Enter a new one to replace it." : "");
    $("#ibkrClear").hidden = !hold.configured;
    dlg.showModal();
  }
  $("#ibkrForm").addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "save") return;
    e.preventDefault();
    const f = e.target;
    say("Saving…");
    const out = await post("ibkr/config", JSON.stringify({ token: f.token.value.trim(), queryId: f.queryId.value.trim() }));
    if (out.error) return say(out.error, true);
    f.token.value = "";
    hold = Object.assign({ positions: [] }, out);
    say("Saved. Asking IBKR for the report (can take up to a minute)…");
    const res = await syncHoldings();
    if (res?.error) return say(res.error, true);
    say(`Done: ${hold.positions.length} positions.`);
    db.leftPane = "hold"; save(); renderWatch();
    setTimeout(() => dlg.close(), 900);
  });
  $("#ibkrClear").onclick = async () => {
    const out = await post("ibkr/config", "{}");
    hold = Object.assign({ positions: [] }, out);
    $("#ibkrClear").hidden = true;
    say("Token removed from this Mac. The last positions stay until you load new ones.");
    renderWatch();
  };
  $("#ibkrFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    say("Reading " + file.name + "…");
    const out = await post("ibkr/upload", await file.text(), "text/plain");
    if (out.error) return say(out.error, true);
    hold = Object.assign({ positions: [] }, out);
    say(`Loaded ${hold.positions.length} positions from ${file.name}.`);
    db.leftPane = "hold"; save(); renderWatch(); refreshWatch();
    setTimeout(() => dlg.close(), 900);
  });

  // ---------- framed inside the 3D homepage ----------
  $("#homeLink").onclick = (e) => {
    if (window.top === window) return;
    e.preventDefault();
    window.parent.postMessage({ type: "dash:home" }, "*");
  };
  addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    try { Object.assign(db, JSON.parse(e.newValue)); } catch { return; }
    refreshWatch(); loadMain(); loadNews();
  });

  // ---------- start + keep fresh ----------
  renderWatch(); loadMain(); loadNews(); loadHoldings();
  setInterval(() => {
    if (document.hidden) return;
    refreshWatch();
    if (["1d", "5d"].includes(db.range)) loadMain();
  }, 60_000);
  setInterval(() => { if (!document.hidden) loadNews(); }, 10 * 60_000);
})();
