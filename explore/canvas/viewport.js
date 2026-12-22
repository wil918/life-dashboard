// The canvas's coordinate system, from the fashion tool: one transform (translate + scale) on one
// world layer. Everything on the canvas sits in that layer at world coordinates, so a pan or zoom
// moves a single element and nothing redraws. "Screen" always means clientX/clientY.
//   screen = world * scale + t + container corner
import { h } from "../ui.js";

export const MIN_SCALE = 0.1, MAX_SCALE = 4;
const ZOOM_PER_LINE = 0.12;
const PAN_THRESHOLD = 3; // a press has to travel this far before it is a pan and not a click
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// Mouse wheels, trackpads and Firefox report wheel deltas in different units.
const wheelLines = (e) => (e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * 10 : e.deltaY / 53);
export const isTyping = (t = document.activeElement) => t instanceof Element && !!t.closest('input, textarea, select, [contenteditable="true"]');

export function createViewport(container) {
  container.classList.add("canvas-viewport");
  const world = h("div.canvas-world");
  container.append(world);
  let tx = 0, ty = 0, scale = 1;
  let pan = null, panKey = false;
  let marquee = null, draw = null; // first refusal on a press, set by nodes.js
  const listeners = new Set();

  function apply() {
    world.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    // The buttons on each item cancel the zoom with this, so they stay the same size on screen.
    world.style.setProperty("--inv", String(1 / scale));
    for (const f of listeners) f(scale);
  }
  const corner = () => container.getBoundingClientRect();
  function toWorld(cx, cy) { const r = corner(); return { x: (cx - r.left - tx) / scale, y: (cy - r.top - ty) / scale }; }
  function toScreen(x, y) { const r = corner(); return { x: x * scale + tx + r.left, y: y * scale + ty + r.top }; }
  function centre() { const r = corner(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

  /** Zoom keeping whatever is under (cx, cy) under it. */
  function zoomAt(cx, cy, factor) {
    const r = corner(), at = toWorld(cx, cy);
    scale = clamp(scale * factor, MIN_SCALE, MAX_SCALE);
    tx = cx - r.left - at.x * scale; ty = cy - r.top - at.y * scale;
    apply();
  }
  /** Bring a world box into view, zooming out if it needs it but never in past life size. */
  function fit(b, margin = 60) {
    if (!b) { tx = ty = 0; scale = 1; return apply(); }
    const r = corner();
    scale = clamp(Math.min(1, (r.width - margin * 2) / b.w, (r.height - margin * 2) / b.h), MIN_SCALE, MAX_SCALE);
    tx = (r.width - b.w * scale) / 2 - b.x * scale; ty = (r.height - b.h * scale) / 2 - b.y * scale;
    apply();
  }

  const isEmpty = (t) => t === world || t === container;
  function down(e) {
    if (!e.isPrimary || pan) return;
    if (e.button === 0 && !panKey && draw && isEmpty(e.target) && draw(e)) return;
    if ((e.button === 1 || (e.button === 0 && e.shiftKey)) && marquee) { e.preventDefault(); marquee(e); return; }
    if (e.button !== 0 || !(panKey || isEmpty(e.target))) return;
    pan = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false };
    container.setPointerCapture(e.pointerId);
  }
  // With space held, a drag anywhere pans, even one that starts on an item: stop it before the item sees it.
  function downCapture(e) { if (panKey && e.button === 0) { e.stopPropagation(); down(e); } }
  function move(e) {
    if (!pan || e.pointerId !== pan.id) return;
    if (!pan.on) {
      if (Math.hypot(e.clientX - pan.x0, e.clientY - pan.y0) < PAN_THRESHOLD) return;
      pan.on = true; container.classList.add("is-panning");
    }
    tx += e.clientX - pan.x; ty += e.clientY - pan.y;
    pan.x = e.clientX; pan.y = e.clientY;
    apply();
  }
  function up(e) {
    if (!pan || e.pointerId !== pan.id) return;
    if (pan.on && e.type === "pointerup") move(e);
    pan = null; container.classList.remove("is-panning");
  }
  function wheel(e) { e.preventDefault(); const n = wheelLines(e); if (n) zoomAt(e.clientX, e.clientY, Math.exp(-n * ZOOM_PER_LINE)); }
  function setPanKey(on) { panKey = on; container.classList.toggle("is-pan-ready", on); }
  function keydown(e) {
    // Space stays a character while typing, and still presses a button reached with Tab.
    if (e.code !== "Space" || isTyping(e.target) || e.target.matches?.("button:focus-visible, a:focus-visible") || document.querySelector("dialog[open]")) return;
    e.preventDefault();
    if (!e.repeat) setPanKey(true);
  }
  function keyup(e) { if (e.code === "Space") setPanKey(false); }
  const blur = () => setPanKey(false);

  container.addEventListener("pointerdown", downCapture, true);
  container.addEventListener("pointerdown", down);
  container.addEventListener("pointermove", move);
  container.addEventListener("pointerup", up);
  container.addEventListener("pointercancel", up);
  container.addEventListener("wheel", wheel, { passive: false });
  addEventListener("keydown", keydown); addEventListener("keyup", keyup); addEventListener("blur", blur);
  apply();

  return {
    world, container, toWorld, toScreen, centre, fit,
    zoomBy(f) { const c = centre(); zoomAt(c.x, c.y, f); },
    onChange(f) { listeners.add(f); f(scale); },
    onMarquee(f) { marquee = f; },
    onDraw(f) { draw = f; },
    destroy() { removeEventListener("keydown", keydown); removeEventListener("keyup", keyup); removeEventListener("blur", blur); },
  };
}
