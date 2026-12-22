// The lines between items: one SVG inside the world layer, so the viewport's transform carries it.
// Each connection is a thin visible path over a wide invisible one that can be clicked. A line with
// no colour of its own follows --edge-line. Arrowheads are one marker per edge because a marker
// can't reliably inherit the colour of the line that uses it.
const NS = "http://www.w3.org/2000/svg";
const svgEl = (tag, attrs = {}) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

function pathD(a, b, curved) {
  if (!curved) return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  // Leave and arrive along whichever axis the line mostly travels.
  const dx = b.x - a.x, dy = b.y - a.y, across = a.across || Math.abs(dx) >= Math.abs(dy);
  const c1 = across ? { x: a.x + dx / 2, y: a.y } : { x: a.x, y: a.y + dy / 2 };
  const c2 = across ? { x: b.x - dx / 2, y: b.y } : { x: b.x, y: b.y - dy / 2 };
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`;
}

export function createEdges(world, onSelect) {
  const svg = svgEl("svg", { class: "canvas-edges", width: 1, height: 1 });
  const defs = svgEl("defs");
  const draft = svgEl("line", { class: "canvas-edge-draft", "vector-effect": "non-scaling-stroke" });
  draft.style.display = "none";
  svg.append(defs, draft); world.append(svg);
  const entries = new Map(); // id -> { edge, group, hit, line, marker, from, to }
  let selected = null;

  function redraw(en) {
    const st = en.edge.style, d = pathD(en.from, en.to, st.shape === "curved");
    en.hit.setAttribute("d", d); en.line.setAttribute("d", d);
    en.line.style.stroke = st.colour || "";
    en.marker.style.color = st.colour || "var(--edge-line)";
    en.line.removeAttribute("marker-start"); en.line.removeAttribute("marker-end");
    const end = { source: "marker-start", target: "marker-end" }[st.arrowhead];
    if (end) en.line.setAttribute(end, `url(#${en.marker.id})`);
  }
  return {
    add(edge, from, to) {
      edge.style ||= {};
      const marker = svgEl("marker", { id: "canvas-arrow-" + edge.id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: "userSpaceOnUse", orient: "auto-start-reverse" });
      marker.append(svgEl("path", { d: "M0,0 L10,5 L0,10 z", fill: "currentColor" }));
      defs.append(marker);
      const group = svgEl("g", { class: "canvas-edge" });
      const hit = svgEl("path", { class: "canvas-edge-hit", "vector-effect": "non-scaling-stroke" });
      const line = svgEl("path", { class: "canvas-edge-line", "vector-effect": "non-scaling-stroke" });
      group.append(hit, line); svg.insertBefore(group, draft);
      group.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || e.shiftKey) return; // that's a box selection
        e.stopPropagation(); onSelect(edge.id);
      });
      const en = { edge, group, hit, line, marker, from, to };
      entries.set(edge.id, en); redraw(en);
    },
    move(id, from, to) { const en = entries.get(id); if (en) { en.from = from; en.to = to; redraw(en); } },
    setStyle(id, patch) { const en = entries.get(id); if (!en) return null; en.edge.style = { ...en.edge.style, ...patch }; redraw(en); return en.edge.style; },
    remove(id) { const en = entries.get(id); if (!en) return; en.group.remove(); en.marker.remove(); entries.delete(id); if (selected === id) selected = null; },
    select(id) { entries.get(selected)?.group.classList.remove("is-selected"); selected = id; entries.get(id)?.group.classList.add("is-selected"); },
    get: (id) => entries.get(id)?.edge || null,
    all: () => [...entries.values()].map((en) => en.edge),
    showDraft(a, b) { for (const [k, v] of Object.entries({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })) draft.setAttribute(k, v); draft.style.display = ""; },
    hideDraft() { draft.style.display = "none"; },
  };
}
