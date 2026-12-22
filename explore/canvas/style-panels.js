// The small floating editors for a selected connection and a selected shape. nodes.js decides when
// they show and where; these only render a style and report what changed.
import { h } from "../ui.js";

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  line: svg("M4 12h16"), target: svg("M4 12h14M13 6l6 6-6 6"), source: svg("M6 12h14M11 6l-6 6 6 6"),
  curved: svg("M4 18C10 18 8 6 20 6"), reset: svg("M4 4v6h6M4.5 15a8 8 0 1 0 2-8.9L4 10"), none: svg("M5 5h14v14H5zM5 19L19 5"),
};
export const SHAPE_STYLE = { fill: "#c9c2b4", stroke: "#2a2a28", strokeWidth: 2 };

const iconBtn = (icon, label, onclick) => h("button.canvas-tool", { type: "button", title: label, "aria-label": label, html: ICON[icon], onclick });
function colour(label, oninput) { return h("input.canvas-swatch", { type: "color", title: label, "aria-label": label, oninput: (e) => oninput(e.target.value) }); }

function panel(container, cls, build) {
  const el = h("div.canvas-panel" + cls, { hidden: true });
  container.append(el);
  let id = null;
  const place = (at) => { if (at && !el.hidden) { el.style.left = at.x + "px"; el.style.top = Math.max(at.y, 120) + "px"; } };
  const render = build(el, () => id);
  return {
    show(newId, style, at) { id = newId; render(style || {}); el.hidden = false; place(at); },
    place,
    hide() { el.hidden = true; id = null; },
  };
}

export function edgePanel(container, onChange) {
  return panel(container, "", (el, id) => {
    let st = {};
    const change = (patch) => { st = { ...st, ...patch }; onChange(id(), patch); render(st); };
    const swatch = colour("Line colour", (v) => change({ colour: v }));
    const reset = iconBtn("reset", "Default colour", () => change({ colour: null }));
    const pick = (key, value, icon, label) => { const b = iconBtn(icon, label, () => change({ [key]: value })); b.dataset.key = key; b.dataset.value = value; return b; };
    const arrows = [pick("arrowhead", "none", "line", "No arrowhead"), pick("arrowhead", "target", "target", "Arrow at the end"), pick("arrowhead", "source", "source", "Arrow at the start")];
    const shapes = [pick("shape", "straight", "line", "Straight"), pick("shape", "curved", "curved", "Curved")];
    el.append(swatch, reset, h("span.canvas-sep"), ...arrows, h("span.canvas-sep"), ...shapes);
    function render(style) {
      st = style;
      swatch.value = st.colour || "#343432"; reset.disabled = !st.colour;
      const now = { arrowhead: st.arrowhead || "none", shape: st.shape || "straight" };
      for (const b of [...arrows, ...shapes]) { const on = now[b.dataset.key] === b.dataset.value; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
    }
    return render;
  });
}

export function shapePanel(container, onChange) {
  return panel(container, ".canvas-shape-panel", (el, id) => {
    let st = {};
    const change = (patch) => { st = { ...st, ...patch }; onChange(id(), patch); render(st); };
    const fill = colour("Fill", (v) => change({ fill: v })), noFill = iconBtn("none", "No fill", () => change({ fill: null }));
    const stroke = colour("Outline", (v) => change({ stroke: v })), noStroke = iconBtn("none", "No outline", () => change({ stroke: null }));
    const width = h("input.canvas-width", { type: "number", min: 1, max: 40, "aria-label": "Outline width", title: "Outline width",
      oninput: (e) => { const n = Number(e.target.value); if (n >= 1) onChange(id(), { strokeWidth: Math.min(40, n) }); } });
    el.append(h("span", {}, "Fill"), fill, noFill, h("span.canvas-sep"), h("span", {}, "Outline"), stroke, noStroke, width);
    function render(style) {
      st = style;
      fill.value = st.fill || SHAPE_STYLE.fill; noFill.classList.toggle("on", !st.fill);
      stroke.value = st.stroke || SHAPE_STYLE.stroke; noStroke.classList.toggle("on", !st.stroke);
      width.value = st.strokeWidth || SHAPE_STYLE.strokeWidth; width.disabled = !st.stroke;
    }
    return render;
  });
}
