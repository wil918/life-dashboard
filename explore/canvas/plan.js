// The project's plan as a cascade: one column of task cards per stage, each task a step down and
// across from the one before, joined in order. Only works out what has to change; nodes.js applies
// it. Pressing Plan again after the plan has changed adds what is new and redraws the order.
// Cards still in their step make room for a new one; cards moved by hand stay where they were put.
const STEP = 44, GAP = 34;           // a card to the next one
const COLUMN_GAP = 90, DROP = 60;    // a stage to the next one
const LONGEST = 8;                   // cards in a column before it starts another
const CLEAR = 120;                   // to what is on the canvas already
const HEADING = { w: 230, h: 50 };

const byPosition = (a, b) => a.position - b.position;
const overlaps = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** The order the Plan tab shows: stage by stage, then tasks without a stage. */
export function planGroups(stages, tasks) {
  const loose = tasks.filter((t) => !stages.some((m) => m.id === t.milestone_id)).sort(byPosition);
  return [
    ...[...stages].sort(byPosition).map((m) => ({ id: m.id, title: m.title, tasks: tasks.filter((t) => t.milestone_id === m.id).sort(byPosition) })),
    { id: "none", title: stages.length ? "Not in a stage" : "", tasks: loose },
  ].filter((g) => g.tasks.length);
}

/**
 * nodes and edges are what is on the canvas; card is a card's size.
 * Returns { add: [{ key, fields }], move: [{ id, box }], link: [[from, to]], unlink: [edge], cards: [...] }. from, to and
 * cards are the ids of items on the canvas, or keys of ones in add.
 */
export function planChanges({ stages, tasks, nodes, edges, card }) {
  const groups = planGroups(stages, tasks), planEdges = edges.filter((e) => e.style?.plan);
  const inPlan = new Set(planEdges.flatMap((e) => [e.source_id, e.target_id]));
  const placed = new Map(); // task id -> its card; the one already in the cascade if there are two
  for (const n of nodes) if (n.kind === "card" && n.entity_type === "task" && (!placed.has(n.entity_id) || inPlan.has(n.id))) placed.set(n.entity_id, n);

  const boxes = [...nodes], add = [], move = [];
  function put(key, fields) { add.push({ key, fields }); boxes.push(fields); return fields; }
  const cardFor = (t, at) => put("task:" + t.id, { kind: "card", entity_type: "task", entity_id: t.id, ...card, ...at });
  function freeSpot(at) {
    const box = { ...at, ...card };
    for (let hit; (hit = boxes.find((b) => overlaps(box, b)));) box.x = hit.x + hit.w + GAP;
    return { x: box.x, y: box.y };
  }

  const below = (b) => ({ x: b.x + STEP, y: b.y + b.h + GAP });
  const inStep = (a, b) => Math.abs(b.x - below(a).x) < 1 && Math.abs(b.y - below(a).y) < 1;
  /** Moves the cards that follow on in step from this spot one step along; false if something is in the way. */
  function makeRoom(spot, following) {
    const shift = [];
    for (const c of following) {
      if (c.locked || !c.id || (shift.length ? !inStep(shift.at(-1), c) : Math.abs(c.x - spot.x) > 1 || Math.abs(c.y - spot.y) > 1)) break;
      shift.push(c);
    }
    const moved = shift.map((c) => ({ ...c, ...below(c) }));
    const others = boxes.filter((b) => !shift.includes(b));
    if (!shift.length || [{ ...spot, ...card }, ...moved].some((m) => others.some((o) => overlaps(m, o)))) return false;
    moved.forEach((m, i) => {
      boxes[boxes.indexOf(shift[i])] = m; placed.set(m.entity_id, m);
      const box = { x: m.x, y: m.y, w: m.w, h: m.h }, earlier = move.find((o) => o.id === m.id);
      if (earlier) earlier.box = box; else move.push({ id: m.id, box });
    });
    return true;
  }

  let x = nodes.length ? Math.max(...nodes.map((n) => n.x + n.w)) + CLEAR : 0;
  let y = nodes.length ? Math.min(...nodes.map((n) => n.y)) : 0;
  for (const g of groups) {
    const missing = g.tasks.filter((t) => !placed.has(t.id));
    if (!missing.length) continue;
    if (g.tasks.some((t) => inPlan.has(placed.get(t.id)?.id))) {
      // The stage is there already: a new task goes under the one before it, or above the one after.
      const added = new Map(), at = (t) => t && (placed.get(t.id) || added.get(t.id));
      g.tasks.forEach((t, i) => {
        if (at(t)) return;
        const before = at(g.tasks[i - 1]), following = g.tasks.slice(i).map(at).filter(Boolean);
        const spot = before ? below(before) : { x: following[0].x, y: following[0].y };
        added.set(t.id, cardFor(t, makeRoom(spot, following) ? spot : freeSpot(spot)));
      });
      continue;
    }
    const headed = nodes.some((n) => n.config?.stage === g.id);
    if (g.title && !headed) put("stage:" + g.id, { kind: "text", content: g.title, config: { stage: g.id }, ...HEADING, x, y });
    const top = g.title ? HEADING.h + 6 : 0;
    for (let i = 0; i < missing.length; i += LONGEST) {
      const column = missing.slice(i, i + LONGEST);
      column.forEach((t, k) => cardFor(t, { x: x + k * STEP, y: y + top + k * (card.h + GAP) }));
      x += card.w + (column.length - 1) * STEP + COLUMN_GAP; y += DROP;
    }
  }

  const cards = groups.flatMap((g) => g.tasks).map((t) => placed.get(t.id)?.id || "task:" + t.id);
  const pairs = cards.slice(1).map((to, i) => [cards[i], to]);
  const joined = (a, b) => edges.some((e) => (e.source_id === a && e.target_id === b) || (e.source_id === b && e.target_id === a));
  const unlink = planEdges.filter((e) => !pairs.some(([a, b]) => a === e.source_id && b === e.target_id));
  // A link the other way round is only in the way if it is the user's own; the plan's own is redrawn.
  const link = pairs.filter(([a, b]) => !joined(a, b) || unlink.some((e) => e.source_id === b && e.target_id === a));
  return { add, move, link, unlink, cards };
}
