// Forge: the page. Rules live in core.js; this file draws the arena, runs the
// workbench and saves to localStorage ("dash.forge").
// Light by design: one 2D canvas drawn at most 30 times a second, nothing runs
// while the tab is hidden, and time away is settled in one step on return.
// The local model is only asked when a weapon is named, never during play.
import * as C from "./core.js";

const KEY = "dash.forge";
const $ = (id) => document.getElementById(id);
const embedded = window.top !== window;

// ---------- state ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v === 1) return Object.assign(C.newState(), s);
  } catch { /* start fresh */ }
  return C.newState();
}
const s = load();
let st = C.stats(s);
function save() {
  s.seen = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}
const restat = () => { st = C.stats(s); refresh(); };

// ---------- numbers ----------
const UNITS = ["", "k", "M", "B", "T", "Qa", "Qi"];
function fmt(n) {
  if (!isFinite(n)) return "∞";
  if (n < 1000) return n < 10 && n % 1 ? n.toFixed(1) : String(Math.floor(n));
  const e = Math.min(UNITS.length - 1, Math.floor(Math.log10(n) / 3));
  if (e === UNITS.length - 1 && n >= 1e21) return n.toExponential(2).replace("+", "");
  const v = n / Math.pow(1000, e);
  return (v < 100 ? v.toFixed(v < 10 ? 2 : 1) : Math.floor(v)) + UNITS[e];
}
const pct = (x) => Math.round(x * 100) + "%";
function dur(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

// ---------- fight ----------
let fight = null, pauseT = 0, view = [];   // view: drawn foes, matched to fight.foes by object
function startWave() {
  fight = C.newFight(s.wave);
  view = fight.foes.map((foe, i) => ({ foe, x: null, i, flash: 0, bob: Math.random() * 6 }));
  $("wave").textContent = s.wave;
}
function onWon() {
  if (s.push) { s.wave++; if (s.wave > s.best) s.best = s.wave; }
  banner(s.push ? `Wave ${s.wave - 1} cleared` : `Wave ${s.wave} cleared. Holding here.`);
  pauseT = 1.1; fight = null;
}
function onLost() {
  const n = s.wave;
  s.wave = Math.max(1, n - 1); s.push = false; $("push").checked = false;
  banner(`Stalled at wave ${n}. Upgrade or rebuild, then advance.`, true);
  pauseT = 1.6; fight = null;
}

// ---------- canvas ----------
const cv = $("arena"), cx = cv.getContext("2d");
let W = 0, H = 0, dpr = 1;
new ResizeObserver(() => {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  draw(0);
}).observe(cv);

const COL = { panel: "#f4f3ef", hi: "#fbfaf7", line: "#d3d0c8", groove: "#dcd9d2", fg: "#262626", muted: "#86837b", accent: "#e2561c", dark: "#3b3a37", alu: "#c4c2bb", ok: "#3f8a4f" };
const HEAD_LEN = { blade: 5.6, barrel: 4.6, point: 5.4, weight: 4.6 };
const GRIP_LEN = { standard: 2.6, long: 3.6, servo: 2.6, damped: 2.8 };
const CORE_W = 2.4;

const GROUND = 0.68;
let swing = 0, swingDur = 0.15, floaters = [], puffs = [], tracer = 0, t0 = 0;

function rr(x, y, w, h, r) { cx.beginPath(); cx.roundRect(x, y, w, h, r); }
function dots(x, y, w, h, gap, r, col) {
  cx.fillStyle = col;
  for (let yy = y + gap / 2; yy < y + h; yy += gap) for (let xx = x + gap / 2; xx < x + w; xx += gap) { cx.beginPath(); cx.arc(xx, yy, r, 0, 7); cx.fill(); }
}

// The weapon, drawn pointing right from the butt of the grip at (0,0). u = one module unit.
function drawWeapon(u, fit) {
  const gl = GRIP_LEN[fit.grip], x1 = gl * u, x2 = x1 + CORE_W * u;
  cx.lineWidth = Math.max(1, u * 0.05);
  // grip
  rr(0, -0.45 * u, gl * u, 0.9 * u, 0.22 * u); cx.fillStyle = COL.dark; cx.fill();
  if (fit.grip === "damped") { cx.fillStyle = "#55534e"; for (let i = 0; i < 5; i++) cx.fillRect((0.35 + i * 0.48) * u, -0.45 * u, 0.22 * u, 0.9 * u); }
  else { cx.strokeStyle = "#55534e"; for (let i = 1; i < gl * 2.2; i++) { const x = (0.3 + i * 0.42) * u; if (x > (gl - 0.3) * u) break; cx.beginPath(); cx.moveTo(x, -0.3 * u); cx.lineTo(x, 0.3 * u); cx.stroke(); } }
  if (fit.grip === "servo") { cx.fillStyle = COL.accent; cx.beginPath(); cx.arc((gl - 0.55) * u, -0.45 * u, 0.16 * u, Math.PI, 0); cx.fill(); }
  if (fit.grip === "long") { cx.fillStyle = COL.alu; cx.fillRect(0, -0.12 * u, 0.25 * u, 0.24 * u); }

  // head (behind the core's front edge)
  const hx = x2 - 0.1 * u;
  cx.strokeStyle = "#a9a69e";
  switch (fit.head) {
    case "blade":
      cx.beginPath(); cx.moveTo(hx, -0.5 * u); cx.lineTo(hx + 5 * u, -0.32 * u); cx.lineTo(hx + 5.7 * u, 0); cx.lineTo(hx + 5 * u, 0.32 * u); cx.lineTo(hx, 0.5 * u); cx.closePath();
      cx.fillStyle = "#ecebe6"; cx.fill(); cx.stroke();
      cx.strokeStyle = COL.line; cx.beginPath(); cx.moveTo(hx + 0.4 * u, 0); cx.lineTo(hx + 4.9 * u, 0); cx.stroke();
      break;
    case "barrel":
      rr(hx, -0.46 * u, 4.6 * u, 0.92 * u, 0.12 * u); cx.fillStyle = "#d9d6cf"; cx.fill(); cx.stroke();
      dots(hx + 0.4 * u, -0.3 * u, 3.2 * u, 0.6 * u, 0.3 * u, 0.07 * u, "#a9a69e");
      cx.fillStyle = COL.dark; cx.fillRect(hx + 4.3 * u, -0.52 * u, 0.32 * u, 1.04 * u);
      break;
    case "point":
      cx.fillStyle = COL.alu; cx.fillRect(hx, -0.16 * u, 4.1 * u, 0.32 * u);
      cx.beginPath(); cx.moveTo(hx + 3.9 * u, -0.58 * u); cx.lineTo(hx + 5.5 * u, 0); cx.lineTo(hx + 3.9 * u, 0.58 * u); cx.closePath();
      cx.fillStyle = "#ecebe6"; cx.fill(); cx.strokeStyle = COL.dark; cx.stroke();
      break;
    case "weight":
      cx.fillStyle = COL.alu; cx.fillRect(hx, -0.18 * u, 2.6 * u, 0.36 * u);
      rr(hx + 2.4 * u, -1.35 * u, 2.2 * u, 2.7 * u, 0.18 * u); cx.fillStyle = "#dcd9d2"; cx.fill(); cx.stroke();
      cx.strokeStyle = "#b9b6ae"; for (let i = 1; i < 6; i++) { const y = (-1.35 + i * 0.45) * u; cx.beginPath(); cx.moveTo(hx + 2.6 * u, y); cx.lineTo(hx + 4.4 * u, y); cx.stroke(); }
      cx.fillStyle = COL.accent; cx.fillRect(hx + 4.3 * u, -1.35 * u, 0.12 * u, 2.7 * u);
      break;
  }

  // core: the instrument block
  rr(x1, -0.95 * u, CORE_W * u, 1.9 * u, 0.16 * u); cx.fillStyle = COL.hi; cx.fill(); cx.strokeStyle = "#c9c5bc"; cx.stroke();
  const dx = x1 + 1.55 * u, r = 0.5 * u;
  switch (fit.core) {
    case "flywheel":
      dots(x1 + 0.15 * u, -0.75 * u, 0.75 * u, 1.5 * u, 0.25 * u, 0.055 * u, "#b9b6ae");
      cx.fillStyle = COL.groove; cx.beginPath(); cx.arc(dx, 0, r, 0, 7); cx.fill();
      cx.strokeStyle = COL.dark; cx.lineWidth = Math.max(1, u * 0.07); const a = t0 * 3;
      cx.beginPath(); cx.moveTo(dx, 0); cx.lineTo(dx + Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); cx.stroke();
      cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(dx + Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, 0.07 * u, 0, 7); cx.fill();
      break;
    case "capacitor":
      cx.fillStyle = "#cfccc4"; for (let i = 0; i < 3; i++) rr(x1 + (0.35 + i * 0.45) * u, -0.6 * u, 0.2 * u, 1.2 * u, 0.1 * u), cx.fill();
      cx.fillStyle = (Math.floor(t0 * 2) % 2) ? COL.ok : "#6aa877"; cx.beginPath(); cx.arc(x1 + 1.95 * u, -0.55 * u, 0.09 * u, 0, 7); cx.fill();
      break;
    case "prism":
      cx.beginPath(); cx.moveTo(dx - 0.6 * u, 0.5 * u); cx.lineTo(dx, -0.55 * u); cx.lineTo(dx + 0.6 * u, 0.5 * u); cx.closePath();
      cx.fillStyle = "#c9d3d6"; cx.fill(); cx.strokeStyle = "#9fa8ab"; cx.stroke();
      cx.fillStyle = COL.accent; cx.fillRect(x1 + 0.25 * u, -0.7 * u, 0.12 * u, 0.4 * u);
      break;
    case "coil":
      cx.strokeStyle = "#b9b6ae"; for (let i = 0; i < 7; i++) { const y = (-0.7 + i * 0.23) * u; cx.beginPath(); cx.moveTo(x1 + 0.25 * u, y); cx.lineTo(x1 + 2.15 * u, y); cx.stroke(); }
      cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(x1 + 2.05 * u, 0.72 * u, 0.08 * u, 0, 7); cx.fill();
      break;
  }
  cx.lineWidth = 1;
  return gl + CORE_W + HEAD_LEN[fit.head] - 0.1;
}

function drawFoe(v, x, ground, k) {
  const F = C.FOES[v.foe.type], r = F.r * k, bob = Math.sin(t0 * 6 + v.bob) * 1.2 * k;
  cx.save(); cx.translate(x, ground);
  switch (v.foe.type) {
    case "crawler":
      cx.strokeStyle = COL.dark; cx.lineWidth = 2 * k;
      for (const lx of [-0.6, 0.6]) { cx.beginPath(); cx.moveTo(lx * r, -0.4 * r); cx.lineTo(lx * r * 1.2, 0); cx.stroke(); }
      rr(-r, -1.7 * r + bob, 2 * r, 1.4 * r, 0.3 * r); cx.fillStyle = COL.dark; cx.fill();
      cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(-0.45 * r, -1.1 * r + bob, 0.16 * r, 0, 7); cx.fill();
      break;
    case "shell":
      rr(-1.2 * r, -2 * r + bob * 0.5, 2.4 * r, 2 * r, 0.25 * r); cx.fillStyle = "#cfccc4"; cx.fill(); cx.strokeStyle = "#a9a69e"; cx.lineWidth = 1; cx.stroke();
      cx.strokeStyle = "#b3b0a8"; for (let i = 1; i < 5; i++) { const y = -2 * r + i * 0.4 * r + bob * 0.5; cx.beginPath(); cx.moveTo(-0.95 * r, y); cx.lineTo(0.95 * r, y); cx.stroke(); }
      cx.fillStyle = COL.dark; cx.fillRect(-0.9 * r, -1.45 * r + bob * 0.5, 0.6 * r, 0.12 * r);
      break;
    case "mite":
      cx.fillStyle = "#5a5853"; cx.beginPath(); cx.arc(0, -r + bob, r, 0, 7); cx.fill();
      cx.fillStyle = COL.hi; cx.beginPath(); cx.arc(-0.35 * r, -1.2 * r + bob, 0.22 * r, 0, 7); cx.fill();
      break;
    case "warden":
      rr(-1.1 * r, -2.4 * r, 2.2 * r, 2.4 * r, 0.12 * r); cx.fillStyle = "#dcd9d2"; cx.fill(); cx.strokeStyle = "#a9a69e"; cx.stroke();
      dots(-0.95 * r, -2.25 * r, 1.9 * r, 1.1 * r, 0.16 * r, 0.035 * r, "#a9a69e");
      cx.strokeStyle = COL.accent; cx.lineWidth = 0.09 * r; cx.beginPath(); cx.arc(-0.4 * r, -0.75 * r, 0.28 * r, 0, 7); cx.stroke();
      cx.fillStyle = COL.dark; cx.fillRect(-1.1 * r, -0.12 * r, 2.2 * r, 0.12 * r);
      cx.lineWidth = 1;
      break;
  }
  if (v.flash > 0) { cx.globalAlpha = v.flash * 2.5; cx.fillStyle = "#fff"; const h = v.foe.type === "warden" ? 2.4 : 2; cx.fillRect(-1.25 * r, -h * r - 2, 2.5 * r, h * r + 2); cx.globalAlpha = 1; }
  // health: a hairline gauge
  const hw = Math.max(18, 2 * r), top = (v.foe.type === "warden" ? -2.4 : -2.1) * r - 9 * k;
  cx.fillStyle = COL.groove; cx.fillRect(-hw / 2, top, hw, 2);
  cx.fillStyle = v.foe.type === "warden" ? COL.accent : COL.dark; cx.fillRect(-hw / 2, top, hw * Math.max(0, v.foe.hp / v.foe.max), 2);
  cx.restore();
}

function draw(dt) {
  if (!W) return;
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, W, H);
  const k = Math.max(0.8, Math.min(2.4, H / 260));
  const ground = Math.round(H * GROUND);
  // floor: hairline and a faint dot field
  dots(0, ground + 8, W, H - ground - 8, 22, 0.9, "#dedbd4");
  cx.fillStyle = COL.line; cx.fillRect(0, ground, W, 1);

  // timer: a thin bar across the top
  if (fight) {
    const f = Math.max(0, fight.t / C.timeFor(fight.n));
    cx.fillStyle = COL.groove; cx.fillRect(0, 0, W, 3);
    cx.fillStyle = f < 0.25 ? COL.accent : COL.dark; cx.fillRect(0, 0, W * f, 3);
  }
  cx.fillStyle = COL.muted; cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`;
  cx.textBaseline = "top";
  const label = fight ? (C.isBoss(fight.n) ? `WAVE ${fight.n}  ·  WARDEN` : `WAVE ${fight.n}  ·  ${fight.foes.length} LEFT`) : `WAVE ${s.wave}`;
  cx.fillStyle = COL.muted; cx.fillText(label, 16, 16);
  if (fight) { const tt = Math.max(0, fight.t).toFixed(1) + " s"; cx.fillText(tt, W - 16 - cx.measureText(tt).width, 16); }

  // weapon
  const u = Math.min(W * 0.44, 500) / 11;
  const px = Math.max(24, W * 0.04), py = ground - 1.7 * u;
  const melee = s.fit.head !== "barrel";
  const p = swing > 0 ? 1 - swing / swingDur : 1;        // 0..1 through the current blow
  cx.save(); cx.translate(px, py);
  let reach;
  if (s.fit.head === "point") { cx.translate(Math.sin(p * Math.PI) * 1.1 * u, 0); }
  else if (melee) { const raise = s.fit.head === "weight" ? -0.5 : -0.32; cx.rotate(swing > 0 ? raise + (0.1 - raise) * Math.sin(p * Math.PI * 0.5) : raise * 0.6 + Math.sin(t0 * 1.5) * 0.02); }
  else { cx.translate(-Math.sin(p * Math.PI) * 0.35 * u, 0); }
  reach = drawWeapon(u, s.fit);
  if (!melee && tracer > 0) { cx.fillStyle = COL.accent; cx.globalAlpha = tracer * 8; cx.fillRect(reach * u, -0.12 * u, 0.5 * u, 0.24 * u); cx.globalAlpha = 1; }
  cx.restore();

  // foes queue up from just past the weapon's reach
  const front = px + reach * u + 14 * k;
  let x = front;
  for (const v of view) {
    if (v.foe.hp <= 0) continue;
    const r = C.FOES[v.foe.type].r * k;
    const target = x + r * 1.2;
    v.x = v.x == null ? W + 60 + v.i * 40 : v.x + (target - v.x) * Math.min(1, dt * 5);
    x += r * 2.6 + 6 * k;
    v.flash = Math.max(0, v.flash - dt);
  }
  for (let i = view.length - 1; i >= 0; i--) { const v = view[i]; if (v.foe.hp > 0 && v.x < W + 80) drawFoe(v, v.x, ground, k); }
  if (!melee && tracer > 0 && view[0]) { cx.strokeStyle = COL.accent; cx.globalAlpha = tracer * 6; cx.beginPath(); cx.moveTo(px + reach * u, py); cx.lineTo(view.find((v) => v.foe.hp > 0)?.x ?? front, py); cx.stroke(); cx.globalAlpha = 1; }

  // bits and numbers
  for (const q of puffs) { cx.globalAlpha = Math.max(0, q.life / 0.6); cx.fillStyle = q.c; cx.fillRect(q.x, q.y, q.s, q.s); }
  cx.globalAlpha = 1;
  cx.textBaseline = "alphabetic";
  for (const f of floaters) {
    cx.globalAlpha = Math.min(1, f.life * 2);
    cx.fillStyle = f.crit ? COL.accent : f.scrap ? COL.ok : COL.muted;
    cx.font = `${f.crit ? 600 : 500} ${Math.round((f.crit ? 15 : 12) * Math.max(0.9, k))}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    cx.fillText(f.text, f.x, f.y);
  }
  cx.globalAlpha = 1;
}

function fx(dt) {
  swing = Math.max(0, swing - dt); tracer = Math.max(0, tracer - dt);
  for (const f of floaters) { f.life -= dt; f.y -= 28 * dt; }
  floaters = floaters.filter((f) => f.life > 0);
  for (const q of puffs) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 300 * dt; }
  puffs = puffs.filter((q) => q.life > 0);
}

function absorbEvents() {
  if (!fight) return;
  let struck = false;
  for (const e of fight.events) {
    const v = view.find((v) => v.foe === e.foe);
    if (e.k === "hit") {
      if (e.main) struck = true;
      if (v) { v.flash = 0.12; if (e.main && floaters.length < 8) floaters.push({ text: fmt(e.dealt), crit: e.crit, x: v.x - 30 + Math.random() * 50, y: H * GROUND - 90 * Math.min(2, H / 300) - (floaters.length % 4) * 18, life: 0.8 }); }
    } else if (e.k === "kill") {
      s.kills++;
      if (v) {
        for (let i = 0; i < 6 && puffs.length < 60; i++) puffs.push({ x: v.x, y: H * GROUND - 14, vx: (Math.random() - 0.3) * 160, vy: -80 - Math.random() * 120, s: 3 + Math.random() * 3, c: i % 3 ? "#5a5853" : COL.accent, life: 0.6 });
        floaters.push({ text: "+" + fmt(e.scrap), scrap: true, x: v.x - 10, y: H * GROUND - 50 * Math.min(2, H / 300), life: 0.9 });
      }
      s.scrap += e.scrap;
    }
  }
  fight.events.length = 0;
  if (struck) { swingDur = Math.min(0.18, 0.8 / st.rate); swing = swingDur; tracer = 0.06; }
}

// ---------- loop ----------
let raf = 0, last = 0, drawAcc = 0, uiAcc = 0, saveAcc = 0;
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; t0 += dt;
  if (pauseT > 0) { pauseT -= dt; if (pauseT <= 0) startWave(); }
  else if (fight) {
    const r = C.step(fight, st, dt);
    absorbEvents();
    if (r === "won") onWon(); else if (r === "lost") onLost();
  }
  fx(dt);
  drawAcc += dt; uiAcc += dt; saveAcc += dt;
  if (drawAcc >= 1 / 30) { draw(drawAcc); drawAcc = 0; }
  if (uiAcc >= 0.25) { refresh(); uiAcc = 0; }
  if (saveAcc >= 5) { save(); saveAcc = 0; }
}
function run() { if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
function stop() { cancelAnimationFrame(raf); raf = 0; save(); }

function settleAway() {
  const secs = (Date.now() - s.seen) / 1000;
  const res = C.offline(s, secs);
  if (res) {
    const msg = res.waves
      ? `Away ${dur(res.secs)}: wave ${s.wave} cleared ${fmt(res.waves)} times, +${fmt(res.scrap)} scrap.`
      : `Away ${dur(res.secs)}: the weapon could not clear wave ${s.wave}, so nothing was gained.`;
    const el = $("away"); el.textContent = msg; el.hidden = false;
    clearTimeout(settleAway.t); settleAway.t = setTimeout(() => (el.hidden = true), 6000);
  }
  save();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stop();
  else { settleAway(); refresh(); startWave(); run(); }
});
addEventListener("pagehide", save);

// ---------- input ----------
function strikeTap() {
  if (!fight) return;
  C.tap(fight, st);
  absorbEvents();
  if (!fight.foes.length) onWon();
}
cv.addEventListener("pointerdown", (e) => { e.preventDefault(); strikeTap(); });
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  if (e.key === " " && !e.repeat) { e.preventDefault(); strikeTap(); }
  else if (e.key === "1") upgrade("head");
  else if (e.key === "2") upgrade("core");
  else if (e.key === "3") upgrade("grip");
  else if (e.key === "p" || e.key === "P") { setPush(!s.push); }
  else if (e.key === "Escape" && embedded) window.parent.postMessage({ type: "dash:home" }, location.origin);
});
$("back").addEventListener("click", (e) => { if (embedded) { e.preventDefault(); window.parent.postMessage({ type: "dash:home" }, location.origin); } });
$("push").addEventListener("change", (e) => setPush(e.target.checked));
function setPush(on) { s.push = on; $("push").checked = on; if (on) $("banner").hidden = true; }

// ---------- workbench ----------
const SLOT_NAMES = { head: "Head", core: "Core", grip: "Grip" };
const refs = {};
function build() {
  const box = $("slots"); box.replaceChildren();
  for (const slot of ["head", "core", "grip"]) {
    const sec = document.createElement("section"); sec.className = "slot";
    sec.innerHTML = `<div class="slot-head"><h3>${SLOT_NAMES[slot]}</h3><span class="cur"></span><span class="lvl"></span><button class="btn go" type="button"></button></div><p class="note"></p><div class="mods" role="radiogroup" aria-label="${SLOT_NAMES[slot]} module"></div>`;
    const up = sec.querySelector(".btn");
    up.title = `Upgrade (${["head", "core", "grip"].indexOf(slot) + 1})`;
    up.addEventListener("click", () => upgrade(slot));
    const mods = sec.querySelector(".mods"), btns = {};
    for (const [id, m] of Object.entries(C.MODULES[slot])) {
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "radio");
      b.addEventListener("click", () => pick(slot, id));
      mods.append(b); btns[id] = b;
    }
    box.append(sec);
    refs[slot] = { cur: sec.querySelector(".cur"), lvl: sec.querySelector(".lvl"), up, note: sec.querySelector(".note"), btns };
  }
  refresh(true);
}

function upgrade(slot) {
  const c = C.cost(slot, s.lvl[slot]);
  if (s.scrap < c) return;
  s.scrap -= c; s.lvl[slot]++;
  setPush(true); restat();
}
function pick(slot, id) {
  const m = C.MODULES[slot][id];
  if (!s.owned.includes(id)) {
    if (s.scrap < m.unlock) return;
    s.scrap -= m.unlock; s.owned.push(id);
  }
  if (s.fit[slot] === id) return;
  s.fit[slot] = id; setPush(true); restat(); plate(); save();
}

let clearKey = "", clearSec = 0;
function refresh() {
  $("scrap").textContent = fmt(s.scrap);
  $("best").textContent = s.best;
  $("wave").textContent = fight ? fight.n : s.wave;
  $("marks").hidden = $("marksLbl").hidden = !s.marks;
  $("marks").textContent = s.marks;
  for (const slot of ["head", "core", "grip"]) {
    const R = refs[slot]; if (!R) continue;
    const m = C.MODULES[slot][s.fit[slot]], c = C.cost(slot, s.lvl[slot]);
    R.cur.textContent = slot === "head" ? `${m.label} · ${m.kind}` : m.label;
    R.lvl.textContent = "Lv " + s.lvl[slot];
    R.up.textContent = "Upgrade · " + fmt(c);
    R.up.disabled = s.scrap < c;
    R.note.textContent = m.note;
    for (const [id, b] of Object.entries(R.btns)) {
      const M = C.MODULES[slot][id], own = s.owned.includes(id), on = s.fit[slot] === id;
      const html = own ? `${M.label}<small>${slot === "head" ? M.kind : on ? "fitted" : "fit"}</small>` : `${M.label}<small>${fmt(M.unlock)}</small>`;
      if (b._html !== html) { b.innerHTML = html; b._html = html; }
      b.className = (on ? "on " : "") + (own ? "" : "locked ") + (!own && s.scrap >= M.unlock ? "can" : "");
      b.disabled = !own && s.scrap < M.unlock;
      b.setAttribute("aria-checked", on);
      b.title = own ? M.note : `Unlock for ${fmt(M.unlock)} scrap. ${M.note}`;
    }
  }
  // stats
  const key = JSON.stringify([s.wave, s.fit, s.lvl, s.marks, s.name?.trait, s.name?.value]);
  if (key !== clearKey) { clearKey = key; clearSec = C.clearTime(s, s.wave, st); }
  const next = clearSec;
  const rows = [
    ["Damage", fmt(st.dmg)], ["Rate", st.rate.toFixed(2) + "/s"], ["Crit", `${pct(st.crit)} · ${st.critX.toFixed(1)}×`],
    ["Pierce", pct(st.pierce)], ["Cleave", st.targets ? `${st.targets} · ${pct(st.cleave)}` : "—"], ["Clear", isFinite(next) ? next.toFixed(1) + " s" : "stalls"],
  ];
  const sb = $("stats");
  if (!sb.children.length) sb.innerHTML = rows.map(() => "<div><dt></dt><dd></dd></div>").join("");
  rows.forEach(([a, b], i) => { const d = sb.children[i]; d.firstChild.textContent = a; d.lastChild.textContent = b; });
  sb.lastChild.title = `Time to clear wave ${s.wave} without tapping. Limit ${C.timeFor(s.wave)} s.`;
  // retire
  const gain = C.marksFor(s.best);
  $("retireBtn").disabled = !gain || naming;
  $("retireNote").textContent = gain
    ? `Hang this weapon on the rack for +${gain} mark${gain > 1 ? "s" : ""} (+${gain * 10}% damage and scrap, for good). Scrap and levels reset; unlocked modules stay.`
    : `Reach wave ${C.RETIRE_WAVE} to retire this weapon for marks.`;
  plate(); // the rename button follows scrap too
}

function rack() {
  const ol = $("rack"); ol.replaceChildren();
  for (const r of s.rack) {
    const li = document.createElement("li");
    li.textContent = r.name;
    const sp = document.createElement("span"); sp.textContent = `${r.kind} · wave ${r.best}`;
    li.append(sp); ol.append(li);
  }
}

let armed = 0;
$("retireBtn").addEventListener("click", () => {
  const gain = C.marksFor(s.best); if (!gain) return;
  if (Date.now() - armed > 3000) { armed = Date.now(); $("retireBtn").textContent = `Retire for +${gain}?`; setTimeout(() => ($("retireBtn").textContent = "Retire"), 3000); return; }
  armed = 0; $("retireBtn").textContent = "Retire";
  C.retire(s); s.name = null;
  restat(); rack(); plate(); startWave(); save();
  nameWeapon(true);
});

// ---------- naming (local model, with an offline fallback) ----------
let naming = false;
const renameCost = () => C.cost("head", s.lvl.head);
function plate() {
  const h = C.MODULES.head[s.fit.head];
  $("kind").textContent = `${h.kind} · ${C.MODULES.core[s.fit.core].label} core · ${C.MODULES.grip[s.fit.grip].label} grip`;
  $("wname").textContent = s.name?.name || "Unnamed";
  $("epithet").textContent = s.name?.epithet || "";
  $("lore").textContent = s.name?.lore || "";
  const t = s.name && C.TRAITS[s.name.trait];
  $("trait").hidden = !t;
  if (t) $("trait").innerHTML = `${t.label} · <b>+${s.name.value}%</b> ${t.stat}`;
  const nb = $("nameBtn");
  nb.textContent = naming ? "Naming…" : s.name ? `Rename · ${fmt(renameCost())}` : "Name";
  nb.disabled = naming || (s.name && s.scrap < renameCost());
  nb.title = s.name ? "Ask the local model for a new name and temper trait. Costs scrap." : "Ask the local model to name this weapon";
}
async function nameWeapon(auto = false) {
  if (naming) return;
  if (s.name && !auto) { if (s.scrap < renameCost()) return; s.scrap -= renameCost(); }
  naming = true; plate(); $("nameNote").textContent = "Asking the local model…";
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 50000);
  try {
    if (location.protocol === "file:") throw new Error("no server");
    const r = await fetch("../api/forge/name", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({ ...s.fit, wave: s.best, stats: { dmg: st.dmg, rate: st.rate, crit: st.crit } }),
    });
    if (!r.ok) throw new Error("model " + r.status);
    const n = await r.json();
    if (!C.TRAITS[n.trait]) throw new Error("bad trait");
    const T = C.TRAITS[n.trait];
    n.value = Math.max(T.lo, Math.min(T.hi, Math.round(n.value)));
    s.name = n;
    $("nameNote").textContent = "Named by the local model.";
  } catch {
    s.name = C.fallbackName(s);
    $("nameNote").textContent = "Local model is off, so the game named it.";
  } finally {
    clearTimeout(timer); naming = false;
    restat(); plate(); save();
  }
}
$("nameBtn").addEventListener("click", () => nameWeapon(false));

// ---------- banner ----------
function banner(text, stall = false) {
  const b = $("banner"); b.textContent = text; b.className = "banner" + (stall ? " stall" : ""); b.hidden = false;
  clearTimeout(banner.t); banner.t = setTimeout(() => (b.hidden = true), stall ? 4000 : 1200);
}

// ---------- start ----------
$("push").checked = s.push;
build(); rack(); plate();
settleAway();
startWave();
run();
if (!s.name) nameWeapon(true);
