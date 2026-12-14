// Forge: the page. Rules live in core.js; this file draws the arena, runs the
// workbench and saves to localStorage ("dash.forge").
// Light by design: one 2D canvas drawn at most 30 times a second, nothing runs
// while the tab is hidden, and time away is settled in one step on return.
// The local model is only asked when a weapon is named, never during play.
import * as C from "./core.js";
import { TEST, testOpts, mountTest } from "./testmode.js";

const KEY = TEST ? "dash.forge.test" : "dash.forge"; // testing mode keeps its own save
const $ = (id) => document.getElementById(id);
const embedded = window.top !== window;
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- state ----------
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && (s.v === 3 || s.v === 4)) return C.upgradeSave(Object.assign(C.newState(), s));
  } catch { /* start fresh */ }
  return C.newState(); // first visit, or a save from an earlier version of the game
}
const s = load();
C.normalize(s.build); // saves from before sockets: one straight line
let st = C.stats(s);
function save() {
  s.seen = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ }
}
const restat = () => { st = C.stats(s); refresh(); };

// ---------- numbers ----------
const UNITS = ["", "k", "M", "B", "T", "Qa", "Qi"];
function fmt(n) {
  if (n instanceof C.Big) { if (n.e >= 21) return `${n.m.toFixed(2)}e${n.e}`; n = n.toNumber(); } // past a sextillion: mantissa and power of ten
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
const label = (id) => (C.HEADS[id] ? `${C.HEADS[id].label} · ${C.HEADS[id].kind}` : C.FRAME[id] ? C.FRAME[id].label : C.PARTS[id].label);

// ---------- fight ----------
let fight = null, pauseT = 0, view = [];
let surge = null, swept = 0; // Kestrel: overkill left when a wave falls breaks over the next one
function startWave() {
  if (s.phase !== "fight") { fight = null; return; }
  fight = C.newFight(s.wave, C.fightOpts(s, st));
  if (fight.rush) banner(`Rush wave: three waves at once. Clear it for ×${C.rushPay(C.pl(s, "ludo"))} scrap.`);
  view = fight.foes.map((foe, i) => ({ foe, x: null, i, flash: 0, bob: Math.random() * 6 }));
  const sg = surge; surge = null;
  if (sg != null && C.applySurge(fight, C.liveStats(s, st), sg) === "won") { absorbEvents(); onWon(); }
}
// After a cleared wave: a Rush pays out, Mk V modules attune, evolved ones grow mastery.
function wonExtras() {
  const out = [], rb = C.rushBonus(s, fight);
  if (!rb.zero) { s.scrap = s.scrap.add(rb); out.push(`Rush cleared: +${fmt(rb)} scrap`); }
  for (const u of C.clearedWaves(s, 1, s.push && fight && fight.n >= s.best ? 1 : 0)) out.push(u.k === "ready" ? `${C.PARTS[u.id].label} is ready to evolve` : `${C.PARTS[u.id].label} mastery ${u.level}: ${Math.round(C.masteryShare(u.level) * 100)}% of the ${C.EVOLVE[u.id].label} for every ${C.PARTS[u.id].label.toLowerCase()}`);
  return out;
}
function onWon() {
  surge = fight?.surge ?? null;
  swept = fight?.swept ? swept + 1 : 0;
  const extra = wonExtras();
  const d = fight ? C.ocDrop(s, fight.n) : null;
  if (d) { const F = C.OC_FAMILY[d.fam]; extra.unshift(`Overclock${d.k > 1 ? ` +${d.k}` : ""}: ${label(d.id)} ×${C.ocOf(s, d.id)}${d.fresh ? ` · ${F.label} found: ${F.note}` : ""}`); }
  if (extra.length) {
    if (s.push) { s.wave++; C.noteWave(s); }
    banner(extra.join(" · "));
    restat(); save(); pauseT = 2.4; fight = null;
    return;
  }
  if (s.push) { s.wave++; C.noteWave(s); }
  const n = s.push ? s.wave - 1 : s.wave;
  banner(swept ? `Wave ${n} swept by overkill${swept > 1 ? ` · ${swept} in a row` : ""}` : s.push ? `Wave ${n} cleared` : `Wave ${n} cleared. Holding here.`);
  pauseT = swept ? 0.3 : surge != null ? 0.6 : 1.1; fight = null;
}
function onLost() {
  const n = s.wave; surge = null; swept = 0;
  s.wave = Math.max(1, n - 1); s.push = false; $("push").checked = false;
  banner(`Stalled at wave ${n}. Upgrade or enhance, then advance.`, true);
  pauseT = 1.6; fight = null;
}

// ---------- canvas ----------
// The weapon and foes are drawn in 3D (arena3d.js) when WebGL is there; this 2D
// canvas sits on top for the readouts, health bars and numbers. Without WebGL
// the 2D drawing below does everything, as before.
const cv = $("arena"), cx = cv.getContext("2d");
let W = 0, H = 0, dpr = 1, A3 = null;
new ResizeObserver(() => {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  W = cv.clientWidth; H = cv.clientHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  if (A3) A3.resize(W, H, dpr);
  draw(0);
}).observe(cv);
if (new URLSearchParams(location.search).get("flat") !== "1") {
  import("./arena3d.js").then((m) => {
    try {
      A3 = m.createArena($("arena3d")); window.forge3d = A3;
      A3.onSocket = (sock) => { if (held && C.add(s, held, sock, heldZ)) { held = null; restat(); save(); } };
      if (W) A3.resize(W, H, dpr); draw(0); refresh();
      const qb = $("quality"), showQ = () => { qb.textContent = A3.quality === "high" ? "High quality" : "Low quality"; qb.setAttribute("aria-pressed", A3.quality === "high"); };
      qb.hidden = false; showQ();
      qb.addEventListener("click", () => { A3.setQuality(A3.quality === "high" ? "low" : "high"); showQ(); });
    }
    catch (e) { console.warn("Forge: 3D arena unavailable, drawing in 2D", e); A3 = null; }
  }).catch((e) => console.warn("Forge: 3D arena failed to load", e));
}

const COL = { panel: "#f4f3ef", hi: "#fbfaf7", line: "#d3d0c8", groove: "#dcd9d2", fg: "#262626", muted: "#86837b", accent: "#e2561c", dark: "#3b3a37", alu: "#c4c2bb", ok: "#3f8a4f" };
const HEAD_LEN = { blade: 5.6, barrel: 4.6, point: 5.4, weight: 4.6 };
const GRIP_LEN = { standard: 2.4, long: 3.4, servo: 2.4, damped: 2.6 };
const CORE_W = 2.0, STUB = 1.6;
const GROUND = 0.68;

let echoHit = 0, swing = 0, swingDur = 0.15, floaters = [], puffs = [], tracer = 0, t0 = 0, glow = 0, rate = 1, shots = 0, altTracer = 0, altShots = 0;

function rr(x, y, w, h, r) { cx.beginPath(); cx.roundRect(x, y, w, h, r); }
function dots(x, y, w, h, gap, r, col) {
  cx.fillStyle = col;
  for (let yy = y + gap / 2; yy < y + h; yy += gap) for (let xx = x + gap / 2; xx < x + w; xx += gap) { cx.beginPath(); cx.arc(xx, yy, r, 0, 7); cx.fill(); }
}

// Weapon layout: grips at the butt, then the instrument blocks, then the head.
function layout(build) {
  const grips = build.filter((m) => C.PARTS[m.id]?.look === "grip").map((m) => m.id);
  const cores = build.filter((m) => C.PARTS[m.id]?.look === "core").map((m) => m.id);
  const head = C.headOf(s) ? C.baseOf(C.headOf(s).id) : null; // variants move and draw (in 2D) like their base head
  const len = (grips.length ? grips.reduce((a, g) => a + GRIP_LEN[g], 0) : STUB) + cores.length * CORE_W + (head ? HEAD_LEN[head] : 0);
  return { grips, cores, head, len };
}

function drawGrip(x, id, u) {
  const gl = GRIP_LEN[id];
  rr(x, -0.45 * u, gl * u, 0.9 * u, 0.22 * u); cx.fillStyle = COL.dark; cx.fill();
  if (id === "damped") { cx.fillStyle = "#55534e"; for (let i = 0; i < 4; i++) cx.fillRect(x + (0.35 + i * 0.55) * u, -0.45 * u, 0.24 * u, 0.9 * u); }
  else { cx.strokeStyle = "#55534e"; for (let xx = x + 0.4 * u; xx < x + (gl - 0.3) * u; xx += 0.42 * u) { cx.beginPath(); cx.moveTo(xx, -0.3 * u); cx.lineTo(xx, 0.3 * u); cx.stroke(); } }
  if (id === "servo") { cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(x + (gl - 0.55) * u, -0.45 * u, 0.16 * u, Math.PI, 0); cx.fill(); }
  if (id === "long") { cx.fillStyle = COL.alu; cx.fillRect(x, -0.12 * u, 0.25 * u, 0.24 * u); }
  return gl;
}

function drawCore(x1, id, u) {
  const w = CORE_W * u, tall = id === "ballast" ? 1.2 : 0.95;
  rr(x1, -tall * u, w, 2 * tall * u, 0.16 * u);
  cx.fillStyle = id === "ballast" ? "#55534e" : COL.hi; cx.fill(); cx.strokeStyle = id === "ballast" ? COL.dark : "#c9c5bc"; cx.stroke();
  const dx = x1 + w / 2, r = 0.5 * u;
  switch (id) {
    case "flywheel": {
      cx.fillStyle = COL.groove; cx.beginPath(); cx.arc(dx, 0, r, 0, 7); cx.fill();
      cx.strokeStyle = COL.dark; cx.lineWidth = Math.max(1, u * 0.07); const a = t0 * 3;
      cx.beginPath(); cx.moveTo(dx, 0); cx.lineTo(dx + Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); cx.stroke();
      cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(dx + Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8, 0.07 * u, 0, 7); cx.fill();
      cx.lineWidth = Math.max(1, u * 0.05);
      break;
    }
    case "capacitor":
      cx.fillStyle = "#cfccc4"; for (let i = 0; i < 3; i++) { rr(x1 + (0.3 + i * 0.45) * u, -0.6 * u, 0.2 * u, 1.2 * u, 0.1 * u); cx.fill(); }
      cx.fillStyle = (Math.floor(t0 * 2) % 2) ? COL.ok : "#6aa877"; cx.beginPath(); cx.arc(x1 + 1.7 * u, -0.6 * u, 0.09 * u, 0, 7); cx.fill();
      break;
    case "prism":
      cx.beginPath(); cx.moveTo(dx - 0.6 * u, 0.5 * u); cx.lineTo(dx, -0.55 * u); cx.lineTo(dx + 0.6 * u, 0.5 * u); cx.closePath();
      cx.fillStyle = "#c9d3d6"; cx.fill(); cx.strokeStyle = "#9fa8ab"; cx.stroke();
      break;
    case "coil":
      cx.strokeStyle = "#b9b6ae"; for (let i = 0; i < 7; i++) { const y = (-0.7 + i * 0.23) * u; cx.beginPath(); cx.moveTo(x1 + 0.2 * u, y); cx.lineTo(x1 + 1.8 * u, y); cx.stroke(); }
      cx.fillStyle = COL.accent; cx.beginPath(); cx.arc(x1 + 1.75 * u, 0.72 * u, 0.08 * u, 0, 7); cx.fill();
      break;
    case "ballast":
      cx.strokeStyle = "#6c6a64"; for (let i = 1; i < 6; i++) { const y = (-1.2 + i * 0.4) * u; cx.beginPath(); cx.moveTo(x1 + 0.2 * u, y); cx.lineTo(x1 + 1.8 * u, y); cx.stroke(); }
      cx.fillStyle = COL.accent; cx.fillRect(x1 + 0.2 * u, -1.0 * u, 0.3 * u, 0.08 * u);
      break;
    case "ratchet":
      cx.fillStyle = COL.alu; cx.beginPath(); cx.moveTo(x1 + 0.2 * u, -0.95 * u);
      for (let i = 0; i < 6; i++) { cx.lineTo(x1 + (0.2 + i * 0.27 + 0.13) * u, -1.25 * u); cx.lineTo(x1 + (0.2 + (i + 1) * 0.27) * u, -0.95 * u); }
      cx.closePath(); cx.fill();
      dots(x1 + 0.2 * u, -0.6 * u, 1.6 * u, 1.2 * u, 0.3 * u, 0.06 * u, "#b9b6ae");
      break;
    case "lens":
      cx.fillStyle = "#c9d3d6"; cx.beginPath(); cx.arc(dx, 0, 0.7 * r, 0, 7); cx.fill();
      cx.strokeStyle = COL.dark; cx.stroke();
      cx.fillStyle = "rgba(255,255,255,.7)"; cx.beginPath(); cx.arc(dx - 0.12 * u, -0.12 * u, 0.09 * u, 0, 7); cx.fill();
      break;
    case "magnet":
      cx.strokeStyle = COL.accent; cx.lineWidth = Math.max(2, u * 0.22); cx.beginPath();
      cx.moveTo(dx - 0.45 * u, -0.6 * u); cx.lineTo(dx - 0.45 * u, 0.1 * u); cx.arc(dx, 0.1 * u, 0.45 * u, Math.PI, 0, true); cx.lineTo(dx + 0.45 * u, -0.6 * u); cx.stroke();
      cx.lineWidth = Math.max(1, u * 0.05);
      cx.fillStyle = COL.alu; cx.fillRect(dx - 0.56 * u, -0.75 * u, 0.22 * u, 0.2 * u); cx.fillRect(dx + 0.34 * u, -0.75 * u, 0.22 * u, 0.2 * u);
      break;
  }
}

function drawHead(hx, id, u) {
  cx.strokeStyle = "#a9a69e";
  switch (id) {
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
}

// The weapon, drawn pointing right from the butt at (0,0). Returns its length in units.
function drawWeapon(u, L, ghost = 0) {
  cx.lineWidth = Math.max(1, u * 0.05);
  let x = 0;
  if (!L.grips.length) { rr(0, -0.35 * u, STUB * u, 0.7 * u, 0.2 * u); cx.fillStyle = "#6c6a64"; cx.fill(); x = STUB; }
  else for (const g of L.grips) x += drawGrip(x * u, g, u);
  const headX = x + L.cores.length * CORE_W - 0.1;
  if (L.head) drawHead(headX * u, L.head, u);
  for (const c of L.cores) { drawCore(x * u, c, u); x += CORE_W; }
  // grade marks: one orange tick for every two grades the weapon has ever reached
  const ticks = Math.min(15, Math.floor(s.peak / 2));
  if (L.head && ticks) { cx.fillStyle = COL.accent; for (let i = 0; i < ticks; i++) cx.fillRect((headX + 0.35 + i * 0.26) * u, (L.head === "weight" ? 0.26 : 0.08) * u, 0.1 * u, 0.22 * u); }
  if (glow > 0 && L.head) { cx.globalAlpha = glow; cx.fillStyle = COL.accent; cx.fillRect(headX * u, -0.06 * u, HEAD_LEN[L.head] * u, 0.12 * u); cx.globalAlpha = 1; }
  if (ghost) {
    cx.setLineDash([4, 4]); cx.strokeStyle = "#b9b6ae";
    let gx = (L.head ? headX + HEAD_LEN[L.head] : x) + 0.6;
    for (let i = 0; i < ghost; i++) { rr(gx * u, -0.95 * u, CORE_W * u, 1.9 * u, 0.16 * u); cx.stroke(); gx += CORE_W + 0.4; }
    cx.setLineDash([]);
  }
  cx.lineWidth = 1;
  return L.head ? headX + HEAD_LEN[L.head] : x;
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
  if (v.foe.type === "brute") {
    rr(-1.2 * r, -2.1 * r + bob * 0.4, 2.4 * r, 2.1 * r, 0.5 * r); cx.fillStyle = "#4a4844"; cx.fill();
    cx.fillStyle = COL.accent; cx.fillRect(-1.0 * r, -1.5 * r + bob * 0.4, 0.5 * r, 0.1 * r);
  } else if (v.foe.type === "bulwark") {
    rr(-0.9 * r, -2 * r + bob * 0.5, 1.8 * r, 2 * r, 0.2 * r); cx.fillStyle = COL.dark; cx.fill();
    if (v.foe.guard > 0) { rr(-1.5 * r, -2.2 * r, 0.35 * r, 2.2 * r, 0.1 * r); cx.fillStyle = "#dcd9d2"; cx.fill(); cx.strokeStyle = "#a9a69e"; cx.stroke(); }
  }
  if (v.flash > 0) { cx.globalAlpha = v.flash * 2.5; cx.fillStyle = "#fff"; const h = v.foe.type === "warden" ? 2.4 : 2; cx.fillRect(-1.25 * r, -h * r - 2, 2.5 * r, h * r + 2); cx.globalAlpha = 1; }
  const hw = Math.max(18, 2 * r), top = (v.foe.type === "warden" ? -2.4 : -2.1) * r - 9 * k;
  cx.fillStyle = COL.groove; cx.fillRect(-hw / 2, top, hw, 2);
  cx.fillStyle = v.foe.type === "warden" ? COL.accent : COL.dark; cx.fillRect(-hw / 2, top, hw * Math.max(0, v.foe.hp / v.foe.max), 2);
  cx.restore();
}

const BLUE = "#4d74ff";
function hud3d(dt) {
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, W, H);
  cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`; cx.textBaseline = "top"; cx.fillStyle = COL.muted;
  const L = layout(s.build);
  const o = { L, build: s.build, held, heldZ, now: performance.now(), peak: s.peak, view, dt, t: t0, swing, swingDur, tracer, glow, rate, shots, alt: st?.alt ? { head: st.alt.head, rate: st.alt.rate, tracer: altTracer, shots: altShots } : null, grade: s.grade, melee: L.head !== "barrel" && !st?.gun, ab: s.ab && C.abilityOf(s) ? { id: C.abilityOf(s).id, on: s.ab.on, form: s.ab.form, burst: abBurst } : null, foes: C.FOES, hl: linkHover, oc: s.oc, echo: !!st?.ghost, echoHit, calm: st?.calm || 0 };
  if (s.phase === "build") {
    const free = C.slotsOf(s) - s.build.length;
    const B = builderOn();
    const pv = B && !held ? previewBuild() : null; // a part being tried from the list: drawn as a ghost where it would go
    A3.frame({ ...o, phase: "build", ghost: free, view: [], dark: B, still: B, build: pv ? pv.build : s.build, ghostI: pv ? pv.i : [], scan: B && !held && !pv ? { ids: scanIds, z: sizeNow() } : null });
    if (!B) cx.fillText(benchLine(), 16, 16);
    if (B && !held) { drawTags(!!pv); const m = slotSel ? "Hover a part in the list to see it in place, click to fit it. Esc closes the list." : "Point at the model to find open spots; click one to see what fits. Drag to orbit, right-drag or shift-drag to pan, scroll to zoom."; cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`; cx.fillStyle = "#7f93c4"; cx.fillText(m, (W - cx.measureText(m).width) / 2, H - 30); return; }
    const m = held ? `Click a glowing socket to fit the ${heldZ === "M" ? "" : C.SIZES[heldZ].label.toLowerCase() + " "}${label(held).split(" · ")[0].toLowerCase()}. Click it in the list again to fit it automatically. Esc puts it back.`
      : !L.head ? "Every weapon needs a head. Pick one from the shop." : "Pick a module from the shop, then click where it goes. Drag to turn the weapon.";
    cx.fillText(m, (W - cx.measureText(m).width) / 2, H - 34);
    return;
  }
  A3.frame({ ...o, phase: "fight", ghost: 0 });
  if (fight) {
    const f = Math.max(0, fight.t / C.timeFor(fight.n));
    cx.fillStyle = COL.groove; cx.fillRect(0, 0, W, 3);
    cx.fillStyle = f < 0.25 ? COL.accent : COL.dark; cx.fillRect(0, 0, W * f, 3);
    cx.fillStyle = COL.muted;
  }
  const lab = (fight ? (C.isBoss(fight.n) ? `WAVE ${fight.n}  ·  WARDEN` : `WAVE ${fight.n}  ·  ${fight.foes.length} LEFT`) : `WAVE ${s.wave}`) + traitTag(fight);
  cx.fillText(lab, 16, 16);
  if (fight) { const tt = Math.max(0, fight.t).toFixed(1) + " s"; cx.fillText(tt, W - 16 - cx.measureText(tt).width, 16); }
  if (s.grade) { cx.fillStyle = COL.fg; cx.font = `300 28px "Helvetica Neue", Helvetica, Arial, sans-serif`; cx.fillText("+" + s.grade, 16, 36); cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`; }
  for (const v of view) {
    v.flash = Math.max(0, v.flash - dt);
    if (v.foe.hp <= 0 || v.sy == null) continue;
    const hw = Math.max(22, v.sr * 60), top = v.sy;
    cx.fillStyle = "rgba(0,0,0,.08)"; cx.fillRect(v.x - hw / 2, top, hw, 2);
    cx.fillStyle = v.foe.type === "warden" ? BLUE : COL.dark; cx.fillRect(v.x - hw / 2, top, hw * Math.max(0, v.foe.hp / v.foe.max), 2);
  }
  for (const q of puffs) { cx.globalAlpha = Math.max(0, q.life / 0.6); cx.fillStyle = q.c; cx.fillRect(q.x, q.y, q.s, q.s); }
  cx.globalAlpha = 1;
  cx.textBaseline = "alphabetic";
  for (const f of floaters) {
    cx.globalAlpha = Math.min(1, f.life * 2);
    cx.fillStyle = f.crit ? BLUE : f.scrap ? COL.ok : COL.muted;
    cx.font = `${f.crit ? 600 : 500} ${f.crit ? 16 : 13}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    cx.fillText(f.text, f.x, f.y);
  }
  cx.globalAlpha = 1;
}

function draw(dt) {
  if (!W) return;
  if (A3) return hud3d(dt);
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, W, H);
  const k = Math.max(0.8, Math.min(2.4, H / 260));
  const ground = Math.round(H * GROUND);
  dots(0, ground + 8, W, H - ground - 8, 22, 0.9, "#dedbd4");
  cx.fillStyle = COL.line; cx.fillRect(0, ground, W, 1);
  cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`; cx.textBaseline = "top"; cx.fillStyle = COL.muted;

  const L = layout(s.build);
  if (s.phase === "build") {
    const free = C.slotsOf(s) - s.build.length;
    const total = L.len + free * (CORE_W + 0.4) + 0.6;
    const u = Math.min(46, (W * 0.8) / Math.max(8, total));
    cx.fillText(benchLine(), 16, 16);
    cx.save(); cx.translate((W - total * u) / 2, ground - 2.4 * u);
    drawWeapon(u, L, free);
    cx.restore();
    if (!L.head) { const m = "Every weapon needs a head. Pick one from the shop."; cx.fillText(m, (W - cx.measureText(m).width) / 2, ground + 24); }
    return;
  }

  if (fight) {
    const f = Math.max(0, fight.t / C.timeFor(fight.n));
    cx.fillStyle = COL.groove; cx.fillRect(0, 0, W, 3);
    cx.fillStyle = f < 0.25 ? COL.accent : COL.dark; cx.fillRect(0, 0, W * f, 3);
    cx.fillStyle = COL.muted;
  }
  const lab = (fight ? (C.isBoss(fight.n) ? `WAVE ${fight.n}  ·  WARDEN` : `WAVE ${fight.n}  ·  ${fight.foes.length} LEFT`) : `WAVE ${s.wave}`) + traitTag(fight);
  cx.fillText(lab, 16, 16);
  if (fight) { const tt = Math.max(0, fight.t).toFixed(1) + " s"; cx.fillText(tt, W - 16 - cx.measureText(tt).width, 16); }

  const u = Math.min(42, (W * 0.48) / L.len);
  const px = Math.max(24, W * 0.04), py = ground - 1.7 * u;
  const melee = L.head !== "barrel";
  const p = swing > 0 ? 1 - swing / swingDur : 1;
  if (s.grade) { cx.fillStyle = COL.fg; cx.font = `500 ${Math.round(Math.max(13, u * 0.6))}px "Helvetica Neue", Helvetica, Arial, sans-serif`; cx.fillText("+" + s.grade, px, py - 2.2 * u); cx.font = `500 11px "Helvetica Neue", Helvetica, Arial, sans-serif`; }
  cx.save(); cx.translate(px, py);
  if (L.head === "point") cx.translate(Math.sin(p * Math.PI) * 1.1 * u, 0);
  else if (melee) { const raise = L.head === "weight" ? -0.5 : -0.32; cx.rotate(swing > 0 ? raise + (0.1 - raise) * Math.sin(p * Math.PI * 0.5) : raise * 0.6 + Math.sin(t0 * 1.5) * 0.02); }
  else cx.translate(-Math.sin(p * Math.PI) * 0.35 * u, 0);
  const reach = drawWeapon(u, L);
  if (!melee && tracer > 0) { cx.fillStyle = COL.accent; cx.globalAlpha = tracer * 8; cx.fillRect(reach * u, -0.12 * u, 0.5 * u, 0.24 * u); cx.globalAlpha = 1; }
  cx.restore();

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
  if (!melee && tracer > 0) { const tv = view.find((v) => v.foe.hp > 0); cx.strokeStyle = COL.accent; cx.globalAlpha = tracer * 6; cx.beginPath(); cx.moveTo(px + reach * u, py); cx.lineTo(tv?.x ?? front, py); cx.stroke(); cx.globalAlpha = 1; }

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
  echoHit = Math.max(0, echoHit - dt * 5); swing = Math.max(0, swing - dt); tracer = Math.max(0, tracer - dt); abBurst = Math.max(0, abBurst - dt); altTracer = Math.max(0, altTracer - dt); glow = Math.max(0, glow - dt * 1.5);
  for (const f of floaters) { f.life -= dt; f.y -= 28 * dt; }
  floaters = floaters.filter((f) => f.life > 0);
  for (const q of puffs) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 300 * dt; }
  puffs = puffs.filter((q) => q.life > 0);
}

function absorbEvents() {
  if (!fight) return;
  let struck = false, altStruck = false;
  for (const e of fight.events) {
    const v = view.find((v) => v.foe === e.foe);
    if (e.k === "hit") {
      if (e.main) { if (e.ghost) echoHit = 1; else if (e.alt) altStruck = true; else struck = true; }
      if (v) v.flash = 0.12;
      if (v && e.main && floaters.length < 8) floaters.push({ text: e.guarded ? "Guarded" : fmt(C.realDealt(fight, e.dealt)), crit: e.crit, x: v.x - 30 + Math.random() * 50, y: (A3 && v.sy != null ? v.sy - 14 : H * GROUND - 90 * Math.min(2, H / 300)) - (floaters.length % 4) * 18, life: 0.8 });
    } else if (e.k === "seal") {
      s.seals = (s.seals || 0) + 1; banner("The warden dropped a seal. It stops one enhance drop.");
    } else if (e.k === "kill") {
      s.kills++;
      s.scrap = s.scrap.add(e.scrap);
      if (v) {
        const by = A3 && v.base != null ? v.base - 20 : H * GROUND - 14;
        for (let i = 0; i < 6 && puffs.length < 60; i++) puffs.push({ x: v.x, y: by, vx: (Math.random() - 0.3) * 160, vy: -80 - Math.random() * 120, s: 3 + Math.random() * 3, c: i % 3 ? "#5a5853" : (A3 ? BLUE : COL.accent), life: 0.6 });
        floaters.push({ text: "+" + fmt(e.scrap), scrap: true, x: v.x - 10, y: A3 && v.sy != null ? v.sy - 30 : H * GROUND - 50 * Math.min(2, H / 300), life: 0.9 });
      }
    }
  }
  fight.events.length = 0;
  if (struck) { swingDur = Math.min(0.18, 0.8 / st.rate); swing = swingDur; tracer = Math.max(0.06, Math.min(0.12, 1.2 / st.rate)); rate = st.rate; shots++; }
  if (altStruck && st.alt) { altTracer = Math.max(0.06, Math.min(0.12, 1.2 / st.alt.rate)); altShots++; }
}

// ---------- loop ----------
let raf = 0, last = 0, drawAcc = 0, uiAcc = 0, saveAcc = 0;
let lastInput = performance.now();
for (const ev of ["pointerdown", "keydown", "wheel"]) addEventListener(ev, () => { lastInput = performance.now(); }, { capture: true, passive: true });
function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; t0 += dt;
  s.idle = (now - lastInput) / 1000 >= C.IDLE_AFTER; // Oskar: hands off for a minute
  if (s.phase === "fight") {
    if (pauseT > 0) { pauseT -= dt; C.tickAbility(s, null, st, dt); if (pauseT <= 0) startWave(); }
    else if (fight) {
      const sdt = dt * testOpts.speed; // testing mode can run the fight faster
      const ev = C.tickAbility(s, fight, C.liveStats(s, st), sdt);
      if (TEST && testOpts.noCd && s.ab) s.ab.cd = 0;
      if (ev) onAbility(ev);
      const r = C.step(fight, C.liveStats(s, st), sdt);
      absorbEvents();
      if (r === "won") onWon(); else if (r === "lost") onLost();
    } else startWave();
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
  if (TEST) return; // no away time in testing mode
  const res = C.offline(s, (Date.now() - s.seen) / 1000);
  if (res) {
    const ups = (res.ups || []).filter((u) => u.k === "mastery").map((u) => `${C.PARTS[u.id].label} mastery ${u.level}`);
    const msg = res.dark ? `Away ${dur(res.secs)}: the Lights out pact means nothing happened.`
      : res.waves
      ? `Away ${dur(res.secs)}: wave ${s.wave} cleared ${fmt(res.waves)} times, +${fmt(res.scrap)} scrap.${ups.length ? " " + ups.join(", ") + "." : ""}`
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
// A hybrid's ability: the button, Q, or Auto (in the loop).
let abBurst = 0;
function onAbility(ev) {
  if (ev.k === "form") restat(); // the railspear changed shape: its numbers change with it
  if (ev.k === "burst" || ev.burst) abBurst = 0.35;
  absorbEvents();
  if (fight && !fight.foes.length) onWon();
}
function useAbility() { const ev = fight && C.useAbility(s, fight, C.liveStats(s, st)); if (ev) onAbility(ev); abilityUI(); }
function abilityUI() {
  const a = C.abilityOf(s), el = $("ability");
  el.hidden = !a || s.phase !== "fight";
  if (el.hidden) return;
  const ab = s.ab || {}, b = $("abBtn");
  const name = a.id === "railspear" ? (ab.form === "rail" ? "Transform to spear" : "Transform to rail") : a.label;
  b.textContent = ab.on > 0 ? `${a.label} · ${Math.ceil(ab.on)} s` : ab.cd > 0 ? `${name} · ${Math.ceil(ab.cd)} s` : `${name} · Q`;
  b.title = a.note; b.classList.toggle("on", ab.on > 0);
  b.style.setProperty("--fill", `${100 * (1 - (ab.cd || 0) / a.cd)}%`);
  $("abAuto").checked = !!ab.auto;
}
$("abBtn").addEventListener("click", useAbility);
$("abAuto").addEventListener("change", (e) => { (s.ab ||= { cd: 0, on: 0, form: "spear" }).auto = e.target.checked; save(); });
function strikeTap() {
  if (!fight) return;
  C.tap(fight, st);
  absorbEvents();
  if (!fight.foes.length) onWon();
}
// At the bench the 3D view takes the pointer: drag to turn the weapon, click a socket to fit a module.
const benchPointer = () => A3 && s.phase === "build";
let downAt = null, mouseAt = null;
cv.addEventListener("pointerdown", (e) => {
  e.preventDefault(); downAt = [e.offsetX, e.offsetY];
  if (benchPointer()) { cv.setPointerCapture(e.pointerId); A3.pointer("down", e.offsetX, e.offsetY, performance.now(), e.button === 2 || e.shiftKey); }
  else strikeTap();
});
cv.addEventListener("contextmenu", (e) => { if (benchPointer()) e.preventDefault(); }); // right-drag pans
cv.addEventListener("wheel", (e) => { if (!benchPointer()) return; e.preventDefault(); A3.pointer("wheel", 0, e.deltaY * (e.deltaMode === 1 ? 30 : 1), performance.now()); }, { passive: false });
cv.addEventListener("pointerleave", () => { mouseAt = null; });
cv.addEventListener("pointermove", (e) => { mouseAt = [e.offsetX, e.offsetY]; if (benchPointer()) cv.style.cursor = A3.pointer("move", e.offsetX, e.offsetY, performance.now()) || ""; else cv.style.cursor = ""; });
cv.addEventListener("pointerup", (e) => {
  if (!benchPointer()) return;
  A3.pointer("up", e.offsetX, e.offsetY, performance.now());
  if (builderOn() && !held && downAt && Math.hypot(e.offsetX - downAt[0], e.offsetY - downAt[1]) < 5) { const t = tagAt(e.offsetX, e.offsetY); slotSel = t ? t.key : null; renderSlotPanel(); }
});
addEventListener("keydown", (e) => {
  if (e.target.closest?.("input, textarea")) return;
  if (e.key === " " && !e.repeat) { e.preventDefault(); strikeTap(); }
  else if (/^[1-9]$/.test(e.key) && s.phase === "fight") act("up", +e.key - 1);
  else if ((e.key === "e" || e.key === "E") && s.phase === "fight" && !e.repeat) act("enhance");
  else if (e.key === "p" || e.key === "P") setPush(!s.push);
  else if ((e.key === "q" || e.key === "Q") && !e.repeat) useAbility();
  else if (e.key === "Escape" && held) { held = null; refresh(); }
  else if (e.key === "Escape" && builderOn() && slotSel) { slotSel = null; renderSlotPanel(); }
  else if (e.key === "Escape" && builderOn()) setBuilder(false);
  else if (e.key === "Escape" && embedded) window.parent.postMessage({ type: "dash:home" }, location.origin);
});
$("back").addEventListener("click", (e) => { if (embedded) { e.preventDefault(); window.parent.postMessage({ type: "dash:home" }, location.origin); } });
$("push").addEventListener("change", (e) => setPush(e.target.checked));
function setPush(on) { s.push = on; $("push").checked = on; if (on) $("banner").hidden = true; }

// ---------- the builder: the bench full screen, every open spot tagged on the model ----------
// Each spot where something in the shop fits gets a blue box round where it would sit and a tag with its name
// and how many things fit; a click on the tag lists them, and a pick fits it there.
let builder = (() => { try { return localStorage.getItem("dash.forge.builder") !== "0"; } catch { return true; } })();
let slotSel = null, scanIds = [], tagHits = [];
let sym = (() => { try { return JSON.parse(localStorage.getItem("dash.forge.sym")) || {}; } catch { return {}; } })(); // mirror toggles: { z, x, y }
const symAxes = () => ["z", "x", "y"].filter((a) => sym[a]);
function fitMirrored(st, id, sock, z) { // fit a part, then its mirror images across the axes turned on (a part on the centre line stays single)
  const n = st.build.length;
  if (!C.add(st, id, sock, z)) return null;
  const at = [n];
  if (sock.p >= 0) for (const m of C.mirrorSockets(st.build, sock, symAxes())) { const k = st.build.length; if (!C.canAdd(st, id, m, z) && C.add(st, id, m, z)) { if (st.build[n].v) st.build[k].v = st.build[n].v; at.push(k); } }
  return at;
}
function removeMirrored(i) { // take a part off, and its mirrors with it
  const axes = symAxes();
  if (builderOn() && axes.length) { const subs = [[]]; for (const a of axes) for (const x of subs.slice()) subs.push([...x, a]); for (const sub of subs) { if (!sub.length) continue; const j = C.mirrorOf(s.build, i, sub); if (j >= 0 && j !== i) s.build[j]._rm = true; } }
  if (!C.remove(s, i)) return false;
  for (let g = 0, j; g < 8 && (j = s.build.findIndex((m) => m._rm)) >= 0; g++) C.remove(s, j);
  s.build.forEach((m) => delete m._rm);
  return true;
}
const builderOn = () => builder && !!A3 && s.phase === "build";
function setBuilder(on) {
  builder = on; slotSel = null;
  try { localStorage.setItem("dash.forge.builder", on ? "1" : "0"); } catch { /* storage blocked */ }
  refresh();
}
const SLOT_FIXED = { hip1: "Left hip", hip2: "Right hip", arm1: "Left shoulder", arm2: "Right shoulder", side1: "Left side", side2: "Right side", waist: "Waist", neck: "Neck", back1: "Back, left", back2: "Back, right" };
const SLOT_NEXT = { thigh: "knee", shin: "ankle", uarm: "elbow", farm: "wrist", hip: "thigh", knee: "shin", ankle: "foot", shoulder: "upper arm", elbow: "forearm", wrist: "hand", waist: "chest" };
function sideOf(i) { // which limb a part belongs to: left, right, or leg n
  for (let j = i, g = 0; j >= 0 && g < 60; j = s.build[j].p, g++) {
    const k = s.build[j].k;
    if (/^(hip|arm|side)1$/.test(k)) return "Left "; if (/^(hip|arm|side)2$/.test(k)) return "Right ";
    if (/^leg\d$/.test(k)) return `Leg ${k.slice(3)} `;
    if (k === "near") return "Near "; if (k === "far") return "Far ";
  }
  return "";
}
function slotName({ p, k }) {
  if (p < 0) return "Floor";
  if (SLOT_FIXED[k]) return SLOT_FIXED[k];
  if (/^leg\d$/.test(k)) return `Leg ${k.slice(3)}`;
  if (/^mount\d$/.test(k)) return `Mount ${k.slice(5)}`;
  const m = s.build[p], nm = label(m.id).split(" · ")[0].toLowerCase(), st = C.STYLES[m.id] ? C.styleOf(s.build, p) : null;
  if (k === "end") { if (st && SLOT_NEXT[st]) { const w = sideOf(p) + SLOT_NEXT[st]; return w[0].toUpperCase() + w.slice(1); } return `End of the ${nm}`; }
  return ({ top: "Top of the ", bottom: "Under the ", near: "Near side of the ", far: "Far side of the ", field: "Floating off the " }[k] || "") + nm;
}
function rescan() { // what the shop has that could go somewhere now, at the chosen size
  const z = sizeNow();
  scanIds = [...Object.keys(C.HEADS), ...Object.keys(C.PARTS), ...(C.stageNow(s) >= 1 ? Object.keys(C.FRAME) : [])].filter((id) => !C.canAdd(s, id, null, z));
}
const TAG = { line: "rgba(98,146,255,0.9)", dot: "rgba(98,146,255,0.95)", fill: "#2a5cff", sel: "rgba(98,146,255,0.14)", text: "#f2f6ff" };
let tagCache = []; // the last spots seen, kept while a ghost is shown (the ghost moves the model a little)
// Every open spot is a small ring; the one under the pointer (or picked) opens to its box and named tag.
function drawTags(frozen) {
  const R = frozen ? tagCache : A3.slotRects();
  if (!frozen) tagCache = R;
  tagHits = [];
  const near = mouseAt && !slotSel ? R.map((r) => { const [x0, y0, x1, y1] = r.rect, dx = Math.max(x0 - mouseAt[0], 0, mouseAt[0] - x1), dy = Math.max(y0 - mouseAt[1], 0, mouseAt[1] - y1), cx0 = (x0 + x1) / 2, cy0 = (y0 + y1) / 2; return { r, d: Math.hypot(dx, dy) * 2 + Math.hypot(mouseAt[0] - cx0, mouseAt[1] - cy0) * 0.25 }; }).sort((a, b) => a.d - b.d)[0] : null;
  const focus = slotSel ? R.find((r) => r.sock.p + ":" + r.sock.k === slotSel) : near && near.d < 260 ? near.r : null;
  for (const r of R) { // the rings: where each spot is, quietly
    const key = r.sock.p + ":" + r.sock.k, [x0, y0, x1, y1] = r.rect, c = [(x0 + x1) / 2, (y0 + y1) / 2];
    tagHits.push({ key, sock: r.sock, ids: r.ids, dot: c, box: r.rect });
    if (r === focus) continue;
    cx.strokeStyle = TAG.dot; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(c[0], c[1], 5, 0, Math.PI * 2); cx.stroke();
    cx.fillStyle = "rgba(42,92,255,0.35)"; cx.beginPath(); cx.arc(c[0], c[1], 2, 0, Math.PI * 2); cx.fill();
  }
  if (!focus) return;
  let [x0, y0, x1, y1] = focus.rect;
  if (x1 - x0 > W * 0.5 || y1 - y0 > H * 0.6) { const a = (x0 + x1) / 2, b = (y0 + y1) / 2; x0 = a - 30; x1 = a + 30; y0 = b - 30; y1 = b + 30; }
  if (x1 - x0 < 16) { const c = (x0 + x1) / 2; x0 = c - 8; x1 = c + 8; } if (y1 - y0 < 16) { const c = (y0 + y1) / 2; y0 = c - 8; y1 = c + 8; }
  cx.fillStyle = TAG.sel; cx.fillRect(x0, y0, x1 - x0, y1 - y0);
  cx.strokeStyle = TAG.line; cx.lineWidth = 1; cx.setLineDash(slotSel ? [] : [4, 3]); cx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0); cx.setLineDash([]);
  cx.font = `600 10.5px "SF Mono", Menlo, Consolas, monospace`; cx.textBaseline = "middle";
  const text = `${slotName(focus.sock).toUpperCase()} · ${focus.ids.length}`, tw = cx.measureText(text).width + 14, th = 18;
  let tx = x1 + 6, ty = y0; if (tx + tw > W - 8) tx = x0 - 6 - tw;
  cx.fillStyle = TAG.fill; cx.fillRect(tx, ty, tw, th); cx.fillStyle = TAG.text; cx.fillText(text, tx + 7, ty + th / 2 + 0.5);
  cx.textBaseline = "top";
  const h = tagHits.find((t) => t.key === focus.sock.p + ":" + focus.sock.k); h.tag = [tx, ty, tx + tw, ty + th]; h.box = [x0, y0, x1, y1];
  if (slotSel) placePicker(tx, ty, tw);
}
function tagAt(x, y) { // the picked spot: its tag or box, else the nearest ring
  const inR = (r) => r && x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
  return tagHits.find((t) => inR(t.tag)) || tagHits.map((t) => ({ t, d: Math.hypot(t.dot[0] - x, t.dot[1] - y) })).filter((q) => q.d < 22).sort((a, b) => a.d - b.d)[0]?.t || tagHits.find((t) => t.tag && inR(t.box)) || null;
}
window.__tags = () => tagHits.map((t) => ({ ...t, name: slotName(t.sock) })); // for tests
// The ghost: the build with the hovered part fitted (on a copy), and where it landed.
let previewId = null, pvKey = "", pvVal = null;
function previewBuild() {
  const t = previewId && slotSel && tagHits.find((h) => h.key === slotSel);
  if (!t) return null;
  const key = JSON.stringify([previewId, slotSel, sizeNow(), s.build.length, s.points, symAxes()]);
  if (key === pvKey) return pvVal;
  let c = null, at = null;
  try { c = structuredClone(s); at = fitMirrored(c, previewId, t.sock, sizeNow()); } catch (e) { console.warn("Forge: preview failed", e); }
  pvKey = key; pvVal = at ? { build: c.build, i: at } : null;
  return pvVal;
}
function partsHTML() { // what's fitted: a quiet list on the left, apart from the picker
  const rows = s.build.map((m, i) => `<li><span class="bld-name">${esc(m.p < 0 ? "Floor" : slotName(m))}</span><span class="bld-what">${esc(C.sizeOf(m))} ${esc(C.FRAME[m.id] ? C.FRAME[m.id].label : label(m.id).split(" · ")[0])}</span><span class="bld-acts">${C.STYLES[m.id] ? `<button class="bld-x" data-act="style" data-arg="${i}" title="Drawn as the figure's ${STYLE_WORD[C.styleOf(s.build, i)]}: click for the next part">◑</button>` : ""}${C.canSpin(m, s.build) ? `<button class="bld-x" data-act="spin" data-arg="${i}" title="Turn it by 15°">↻</button>` : ""}<button class="bld-x" data-act="remove" data-arg="${i}" title="Take it off, with anything fitted to it (full refund)">×</button></span></li>`).join("");
  return `<details class="bld-parts" ${partsOpen ? "open" : ""}><summary>Fitted parts <em>${s.build.length}</em></summary>${rows ? `<ul>${rows}</ul>` : `<p>Nothing yet.</p>`}${rows ? `<p><button class="bld-btn" data-act="copybuild" title="Copies this build as text, to paste into a bug report">Copy build</button></p>` : ""}</details>`;
}
let partsOpen = false;
function pickerHTML() {
  const t = slotSel && tagHits.find((h) => h.key === slotSel);
  if (!t) return "";
  const z = sizeNow(), open = C.sizesOpen(s);
  const sizes = open.length > 1 ? `<div class="pk-sizes">${open.map((q) => `<button class="${q === z ? "on" : ""}" data-act="size" data-arg="${q}" title="${C.SIZES[q].label}: stats ×${C.SIZES[q].stat}, points ×${C.SIZES[q].cost}">${q}</button>`).join("")}</div>` : "";
  const items = t.ids.map((id) => {
    const why = C.canAdd(s, id, t.sock, z), fr = !!C.FRAME[id], cost = C.partCost(id, z);
    return `<button class="pk-item" data-act="slotfit" data-arg="${id}" data-pv="${id}" ${why ? `disabled title="${esc(why)}"` : `title="${esc(fr ? C.FRAME[id].note : C.describe(id, 0, z))}"`}><b>${esc(fr ? C.FRAME[id].label : label(id).split(" · ")[0])}</b><i>${cost} ${fr ? "fp" : "pt"}</i></button>`;
  }).join("");
  return `<div class="picker" id="picker"><div class="pk-head"><span>Fit at ${esc(slotName(t.sock).toLowerCase())}</span>${sizes}<button class="pk-close" data-act="slotclose" title="Close (Esc)">×</button></div><div class="pk-grid">${items}</div></div>`;
}
function placePicker(tx, ty, tw) { // the picker sits beside the spot's tag, kept on screen
  const el = $("picker"); if (!el) return;
  const w = el.offsetWidth || 300, h = el.offsetHeight || 200;
  let x = tx + tw + 10, y = ty - 8;
  if (x + w > W - 12) x = Math.max(12, tx - w - 10);
  y = Math.max(52, Math.min(H - h - 48, y));
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}
let lastSlotPanel = "";
function renderSlotPanel() {
  let el = $("slotPanel");
  if (!el) {
    el = document.createElement("div"); el.id = "slotPanel"; document.querySelector(".arena-wrap").appendChild(el);
    el.addEventListener("pointerover", (e) => { const b = e.target.closest?.("[data-pv]"); const id = b && !b.disabled ? b.dataset.pv : null; if (id !== previewId) previewId = id; });
    el.addEventListener("pointerout", (e) => { if (!e.relatedTarget?.closest?.("[data-pv]")) previewId = null; });
    el.addEventListener("toggle", (e) => { if (e.target.classList?.contains("bld-parts")) partsOpen = e.target.open; }, true);
  }
  const on = builderOn();
  document.body.classList.toggle("builder", on);
  if (!slotSel) previewId = null;
  const bar = `<div class="bld-top"><span class="bld-line">${esc(benchLine())}</span><span class="bld-sym" title="Mirror: everything you fit is copied across each axis turned on; a part on the centre line stays single">Mirror ${[["z", "Left–right"], ["x", "Front–back"], ["y", "Top–bottom"]].map(([a, w]) => `<button class="bld-btn${sym[a] ? " on" : ""}" data-act="sym" data-arg="${a}" aria-pressed="${!!sym[a]}">${w}</button>`).join("")}</span><span class="bld-view"><button class="bld-btn" data-act="view" data-arg="out" title="Zoom out (scroll)">−</button><button class="bld-btn" data-act="view" data-arg="in" title="Zoom in (scroll)">+</button><button class="bld-btn" data-act="view" data-arg="reset" title="Back to the starting view">Reset view</button></span><span class="bld-go">${C.ready(s) ? `<button class="bld-btn go" data-act="forge">Forge it and fight</button>` : ""}<button class="bld-btn" data-act="builder" data-arg="0">Leave the builder</button></span></div>`;
  const h = on ? bar + partsHTML() + pickerHTML() : "";
  if (h !== lastSlotPanel) { const keep = $("picker")?.style.transform; el.innerHTML = h; lastSlotPanel = h; const pk = $("picker"); if (pk && keep) pk.style.transform = keep; }
  el.hidden = !on;
}

// ---------- workbench ----------
// How many levels an Upgrade buys: 1, 10, 100 or as many as the scrap allows. Kept between visits.
// The size the shop sells at (sizes open with the mech stages). Kept between visits.
let size = (() => { try { return localStorage.getItem("dash.forge.size") || "M"; } catch { return "M"; } })(), heldZ = "M";
const sizeNow = () => (C.sizeOpen(s, size) ? size : "M");
const szTag = (m) => (C.sizeOf(m) !== "M" || C.sizesOpen(s).length > 1 ? `<span class="sz" title="${C.SIZES[C.sizeOf(m)].label}">${C.sizeOf(m)}</span>` : "");
const sizeRow = () => {
  const open = C.sizesOpen(s);
  if (open.length < 2) return "";
  const tip = (z) => { const Z = C.SIZES[z]; return `${Z.label}: stats ×${Z.stat}, mass ×${Z.kg}, points ×${Z.cost}`; };
  return `<div class="buy-row size-row"><span class="hint">Size</span><span class="buyn">${open.map((z) => `<button class="${z === sizeNow() ? "on" : ""}" data-act="size" data-arg="${z}" title="${tip(z)}">${z}</button>`).join("")}</span>
    <span class="hint">${esc(tip(sizeNow()))}. A module goes on a part its size or one bigger.</span></div>`;
};
let buyN = (() => { const v = localStorage.getItem("dash.forge.buy"); return v === "max" ? Infinity : +v || 1; })();
// The stream a head fires: on a frame, the weapon it sits on.
function streamOf(i) {
  if (!st?.streams?.length) return st;
  const W = C.weaponsOf(s.build), k = W.findIndex((w) => w.idx.includes(i)), armed = W.map((w, j) => j).filter((j) => W[j].head != null), a = armed.indexOf(k);
  return a <= 0 ? st : st.streams[a - 1] || st;
}
function upButton(i, c) {
  if (buyN === 1) return `<button class="btn" data-act="up" data-arg="${i}" ${s.scrap.lt(c) ? "disabled" : ""} title="Upgrade (${i + 1})">Upgrade · ${fmt(c)}</button>`;
  const b = C.bulkUp(s, i, buyN), lbl = buyN === Infinity ? (b.n ? `+${b.n}` : "Max") : `×${buyN}`;
  return `<button class="btn" data-act="up" data-arg="${i}" ${b.n ? "" : "disabled"} title="Upgrade (${i + 1})">${lbl} · ${fmt(buyN === Infinity && !b.n ? c : b.cost)}</button>`;
}
const buyRow = () => `<span class="buyn">${[["1", "×1"], ["10", "×10"], ["100", "×100"], ["max", "Max"]].map(([v, t]) => `<button class="${(v === "max" ? Infinity : +v) === buyN ? "on" : ""}" data-act="buyn" data-arg="${v}">${t}</button>`).join("")}</span>`;
// The bench is rebuilt from a string and only written when that string changes,
// so hover and focus survive the 4-per-second refresh.
let armed = null, lastRoll = null, held = null;
const ROLL = {
  fine: (r) => [`Enhanced to +${r.to}`, false],
  great: (r) => [`Exceptional: +${r.from} to +${r.to}`, false],
  hold: (r) => [`No change. Still +${r.to}`, false],
  jackpot: (r) => [`Jackpot: +${r.from} straight to +${r.to}`, false],
  slip: (r) => [`Slipped back to +${r.to}`, true],
  crack: (r) => [`Cracked: +${r.from} down to +${r.to}`, true],
};
function act(what, arg) {
  switch (what) {
    case "add":
      // At the bench in 3D: take the module in hand and click a socket on the weapon.
      // Clicking it again in the list fits it wherever it goes by default.
      if (A3 && s.phase === "build" && (held !== arg || heldZ !== sizeNow())) { if (!C.canAdd(s, arg, null, sizeNow())) { held = arg; heldZ = sizeNow(); refresh(); } break; }
      held = null;
      if (C.add(s, arg, null, sizeNow())) { if (s.phase === "fight") setPush(true); restat(); save(); } else refresh();
      break;
    case "remove": if (removeMirrored(+arg)) restat(); break;
    case "sym": sym = { ...sym, [arg]: !sym[arg] }; try { localStorage.setItem("dash.forge.sym", JSON.stringify(sym)); } catch { /* storage blocked */ } pvKey = ""; refresh(); break;
    case "wsel": benchW = +arg; refresh(); break;
    case "builder": setBuilder(arg !== "0"); break;
    case "slotclose": slotSel = null; renderSlotPanel(); break;
    case "view": A3?.view(arg); break;
    case "copybuild": navigator.clipboard?.writeText(JSON.stringify(s.build)).catch(() => {}); break;
    case "slotfit": { const t = tagHits.find((h) => h.key === slotSel); if (t && fitMirrored(s, arg, t.sock, sizeNow())) { slotSel = null; previewId = null; restat(); save(); } break; }
    case "size": size = arg; held = null; try { localStorage.setItem("dash.forge.size", arg); } catch {} refresh(); break;
    case "spin": if (C.spin(s, +arg)) save(); break;
    case "style": if (C.restyle(s, +arg)) save(); break;
    case "up": if (C.upgradeN(s, +arg, buyN)) { setPush(true); restat(); } break;
    case "buyn": buyN = arg === "max" ? Infinity : +arg; try { localStorage.setItem("dash.forge.buy", arg); } catch {} refresh(); break;
    case "menu": openMod = openMod === +arg ? null : +arg; lastBench = ""; break;
    case "milestone": if (C.buyMilestone(s, +arg)) { const m = s.build[+arg]; setPush(true); restat(); save(); banner(`${label(m.id)}: milestone ×${C.milestoneGain(m.ms - 1)}`); } break;
    case "ocmove": { const a = arg, b = $(`ocTo-${arg}`)?.value; if (C.moveOc(s, a, b)) { restat(); save(); } break; }
    case "enhance": {
      const r = C.enhance(s); if (!r) return;
      lastRoll = r; const [text, bad] = ROLL[r.out](r);
      banner(text, bad);
      if (r.to > r.from) { glow = 1; setPush(true); }
      restat(); save();
      break;
    }
    case "forge":
      if (!C.ready(s)) return;
      held = null;
      if (s.reworking) { s.reworking = false; s.phase = "fight"; startWave(); restat(); save(); break; } // back from a rework: same wave, same name
      s.phase = "fight"; s.wave = s.best = C.startWave(s); startWave(); restat(); save();
      if (!s.name) nameWeapon();
      break;
    case "perk": if (C.buyPerk(s, arg)) { restat(); save(); } break;
    case "respec": if (C.respec(s)) { restat(); save(); banner("Tree cleared. Every mark is back."); } break;
    case "patent": if (C.buyPatent(s, arg)) { restat(); save(); } break;
    case "patron": if (C.buyPatron(s, arg)) { restat(); save(); } break;
    case "pact": if (C.signPact(s, arg)) { restat(); save(); } break;
    case "evolve": if (C.evolve(s, +arg)) { const m = s.build[+arg]; restat(); save(); banner(`${C.PARTS[m.id].label} evolved: ${C.EVOLVE[m.id].label}. ${C.EVOLVE[m.id].note}.`); } break;
    case "graft": { const v = $(`graft-${arg}`)?.value; if (C.graft(s, +arg, v || null)) { restat(); save(); } break; }
    case "close": {
      const gain = C.pendingPatents(s); if (!gain) return;
      if (armed !== "close") { armed = "close"; refresh(); setTimeout(() => { armed = null; refresh(); }, 3000); return; }
      armed = null; C.closeWorkshop(s); fight = null; lastRoll = null; held = null;
      restat(); save(); banner(`Workshop closed: +${gain} Patent${gain > 1 ? "s" : ""}.${s.patentBank > gain ? " Your Patrons stepped back: place them again." : ""}`);
      break;
    }
    case "reforge": {
      const m = C.reforge(s); if (!m) return;
      banner(`Reforged: ${C.MODS[m].label} (${C.rarityOf(m).toLowerCase()})`); restat(); save();
      break;
    }
    case "rework": if (C.rework(s)) { fight = null; restat(); save(); } break;
    case "retire": {
      const gain = C.marksFor(s.best); if (!gain) return;
      if (armed !== "retire") { armed = "retire"; refresh(); setTimeout(() => { armed = null; refresh(); }, 3000); return; }
      armed = null; const old = { ...s, build: s.build.map((m) => ({ ...m })) };
      C.retire(s); fight = null; lastRoll = null;
      restat(); save();
      banner(`+${gain} marks. Build your next weapon.`);
      finalName(old); // the model gives the retired weapon its name for the rack
      break;
    }
    case "name": nameWeapon(); break;
  }
}
// hovering a link in the list lights its joints on the weapon
document.addEventListener("pointerover", (e) => { const l = e.target.closest?.("[data-link]"); linkHover = l ? +l.dataset.link : null; });
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]");
  if (b && !b.disabled) act(b.dataset.act, b.dataset.arg);
});

const SOCK_WORD = { end: "On the end of the", top: "On top of the", bottom: "Under the", near: "On the near side of the", far: "On the far side of the", field: "Floating off the",
  leg1: "A leg under the", leg2: "A leg under the", leg3: "A leg under the", leg4: "A leg under the", mount1: "On a mount of the", mount2: "On a mount of the", mount3: "On a mount of the", mount4: "On a mount of the" };
function shopHTML(onlyAffordable) {
  const row = (id) => {
    const z = sizeNow(), why = C.canAdd(s, id, null, z), cost = C.partCost(id, z), inHand = held === id && heldZ === z;
    if (onlyAffordable && why) return "";
    return `<li class="item${why ? " off" : ""}"><div><b>${esc(label(id))}</b><small>${esc(C.describe(id, 0, z))}</small></div>
      <button class="btn${inHand ? " held" : ""}" data-act="add" data-arg="${id}" ${why ? `disabled title="${esc(why)}"` : ""}>${inHand ? "In hand" : cost + " pt"}</button></li>`;
  };
  const fuse = C.headOf(s) && (s.perks.heads || 0) >= C.FUSE_RANK && C.headsOf(s.build).length < 2; // a second head, fused onto the first
  const heads = C.headOf(s) && !fuse ? "" : `<h4>${fuse ? "Fuse a second head" : "Heads"}</h4>${fuse ? `<p class="hint">Goes on a side of the head, or floats beside it. Both heads strike. ${esc(C.FUSIONS.map((f) => f.label).join(", "))} have their own moves.</p>` : ""}<ul class="shop">${Object.keys(C.HEADS).map(row).join("")}</ul>`;
  const parts = Object.keys(C.PARTS).map(row).join("");
  const fp = C.framePointsLeft(s), frame = C.stageNow(s) < 1 ? "" : Object.keys(C.FRAME).map((id) => {
    const F = C.FRAME[id], z = sizeNow(), why = C.canAdd(s, id, null, z), inHand = held === id && heldZ === z;
    if (onlyAffordable && why) return "";
    return `<li class="item${why ? " off" : ""}"><div><b>${esc(F.label)}</b><small>${esc(F.note)}</small></div>
      <button class="btn${inHand ? " held" : ""}" data-act="add" data-arg="${id}" ${why ? `disabled title="${esc(why)}"` : ""}>${inHand ? "In hand" : C.partCost(id, z) + " fp"}</button></li>`;
  }).join("");
  const frameHead = frame ? `<h4>Frame <span class="count"><b>${fp}</b> frame points</span></h4><p class="hint">Frame parts have their own points and take no slots. A weapon on a ring or a deck gets its own slots and points.</p><ul class="shop">${frame}</ul>` : "";
  return sizeRow() + heads + (parts ? `<h4>Modules</h4><ul class="shop">${parts}</ul>` : "") + frameHead;
}


// The frame: the weapon's physical numbers, each with a gauge, and what they do.
const sgn = (x) => (x >= 0 ? "+" : "−") + Math.round(Math.abs(x) * 100) + "%";
let benchW = 0; // which weapon on a frame the gauges show
// What the stand does for a weapon, and what holds it back: the weakest of footprint, load and footing.
function standNote(F) {
  const T = F.stance, parts = [["Footprint", T.footprint], ["Load", T.load], ["Footing", T.footing]];
  const low = parts.slice().sort((a, b) => a[1] - b[1])[0][0];
  const fix = T.feet.length < 3 ? "It needs three legs or more, spread around it, to stand"
    : low === "Footprint" ? (T.margin > 0 ? `Its weight leans ${Math.round(T.margin)} cm inside the feet: longer legs${T.root === "ring" ? ", or turn the ring (↻) so a leg sits where it leans" : ", or legs on the side it leans to"}` : "Its weight leans outside its feet: spread the legs that way")
    : low === "Load" ? "The leg nearest the weight is overloaded: bigger struts and feet" : "Recoil shoves it: bigger feet, or a heavier frame";
  const brace = F.braced ? "Braced: heavy foes take its hits in full" : F.brace > 0 ? `Partly braced (${pct(F.brace)}): past wave 1,000 heavy foes still shrug off part of its hits` : "Not braced: heavy foes past wave 1,000 shrug off its hits";
  return `${brace}. ${parts.map(([k, v]) => `${k} ${pct(v)}`).join(", ")}. ${fix}. +${Math.round(C.STANCE.rate * T.stance * 100)}% rate, carries ${Math.round(F.carry)} kg${F.ground > 0.005 ? `, Grounded ${pct(F.ground)}: +${Math.round(C.STANCE.groundCrit * F.ground * 100)}% crit chance, crits ×${fmt(C.Big.fromLog(F.groundLog))}` : ""}${F.dmgLog > 0.005 ? `, frame adds ×${fmt(C.Big.fromLog(F.dmgLog))} damage` : ""}`;
}
function frameHTML() {
  if (!s.build.length) return "";
  const B = C.hasFrame(s.build) ? C.benchWeapons(s) : null, w = B && B[Math.min(benchW, B.length - 1)];
  if (B && !w) return "";
  const p = w ? C.physics(w.sub, w.s) : C.physics(s.build, s), fx = p.fx, lim = C.massLimit(s) + (w ? w.fr.carry : 0);
  const gauge = (frac, mark = false, over = false) => `<span class="gauge${mark ? " mark" : ""}${over ? " over" : ""}"><i style="${mark ? "left" : "width"}:${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%"></i></span>`;
  const tilt = p.balance - 0.5;
  const balNote = Math.abs(tilt) < 0.04 ? "Even" : tilt > 0 ? `Tip-heavy: ${sgn(fx.dmg / Math.max(0.85, Math.min(1.3, 1 + 0.05 * (p.mass - 4))) - 1)} damage` : `Grip-heavy: ${sgn(-0.24 * tilt)} rate, ${sgn(fx.crit)} crit`;
  const massNote = `${sgn(Math.max(0.85, Math.min(1.3, 1 + 0.05 * (p.mass - 4))) - 1)} damage, ${sgn(Math.max(0.8, Math.min(1.12, 1 - 0.03 * (p.mass - 4))) - 1)} rate`;
  const powNote = p.net > -0.05 ? (p.net > 0 ? `Spare charge: ${sgn(Math.min(0.16, 0.04 * p.net))} rate` : "Balanced") : `Short of charge: modules at ${Math.round(fx.mods * 100)}%`;
  const rows = [
    ["Mass", `${p.mass.toFixed(1)} kg`, gauge(p.mass / lim, false, p.mass > lim + 1e-9), p.mass > lim + 1e-9 ? `${massNote}. Over the frame's ${lim.toFixed(1)} kg: −${Math.round(100 - 100 / (1 + 0.05 * (p.mass - lim)))}% rate` : `${massNote}. Past ${lim.toFixed(1)} kg it swings slower`],
    ["Length", `${Math.round(p.length)} cm`, gauge(p.length / 300), fx.pierce >= 0.005 ? `Long reach: ${sgn(fx.pierce)} pierce` : "Reach adds pierce past 100 cm"],
    ["Balance", `${Math.round(p.balance * 100)}% to tip`, gauge(p.balance, true), balNote],
    ["Power", `${p.net > -0.05 ? "+" : "−"}${Math.abs(p.net).toFixed(1)}`, gauge(0.5 + p.net / 12, true), `${powNote}. Made ${p.supply.toFixed(1)}, drawn ${p.demand.toFixed(1)}; 10% lost per joint`],
  ];
  if (w) {
    const F = w.fr, H = s.build[s.build[w.root].p];
    rows.unshift(["Stand", H && F.stance ? pct(F.stance.stance) : "Hand", gauge(F.stance ? F.stance.stance : 0), !H || !F.stance ? "Held, not mounted. Heavy foes past wave 1,000 shrug off unbraced hits" : standNote(F)]);
  }
  const pick = B && B.length > 1 ? `<span class="buyn">${B.map((_, k) => `<button class="${k === Math.min(benchW, B.length - 1) ? "on" : ""}" data-act="wsel" data-arg="${k}">${k + 1}</button>`).join("")}</span>` : "";
  return `<section class="panel frame"><div class="panel-head"><h3>${B ? "Weapon " + (Math.min(benchW, B.length - 1) + 1) : "Frame"}</h3>${pick}</div><ul class="phys">${rows.map(([k, v, g, n]) =>
    `<li><span class="k">${k}</span><b>${v}</b>${g}<small>${esc(n)}</small></li>`).join("")}</ul></section>`;
}

// Links: the synergy rules this build sets off, and the rest as a reference.
let linkHover = null;
function linksHTML() {
  if (!s.build.length) return "";
  const on = C.synergies(s.build), names = (x) => x.members.map((i) => label(s.build[i].id).split(" · ")[0]);
  const ids = new Set(on.map((x) => x.rule.id));
  const act = on.map((x, n) => [x, n]).sort((a, b) => !!a[0].rule.cost - !!b[0].rule.cost).map(([x, n]) => `<li class="link${x.rule.cost ? " cost" : ""}" data-link="${n}"><span class="k">${esc(x.rule.kind)}</span><div><b>${esc(x.rule.name)}</b><small>${esc(x.rule.text)}. ${esc(names(x).join(" + "))}${x.half ? ". At half: a module past three links" : ""}</small></div></li>`).join("");
  const rest = C.RULES.filter((r) => !ids.has(r.id)).map((r) => `<li><span class="k">${esc(r.kind)}</span><div><b>${esc(r.name)}</b><small>${esc(r.text)}</small></div></li>`).join("");
  return `<section class="panel links"><div class="panel-head"><h3>Links</h3><span class="count"><b>${on.filter((x) => !x.rule.cost).length}</b> in play</span></div>
    ${act ? `<ul class="linkl">${act}</ul>` : `<p class="hint">No links yet. Modules set each other off by what they touch, where they sit on the spine, and how they're mounted.</p>`}
    <details class="addmore"><summary>Every link</summary><ul class="linkl off">${rest}</ul><p class="hint">A module takes three links at full strength; any more count at half.</p></details></section>`;
}

// ---------- module menu (phase 3b) ----------
let openMod = null;
function modMenu(i) {
  const m = s.build[i], mk = C.markOf(m.lvl), k = m.ms || 0, oc = C.ocOf(s, m.id);
  const nextMk = C.MARK_AT[mk - 1], prevMk = mk > 1 ? C.MARK_AT[mk - 2] : 0;
  const prog = nextMk ? (m.lvl - prevMk) / (nextMk - prevMk) : 1;
  const why = C.canMilestone(s, i), cost = C.milestoneCost(m);
  const fam = C.ocFamily(m.id), F = C.OC_FAMILY[fam], seen = s.ocSeen?.[fam];
  const msRow = why === null || why === "Not enough scrap"
    ? `<button class="btn go" data-act="milestone" data-arg="${i}" ${why ? "disabled" : ""}>Milestone ×${C.milestoneGain(k)} · ${fmt(cost)}</button>`
    : `<span class="hint">${esc(why)} (×${C.milestoneGain(k)})</span>`;
  return `<div class="menu">
    <div class="menu-row"><span class="mkbig">${C.MARK_NAMES[mk]}</span>
      <div class="track"><i style="width:${Math.round(prog * 100)}%"></i></div>
      <span class="hint">${nextMk ? `${C.MARK_NAMES[mk + 1]} at Lv ${nextMk} · ${nextMk - m.lvl} to go` : "Final Mark"}</span></div>
    <div class="menu-row">${msRow}<span class="hint">${k ? `Milestones so far ×${+C.milestoneMult(k).toFixed(2)}` : "No milestones yet"}</span></div>
    <div class="menu-oc">${oc
      ? `<b>Overclocked ×${oc}</b><span>+${Math.round(C.OC_STEP * oc * 100)}% to every ${esc(label(m.id).toLowerCase())}</span>`
      : `<span>Not overclocked. Every ${C.OC_EVERY}th wave's warden drops one the first time it falls in a run, and one more for every 250 waves.</span>`}
      <span class="fam">${seen ? `${esc(fam)} · <b>${esc(F.label)}</b>: ${esc(F.note)}` : `${esc(fam)} · its extra shows with its first overclock`}</span></div>
    ${evoMenu(i)}
  </div>`;
}
// Evolution, mastery and Hedda's graft, in the module menu.
function evoMenu(i) {
  const m = s.build[i], E = C.EVOLVE[m.id];
  if (!E) return "";
  const L = C.masteryOf(s, m.id), pts = s.mastery?.[m.id] || 0, lo = C.masteryNeed(L), hi = C.masteryNeed(L + 1);
  const why = C.canEvolve(s, i), need = C.attuneNeed(s, m.id);
  let evo;
  if (m.evo) evo = `<b>Evolved: ${esc(E.label)}</b><span>${esc(E.note)}. Lasts this run; while it fights, ${esc(C.PARTS[m.id].label.toLowerCase())} mastery grows.</span>`;
  else if (m.lvl < C.EVOLVE_AT) evo = `<span>Evolves into the <b>${esc(E.label)}</b> (${esc(E.note)}) once it reaches Mk V and fights ${need} waves there.</span>`;
  else evo = `<div class="menu-row"><span class="hint">${esc(E.label)}</span><div class="track"><i style="width:${Math.min(100, Math.round(100 * (m.att || 0) / need))}%"></i></div>
      ${why === null || why === "Not enough scrap" ? `<button class="btn go" data-act="evolve" data-arg="${i}" ${why ? "disabled" : ""}>Evolve · ${fmt(C.evolveCost(s, m))}</button>` : `<span class="hint">${esc(why)}</span>`}</div><span>${esc(E.note)}. For this run only.</span>`;
  const mast = `<span class="fam">Mastery <b>${L}</b> · ${L ? `every ${esc(C.PARTS[m.id].label.toLowerCase())} has ${Math.round(C.masteryShare(L) * 100)}% of the ${esc(E.label)}` : "none yet"} · next level ${Math.round(100 * (pts - lo) / (hi - lo))}%</span>`;
  const gmax = C.graftsOf(C.pl(s, "hedda"));
  const graftRow = gmax ? `<div class="menu-row"><span class="hint">Graft</span><select id="graft-${i}" aria-label="Graft a second type">${["", ...Object.keys(C.PARTS).filter((id) => id !== m.id)].map((id) => `<option value="${id}" ${m.g === id ? "selected" : ""}>${id ? esc(C.PARTS[id].label) : "None"}</option>`).join("")}</select>
      <button class="btn" data-act="graft" data-arg="${i}" ${!m.g && C.graftCount(s) >= gmax ? `disabled title="All ${gmax} grafts in use"` : ""}>Set</button><span class="hint">${C.graftCount(s)}/${gmax} used</span></div>` : "";
  return `<div class="menu-oc evo">${evo}${mast}</div>${graftRow}`;
}
function ocBenchHTML() {
  const have = Object.entries(s.oc || {}).filter(([, n]) => n > 0);
  if (!have.length) return "";
  const fitted = [...new Set(s.build.map((m) => m.id))];
  const rows = have.map(([id, n]) => {
    const to = fitted.filter((x) => x !== id);
    return `<li class="item oc"><div><b>${esc(label(id))} ×${n}</b><small>${fitted.includes(id) ? "Fitted" : "Not on this weapon, so it does nothing"}</small></div>
      ${to.length ? `<span class="moves"><select id="ocTo-${id}" aria-label="Move a ${esc(label(id).toLowerCase())} stack to">${to.map((t) => `<option value="${t}">${esc(label(t))}</option>`).join("")}</select>
        <button class="btn" data-act="ocmove" data-arg="${id}" ${s.marks < C.OC_MOVE ? "disabled" : ""} title="Move one stack for ${C.OC_MOVE} marks">Move</button></span>` : `<span class="hint">Fit another module to move stacks to it</span>`}</li>`;
  }).join("");
  return `<section class="panel"><div class="panel-head"><h3>Overclocks</h3><span class="count"><b>${s.marks}</b> marks</span></div>
    <p class="hint">Stacks belong to a module type. Move one to another fitted type for ${C.OC_MOVE} marks.</p><ul class="shop">${rows}</ul></section>`;
}

// What protects the next enhance try: the pity count, seals, annealing.
function safety() {
  const out = [], pa = C.pityAt(s);
  if (C.pityReady(s)) out.push("Steady hand: this try can't drop");
  else if (isFinite(pa)) out.push(`Steady hand in ${pa - (s.fails || 0)} more miss${pa - (s.fails || 0) > 1 ? "es" : ""}`);
  if (s.seals) out.push(`${s.seals} seal${s.seals > 1 ? "s" : ""} ready to stop a drop`);
  const safe = 10 + 5 * (s.perks.anneal || 0);
  out.push(s.grade < 3 ? "Below +3 it never drops" : `Above +2 it can slip back; from +${safe} it can crack to half`);
  return out.join(". ") + ".";
}

// Past the stage marks: what the foes ask for, and whether this build answers it.
const cutTxt = (L) => (L < 2 ? `−${Math.round(100 * (1 - 10 ** -L))}%` : `×1/${fmt(C.Big.fromLog(L))}`);
const traitTag = (f) => {
  if (!f || !(f.heavy || f.cover || f.plate || f.shield || f.siege)) return "";
  const out = [];
  if (f.heavy) out.push(st?.braced ? "HEAVY FOES, BRACED" : `HEAVY FOES: UNBRACED HITS ${cutTxt(f.heavy)}`);
  if (f.cover) out.push(st?.streams?.length ? "SWARMS IN COVER, CROSSFIRE" : `SWARMS IN COVER: LONE HITS ${cutTxt(f.cover)}`);
  if (f.plate) { const a = C.plateAnswer(st?.hz, st?.ground); out.push(a >= 1 ? "PLATED FOES, ANSWERED" : `PLATED FOES: ${a ? "SMALL" : "ALL"} HITS ${cutTxt(f.plate * (1 - a))}`); }
  if (f.shield) { const arm = [st, ...(st?.streams || [])].some((x) => x?.arm), a = arm ? 1 : C.shieldAnswer((st?.targets || 0) * (st?.cleave || 0), false, false); out.push(arm ? "SHIELDED FOES, ARMS BREAK THEM" : `SHIELDED FOES: HITS ${cutTxt(f.shield * (1 - a))}`); }
  if (f.siege) { const a = C.siegeAnswer(false, st?.sight); out.push(a >= 0.5 ? "SIEGE WALKERS: HEAD FITTED, CRITS BREAK ARMOUR" : `SIEGE WALKERS: HITS ${cutTxt(f.siege * (1 - a))}`); }
  return "  ·  " + out.join("  ·  ");
};
const benchLine = () => C.hasFrame(s.build)
  ? `THE WORKBENCH  ·  ${C.weaponsOf(s.build).length} WEAPON${C.weaponsOf(s.build).length === 1 ? "" : "S"} ON THE FRAME  ·  ${s.points} POINTS  ·  ${C.framePointsLeft(s)} FRAME POINTS LEFT`
  : `THE WORKBENCH  ·  ${s.build.length} OF ${C.slotsOf(s)} SLOTS  ·  ${s.points} POINTS LEFT`;
// Points and slots. On a frame each weapon has its own slots, and the frame its own points.
function countLine(fight) {
  const slots = C.slotsOf(s);
  if (!C.hasFrame(s.build)) return `${fight && !s.points ? "" : `<b>${s.points}</b> points · `}<b>${s.build.length}/${slots}</b> slots`;
  const W = C.weaponsOf(s.build);
  return `${fight && !s.points ? "" : `<b>${s.points}</b> points · `}<b>${C.framePointsLeft(s)}</b> frame points · ${W.length ? `slots <b>${W.map((w) => w.idx.length + "/" + slots).join(" · ")}</b>` : "no weapon yet"}`;
}
const STYLE_WORD = { thigh: "thigh", shin: "shin", uarm: "upper arm", farm: "forearm", hip: "hip", knee: "knee", ankle: "ankle", shoulder: "shoulder", elbow: "elbow", wrist: "wrist", waist: "waist" };
function benchHTML() {
  const slots = C.slotsOf(s), free = C.hasFrame(s.build) ? 1 : slots - s.build.length; // on a frame the shop itself says what still fits
  if (s.phase === "build") {
    const where = (m) => m.p < 0 ? (C.FRAME[m.id] ? "Standing on the floor" : "At the grip end") : `${SOCK_WORD[m.k] || "On the"} ${label(s.build[m.p].id).split(" · ")[0].toLowerCase()}`;
    const fitted = s.build.map((m, i) => `<li class="fit"><div><b>${szTag(m)}${esc(label(m.id))}</b><small>${esc(where(m))} · ${esc(C.describe(m.id, 0, C.sizeOf(m)))}</small></div>
      ${C.STYLES[m.id] ? `<button class="x spin" data-act="style" data-arg="${i}" title="Drawn as the figure's ${STYLE_WORD[C.styleOf(s.build, i)]}${m.v ? "" : " (picked by where it sits)"}: click for the next part" aria-label="Change how ${esc(label(m.id))} looks">◐</button>` : ""}
      ${C.canSpin(m, s.build) ? `<button class="x spin" data-act="spin" data-arg="${i}" title="Turn it on its socket by 15°${m.r ? ` (now ${m.r * 15}°)` : ""}" aria-label="Turn ${esc(label(m.id))}">↻</button>` : ""}
      <button class="x" data-act="remove" data-arg="${i}" title="Take it off, with anything fitted to it (full refund)" aria-label="Remove ${esc(label(m.id))}">×</button></li>`).join("");
    return `<section class="panel">
      <div class="panel-head"><h3>Workbench</h3><span class="count">${countLine()}</span></div>
      <p class="hint">Spend build points on modules: one head, then anything else.${A3 ? " Pick one, then click a socket on the weapon: the end of a line, any side, or a field link." : ""} The build locks when you forge it; after that, upgrades cost scrap.</p>
      ${fitted ? `<ul class="fitted">${fitted}</ul>` : ""}
      ${A3 ? `<button class="btn wide" data-act="builder" data-arg="1">Open the builder (full screen)</button>` : ""}
      <button class="btn go wide" data-act="forge" ${C.ready(s) ? "" : "disabled"}>${C.ready(s) ? "Forge it and fight" : "Pick a head first"}</button>
    </section>
    ${frameHTML()}
    ${ocBenchHTML()}
    ${linksHTML()}
    <section class="panel">${shopHTML(false)}</section>`;
  }
  const g = s.grade, o = C.odds(g, s), ec = C.enhanceCost(g), maxed = g >= C.GRADE_MAX;
  const oddsRow = [["+1", o.fine], ["+2", o.great], ["Same", o.hold], ["−1", o.slip], ["Crack", o.crack]]
    .map(([k, v]) => `<span class="${(k === "−1" || k === "Crack") && v ? "bad" : ""}"><small>${k}</small>${v ? pct(v) : "—"}</span>`).join("");
  const lr = lastRoll ? ROLL[lastRoll.out](lastRoll) : null;
  const rows = s.build.map((m, i) => {
    const c = C.upCost(m), oc = C.ocOf(s, m.id), mk = C.markOf(m.lvl), ready = !C.canMilestone(s, i);
    const sec = C.HEADS[m.id] && C.HEADS[s.build[m.p]?.id], fu = sec && C.fusionOf(s.build), w = sec ? st.alt : streamOf(i);
    const what = !C.HEADS[m.id] ? C.describe(m.id, m.lvl, C.sizeOf(m)) : w ? `${fmt(C.dmgBig(w))} damage · ${w.rate.toFixed(2)}/s${fu ? " · " + fu.label : ""}` : `${fu.label}: ${fu.note}`;
    return `<li class="mod${oc ? " oc" : ""}${openMod === i ? " open" : ""}"><div class="mod-top"><span class="key">${i + 1}</span>
      <button class="name" data-act="menu" data-arg="${i}" title="Open this module"><b>${esc(m.evo ? C.EVOLVE[m.id].label : label(m.id))}</b><span class="mk">${szTag(m)}${m.evo ? "Evolved" : C.MARK_NAMES[mk]}</span>${m.g ? `<span class="mk" title="Grafted">+ ${esc(C.PARTS[m.g].label)}</span>` : ""}${oc ? `<span class="ocx">×${oc}</span>` : ""}${ready ? `<span class="ms-dot" title="A milestone upgrade is ready"></span>` : ""}</button><span class="lvl">Lv ${m.lvl}</span>
      ${C.levels(m) ? upButton(i, c) : `<span class="hint">Plain</span>`}</div>
      <small>${esc(what)}</small>${openMod === i ? modMenu(i) : ""}</li>`;
  }).join("");
  const add = free > 0 && s.points > 0 ? shopHTML(true) : "";
  return `<section class="panel enhance">
    <div class="panel-head"><h3>Enhance</h3><span class="count">Best <b>+${s.peak}</b></span></div>
    <div class="grade-row"><div class="grade">+${g}<small>×${C.gradeMult(g).toFixed(2)} damage</small></div>
      <button class="btn go" data-act="enhance" ${maxed || s.scrap.lt(ec) ? "disabled" : ""} title="Enhance (E)">${maxed ? "Max grade" : "Enhance · " + fmt(ec)}</button></div>
    <div class="odds" aria-label="Odds for the next attempt">${oddsRow}</div>
    <p class="hint">${lr ? `<span class="${lr[1] ? "bad" : ""}">Last: ${esc(lr[0])}${lastRoll.sealed ? " (a seal stopped the drop)" : ""}.</span> ` : ""}${safety()}</p>
  </section>
  <section class="panel">
    <div class="panel-head"><h3>Modules</h3><span class="count">${countLine(true)}</span></div>
    <div class="buy-row"><span class="hint">Buy</span>${buyRow()}</div>
    <ul class="mods-list">${rows}</ul>
    ${add ? `<details class="addmore"><summary>Add a module to a free slot</summary>${add}</details>` : ""}
  </section>
  ${frameHTML()}
  ${linksHTML()}`;
}

// The rack: retiring, the prestige tree, and Patents.
function nodeHTML(id) {
  const N = C.TREE[id], n = s.perks[id] || 0, max = n >= N.max, open = C.nodeOpen(s, id), cost = max ? 0 : N.cost(n);
  const why = max ? "" : !open ? (N.needs ? "Needs " + N.needs.map((k) => C.TREE[k].label).join(" and ") : "Needs the node above") : s.marks < cost ? "Not enough marks" : "";
  return `<li class="node${n ? " has" : ""}${open ? "" : " shut"}"><div><b>${N.label}</b> <span class="lvl">${n}${N.max < 99 ? "/" + N.max : ""}</span>
    <small title="${n && !max ? esc("Next rank: " + N.note(n + 1)) : ""}">${esc(n ? N.note(n) : N.note(1))}</small></div>
    <button class="btn" data-act="perk" data-arg="${id}" ${why || max ? `disabled title="${esc(why)}"` : ""}>${max ? "Max" : cost + " mk"}</button></li>`;
}
function metaHTML() {
  const gain = C.marksFor(s.best);
  const branches = C.BRANCHES.map((b) => `<div class="branch"><h5>${b}</h5><ul class="tree">${Object.keys(C.TREE).filter((k) => C.TREE[k].branch === b).map(nodeHTML).join("")}</ul></div>`).join("");
  const caps = Object.keys(C.TREE).filter((k) => C.TREE[k].branch === "Capstone").map(nodeHTML).join("");
  const spent = C.spentOn(s), canRespec = s.phase === "build" && !s.build.length && spent > 0;
  const rack = s.rack.map((r) => `<li title="${esc([r.epithet, r.lore].filter(Boolean).join(". "))}">${esc(r.name)}<span>${esc(r.kind)} +${r.grade ?? 0} · wave ${r.best}</span></li>`).join("");
  const note = s.phase === "build" ? `Forge a weapon and reach wave ${C.RETIRE_WAVE} to retire it for marks.`
    : gain ? `Hang this weapon on the rack for <b>+${gain}</b> mark${gain > 1 ? "s" : ""}. Scrap, modules and grade reset; marks and the tree stay.`
    : `Reach wave ${C.RETIRE_WAVE} to retire this weapon for marks.`;
  const pend = C.pendingPatents(s), pat = Object.entries(C.PATENTS).map(([id, P]) => {
    const n = s.patents[id] || 0, max = n >= P.max, cost = max ? 0 : P.cost(n);
    return `<li class="node${n ? " has" : ""}"><div><b>${P.label}</b> <span class="lvl">${n}${P.max < 99 ? "/" + P.max : ""}</span><small>${esc(P.note(Math.max(1, n)))}</small></div>
      <button class="btn" data-act="patent" data-arg="${id}" ${max || s.patentBank < cost ? "disabled" : ""}>${max ? "Max" : cost + " pat"}</button></li>`;
  }).join("");
  const showPat = pend || s.patentBank || s.closes || (s.marksEver || 0) >= 20;
  return `<section class="panel">
    <div class="panel-head"><h3>Rack</h3><span class="count"><b>${s.marks}</b> marks${s.seals ? ` · <b>${s.seals}</b> seal${s.seals > 1 ? "s" : ""}` : ""}</span></div>
    <div class="row"><p class="hint">${note}</p>
      <button class="btn${armed === "retire" ? " go" : ""}" data-act="retire" ${gain && s.phase === "fight" && !naming ? "" : "disabled"}>${armed === "retire" ? `Retire for +${gain}?` : "Retire"}</button></div>
    <div class="panel-head sub"><h4>Prestige tree</h4>${spent ? `<button class="btn quiet" data-act="respec" ${canRespec ? "" : `disabled title="Free at the workbench before you fit anything"`}>Respec · ${spent} mk back</button>` : ""}</div>
    <div class="branches">${branches}</div>
    <ul class="tree caps">${caps}</ul>
    ${showPat ? `<div class="panel-head sub"><h4>Patents</h4><span class="count"><b>${s.patentBank}</b> held</span></div>
    <div class="row"><p class="hint">Close the workshop: your furthest wave here (${Math.max(s.wsBest || 0, s.best)}) pays <b>+${pend}</b> Patent${pend === 1 ? "" : "s"}. Every Patent ever earned (${s.patentsEver || 0} so far, counting up to ${C.PATENT_ALL()}, the price of every Patent upgrade and Patron level) raises scrap for good, spent or not (now ×${fmt(C.Big.fromLog(C.seniorityLog(s).scrap))} scrap and ×${fmt(C.Big.fromLog(C.seniorityLog(s).dmg))} damage). Scrap only helps once spent, so the push past your record is bought. Charter: ${s.closes ? `your ${s.closes} close${s.closes > 1 ? "s" : ""} make${s.closes > 1 ? "" : "s"} each close pay ×${C.charterMult(s).toFixed(2)} Patents` : "your first close doubles the Patents every later close pays"}. Marks, the tree, seals and overclocks are wiped; the rack stays.</p>
      <button class="btn${armed === "close" ? " go" : ""}" data-act="close" ${pend ? "" : "disabled"}>${armed === "close" ? `Close for +${pend}?` : "Close"}</button></div>
    <ul class="tree">${pat}</ul>
    ${patronsHTML()}` : ""}
    ${rack ? `<h4>Retired</h4><ol class="rack">${rack}</ol>` : ""}
  </section>`;
}

function patronsHTML() {
  const rows = Object.entries(C.PATRONS).map(([id, P]) => {
    const n = C.pl(s, id), c = C.patronCost(id, n);
    return `<li class="node${n ? " has" : ""}"><div><b>${P.name}</b> <span class="lvl">${n}</span><small>${esc(P.trade)}. ${esc(P.rule)}</small><small class="per">${n ? "Now" : "At level 1"}: ${esc(P.per(Math.max(1, n)))}</small></div>
      ${n >= C.PATRON_MAX ? `<button class="btn" disabled>Max</button>` : `<button class="btn" data-act="patron" data-arg="${id}" ${s.patentBank < c ? "disabled" : ""} title="Next level: ${esc(P.per(n + 1))}">${c} pat</button>`}</li>`;
  }).join("");
  const pacts = C.pl(s, "morrow") ? `<div class="panel-head sub"><h4>Pacts</h4><span class="count">×${C.pactMult(s).toFixed(2)} Patents</span></div>
    <p class="hint">${C.pactsOpen(s) ? "Sign before this workshop clears its first wave. They last until the next close." : "Signed for this workshop. They end when you close it."}</p>
    <ul class="tree">${Object.entries(C.PACTS).map(([id, P]) => `<li class="node${s.pacts?.[id] ? " has" : ""}"><div><b>${P.label}</b><small>${esc(P.note)}</small></div>
      <button class="btn${s.pacts?.[id] ? " go" : ""}" data-act="pact" data-arg="${id}" ${C.pactsOpen(s) ? "" : "disabled"}>${s.pacts?.[id] ? "Signed" : "Sign"}</button></li>`).join("")}</ul>` : "";
  return `<div class="panel-head sub"><h4>Patrons</h4><span class="count">${s.patronSpent || 0} Patents placed</span></div>
    <p class="hint">Each Patron adds a rule, up to level ${C.PATRON_MAX}. Level n costs 2n Patents; every close hands back all Patents placed here, to place again.</p>
    <ul class="tree">${rows}</ul>${pacts}`;
}
let clearKey = "", clearSec = 0, lastBench = "", lastMeta = "";
function refresh() {
  abilityUI();
  $("scrap").textContent = fmt(s.scrap);
  $("best").textContent = s.best;
  $("wave").textContent = fight ? fight.n : s.wave;
  $("grade").textContent = "+" + s.grade;
  $("marks").hidden = $("marksLbl").hidden = !s.marks && !s.rack.length;
  $("marks").textContent = s.marks;
  rescan(); renderSlotPanel();
  const b = benchHTML();
  if (b !== lastBench) {
    const open = $("bench").querySelector("details")?.open;
    $("bench").innerHTML = b; lastBench = b;
    const d = $("bench").querySelector("details"); if (d && open) d.open = true;
  }
  const m = metaHTML(); if (m !== lastMeta) { $("meta").innerHTML = m; lastMeta = m; }

  const key = JSON.stringify([s.wave, s.build, s.grade, s.perks, s.name?.trait, s.name?.value, s.oc]);
  if (key !== clearKey) { clearKey = key; clearSec = C.ready(s) ? C.clearTime(s, s.wave, st) : NaN; }
  const rows = [
    ["Damage", fmt(C.dmgBig(st))], ["Rate", st.rate.toFixed(2) + "/s"], ["Crit", `${pct(st.crit)} · ${st.critLog ? fmt(C.Big.fromLog(Math.log10(st.critX) + st.critLog)) : st.critX.toFixed(1)}×`],
    ["Pierce", pct(st.pierce)], ["Cleave", st.targets ? `${st.targets} · ${pct(st.cleave)}` : "—"],
    ["Clear", isNaN(clearSec) ? "—" : isFinite(clearSec) ? clearSec.toFixed(1) + " s" : "stalls"],
  ];
  const sb = $("stats");
  if (!sb.children.length) sb.innerHTML = rows.map(() => "<div><dt></dt><dd></dd></div>").join("");
  rows.forEach(([a, v], i) => { const d = sb.children[i]; d.firstChild.textContent = a; d.lastChild.textContent = v; });
  sb.lastChild.title = `Time to clear wave ${s.wave} without tapping. Limit ${C.timeFor(s.wave)} s.`;
  plate();
}

// ---------- naming (local model, with an offline fallback) ----------
let naming = false;
function plate() {
  const h = C.headOf(s);
  const parts = s.build.filter((m) => !C.HEADS[m.id] && !C.FRAME[m.id]).map((m) => C.PARTS[m.id].label);
  const fu = C.fusionOf(s.build);
  $("kind").textContent = [fu ? fu.label : h ? C.HEADS[h.id].kind + (C.HEADS[h.id].base ? ` (${C.HEADS[h.id].label})` : "") : "No head yet", ...parts].join(" · ");
  $("kind").title = fu ? fu.note : "";
  const building = s.phase === "build" && !s.reworking;
  const mod = C.MODS[s.mod];
  $("wname").textContent = building ? "On the workbench" : (mod ? mod.label + " " : "") + (s.name?.name || "Unnamed") + (s.grade ? ` +${s.grade}` : "");
  $("epithet").textContent = building ? "It gets its name when you forge it." : s.name?.epithet || "";
  $("lore").textContent = building ? "" : s.name?.lore || "";
  const t = !building && s.name && C.TRAITS[s.name.trait];
  $("trait").hidden = !t && !mod;
  const modTxt = mod ? `Reforged ${mod.label} (${C.rarityOf(s.mod).toLowerCase()}) · ${["dmg", "rate", "crit"].filter((k) => mod[k]).map((k) => `<b>${mod[k] > 0 ? "+" : "−"}${Math.round(Math.abs(mod[k]) * 100)}%</b> ${{ dmg: "damage", rate: "rate", crit: "crit chance" }[k]}`).join(", ")}` : "";
  $("trait").innerHTML = [t ? `${t.label} · <b>+${s.name.value}%</b> ${t.stat}` : "", modTxt].filter(Boolean).join("<br>");
  // Reforge: scrap rolls a preset modifier; the local model is only asked at the forge and at retirement.
  const nb = $("nameBtn"), rc = C.reforgeCost(s);
  nb.hidden = building || s.phase !== "fight";
  nb.dataset.act = naming ? "" : s.name ? "reforge" : "name";
  nb.textContent = naming ? "Naming…" : s.name ? `Reforge · ${fmt(rc)}` : "Name";
  nb.disabled = naming || (s.name && s.scrap.lt(rc));
  nb.title = s.name ? "Roll a modifier for the name: Rough, Light, Heavy, Keen, Balanced, Tuned or Exemplary. Better ones are rarer." : "Ask the local model to name this weapon";
  const rw = $("reworkBtn");
  if (rw) { rw.hidden = !s.patents?.rework || s.phase !== "fight"; rw.textContent = `Rework · ${fmt(C.reworkCost(s))}`; rw.disabled = s.scrap.lt(C.reworkCost(s)); }
  if (building) $("nameNote").textContent = "";
}
async function askModel(body) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 50000);
  try {
    if (location.protocol === "file:") throw new Error("no server");
    const r = await fetch("../api/forge/name", { method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal, body: JSON.stringify(body) });
    if (!r.ok) throw new Error("model " + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}
const brief = (w, stt) => ({ head: C.headOf(w).id, modules: w.build.filter((m) => !C.HEADS[m.id]).map((m) => m.id), wave: w.best, stats: { dmg: C.dmgBig(stt).toNumber(), rate: stt.rate, crit: stt.crit } });
async function nameWeapon() {
  if (naming || !C.headOf(s) || s.name) return;
  naming = true; plate(); $("nameNote").textContent = "Asking the local model…";
  try {
    const n = await askModel(brief(s, st));
    const T = C.TRAITS[n.trait];
    if (!T) throw new Error("bad trait");
    n.value = Math.max(T.lo, Math.min(T.hi, Math.round(n.value)));
    s.name = n;
    $("nameNote").textContent = "Named by the local model.";
  } catch {
    s.name = C.fallbackName(s);
    $("nameNote").textContent = "Local model is off, so the game named it.";
  } finally {
    naming = false;
    restat(); save();
  }
}
// At retirement the model gives the weapon its final name for the rack; the
// grade it reached decides how grand that name may be. If the model is off,
// the rack keeps the name it fought under.
async function finalName(w) {
  const entry = s.rack[0]; if (!entry || !C.headOf(w)) return;
  if (C.MODS[w.mod]) entry.name = `${C.MODS[w.mod].label} ${entry.name}`;
  try {
    const n = await askModel({ ...brief(w, C.stats(w)), final: true, grade: w.peak, name: w.name?.name || "", modifier: C.MODS[w.mod]?.label || "" });
    if (n.name) { entry.name = n.name; entry.epithet = n.epithet; entry.lore = n.lore; }
  } catch { /* keep the fighting name */ }
  save(); lastMeta = ""; refresh();
}

// ---------- banner ----------
function banner(text, stall = false) {
  const b = $("banner"); b.textContent = text; b.className = "banner" + (stall ? " stall" : ""); b.hidden = false;
  clearTimeout(banner.t); banner.t = setTimeout(() => (b.hidden = true), stall ? 4000 : 1400);
}

// ---------- start ----------
$("push").checked = s.push;
settleAway();
restat();
startWave();
run();
if (s.phase === "fight" && !s.name) nameWeapon();

// ---------- testing mode ----------
// ?test=1: a separate save and a panel above the bench for jumping to any stage of a run.
{
  const a = document.createElement("a"); a.className = "back testlink";
  const u = new URL(location.href); if (TEST) u.searchParams.delete("test"); else u.searchParams.set("test", "1");
  a.href = u.href; a.textContent = TEST ? "Leave testing" : "Testing"; a.title = TEST ? "Back to your real run" : "A separate save for trying builds and any stage of the game";
  $("back").before(a);
  if (TEST) {
    const t = mountTest({ s, $, restat, save,
      toFight: () => { s.phase = "fight"; s.reworking = false; pauseT = 0; startWave(); },
      toBench: () => { s.phase = "build"; fight = null; pauseT = 0; held = null; surge = null; swept = 0; } });
    const lbl = document.createElement("span"); lbl.className = "testbadge"; lbl.textContent = "Test save"; document.querySelector(".bar h1").after(lbl);
  }
}
