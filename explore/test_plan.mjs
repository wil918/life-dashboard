// node explore/test_plan.mjs
import assert from "node:assert/strict";
import { planChanges, planGroups } from "./canvas/plan.js";

const card = { w: 230, h: 96 };
const stages = [{ id: "b", title: "Build", position: 1 }, { id: "a", title: "Design", position: 0 }, { id: "empty", title: "Later", position: 2 }];
const task = (id, milestone_id, position) => ({ id, milestone_id, position });
const tasks = [task("t3", "b", 0), task("t2", "a", 1), task("t1", "a", 0), task("t4", null, 0)];
const clear = (boxes) => boxes.every((a, i) => boxes.every((b, k) => i === k || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
/** What the canvas holds once the changes are made. */
function apply({ nodes, edges }, c) {
  const kept = edges.filter((e) => !c.unlink.includes(e));
  return { nodes: [...nodes.map((n) => ({ ...n, ...c.move.find((m) => m.id === n.id)?.box })), ...c.add.map(({ key, fields }) => ({ id: key, ...fields }))],
    edges: [...kept, ...c.link.map(([source_id, target_id]) => ({ id: source_id + target_id, source_id, target_id, style: { plan: true } }))] };
}

// stage by stage, then the tasks without one; an empty stage is left out
assert.deepEqual(planGroups(stages, tasks).map((g) => [g.title, g.tasks.map((t) => t.id)]), [["Design", ["t1", "t2"]], ["Build", ["t3"]], ["Not in a stage", ["t4"]]]);

// a first press: headings and cards, joined in order, nothing overlapping
let c = planChanges({ stages, tasks, nodes: [], edges: [], card });
assert.deepEqual(c.link, [["task:t1", "task:t2"], ["task:t2", "task:t3"], ["task:t3", "task:t4"]]);
assert.equal(c.add.filter((a) => a.fields.kind === "text").length, 3);
let board = apply({ nodes: [], edges: [] }, c);
assert.ok(clear(board.nodes));
const [one, two] = ["task:t1", "task:t2"].map((id) => board.nodes.find((n) => n.id === id));
assert.ok(two.x > one.x && two.y > one.y + one.h);

// pressing again changes nothing
c = planChanges({ stages, tasks, ...board, card });
assert.deepEqual([c.add, c.link, c.unlink], [[], [], []]);

// a new task between two goes in its step, the one after makes room, and the order is redrawn round it
const more = [task("t1", "a", 0), task("new", "a", 1), task("t2", "a", 2), task("t3", "b", 0), task("t4", null, 0)];
c = planChanges({ stages, tasks: more, ...board, card });
assert.deepEqual(c.add.map((a) => a.key), ["task:new"]);
assert.deepEqual(c.link, [["task:t1", "task:new"], ["task:new", "task:t2"]]);
assert.deepEqual(c.move.map((m) => m.id), ["task:t2"]);
assert.deepEqual([c.add[0].fields.x, c.add[0].fields.y], [two.x, two.y]);
assert.deepEqual(c.unlink.map((e) => [e.source_id, e.target_id]), [["task:t1", "task:t2"]]);
assert.ok(clear(apply(board, c).nodes));

// the same with two new ones, and with one at the very start
c = planChanges({ stages, tasks: [task("n0", "a", -1), task("t1", "a", 0), task("n1", "a", 0.3), task("n2", "a", 0.6), task("t2", "a", 1), task("t3", "b", 0), task("t4", null, 0)], ...board, card });
let after = apply(board, c);
assert.ok(clear(after.nodes));
assert.deepEqual(["n0", "t1", "n1", "n2", "t2"].map((id) => after.nodes.find((n) => n.id === "task:" + id).x), [0, 44, 88, 132, 176]);

// a card moved by hand or locked stays put, and the new one finds a free place
for (const own of [{ x: two.x + 15 }, { locked: true }]) {
  const held = { ...board, nodes: board.nodes.map((n) => (n.id === "task:t2" ? { ...n, ...own } : n)) };
  c = planChanges({ stages, tasks: more, ...held, card });
  assert.deepEqual(c.move, []);
  assert.ok(clear(apply(held, c).nodes));
}

// two tasks swapped: the plan's own line is turned round
c = planChanges({ stages, tasks: [task("t1", "a", 1), task("t2", "a", 0), task("t3", "b", 0), task("t4", null, 0)], ...board, card });
assert.deepEqual(c.link, [["task:t2", "task:t1"], ["task:t1", "task:t3"]]);
assert.equal(c.unlink.length, 2);

// what is there already is kept clear of; a card placed by hand is used where it is; the user's own lines stay
const mine = { nodes: [{ id: "pic", kind: "image", x: -50, y: 20, w: 400, h: 300 }, { id: "hand", kind: "card", entity_type: "task", entity_id: "t2", x: 0, y: 900, ...card }], edges: [{ id: "e", source_id: "pic", target_id: "hand", style: {} }] };
c = planChanges({ stages, tasks, ...mine, card });
assert.ok(!c.add.some((a) => a.key === "task:t2"));
assert.deepEqual(c.link[0], ["task:t1", "hand"]);
assert.deepEqual(c.unlink, []);
assert.ok(clear(apply(mine, c).nodes));

// a long list without stages has no heading and folds into columns
const long = Array.from({ length: 20 }, (_, i) => task("n" + i, null, i));
c = planChanges({ stages: [], tasks: long, nodes: [], edges: [], card });
assert.equal(c.add.length, 20);
assert.ok(clear(c.add.map((a) => a.fields)));
assert.ok(Math.max(...c.add.map((a) => a.fields.y)) < 1200);
console.log("ok");
