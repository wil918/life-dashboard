// node explore/test_suggest.mjs
import assert from "node:assert/strict";
import { freeWindows, freeNow, activities, bucketed, modeLimits, quietProjects, practiceStats, bucketOf } from "./suggest.js";

const day = new Date(2026, 11, 15); // a Tuesday
const c = (s, e, title = "Lecture") => ({ title, start: `2026-12-15T${s}:00`, end: `2026-12-15T${e}:00` });

// free windows around the timetable, inside the availability hours
let w = freeWindows([c("10:00", "12:00"), c("14:00", "15:00")], day, { day_start: "08:00", day_end: "22:00", min_gap: 15 });
assert.deepEqual(w.map((x) => [x.start, x.end]), [[480, 600], [720, 840], [900, 1320]]);
assert.equal(w[0].before, "Lecture");
// a gap shorter than min_gap is dropped
w = freeWindows([c("08:00", "10:00"), c("10:10", "11:00")], day, { day_start: "08:00", day_end: "12:00", min_gap: 15 });
assert.deepEqual(w.map((x) => [x.start, x.end]), [[660, 720]]);
// weekends off
assert.equal(freeWindows([], new Date(2026, 11, 19), { day_start: "08:00", day_end: "22:00", weekend: false }).length, 0);
// free now / next
const fw = [{ start: 480, end: 600, before: "Lecture" }, { start: 720, end: 840 }];
assert.deepEqual(freeNow(fw, 500), { now: true, minutes: 100, until: 600, before: "Lecture" });
assert.equal(freeNow(fw, 650).from, 720);
assert.equal(freeNow(fw, 900), null);

// modes
assert.equal(modeLimits({ mode: "term" }).ambitious, false);
assert.equal(modeLimits({ mode: "custom", custom: { max_minutes: 40, ambitious: true, suggestions: 3 } }).maxMinutes, 40);
assert.equal(bucketOf(10).key, "5");
assert.equal(bucketOf(200).key, "120");

// activities from projects, exercises, reading and casual practice
const s = {
  links: { project_interests: [["p1", "i1"]] },
  projects: [
    { id: "p1", title: "Cardholder", kind: "small", status: "in_progress", summary: { next_task: { id: "t1" } }, last_activity_at: "2026-12-01T10:00:00Z" },
    { id: "p2", title: "Bag", kind: "ambitious", status: "in_progress", summary: { next_task: { id: "t3" } }, last_activity_at: "2026-12-14T10:00:00Z" },
    { id: "p3", title: "Lamp", kind: "small", status: "paused", summary: { next_task: null }, last_activity_at: "2026-01-01T10:00:00Z" },
  ],
  tasks: [
    { id: "t1", project_id: "p1", title: "Cut pieces", status: "ready", estimate_min: 40 },
    { id: "t2", project_id: "p1", title: "Stitch", status: "blocked", estimate_min: 90 },
    { id: "t3", project_id: "p2", title: "Pattern", status: "not_started", estimate_min: 120 },
  ],
  pathways: [{ id: "w1", title: "Electronics", status: "active", interest_id: "i2" }],
  stages: [{ id: "s1", pathway_id: "w1" }],
  exercises: [
    { id: "e1", title: "Ohm's law", kind: "concept", stage_id: "s1", status: "not_started" },
    { id: "e2", title: "Second concept", kind: "concept", stage_id: "s1", status: "not_started" },
    { id: "e3", title: "Strap test piece", kind: "exercise", task_id: "t2", status: "not_started", estimate_min: 45 },
  ],
  resources: [{ id: "r1", title: "Man and His Symbols", reading_status: "reading", current_position: "p. 40" }],
  interests: [{ id: "i1", name: "Drawing", status: "casual" }, { id: "i3", name: "Electroplating", status: "exploring" }],
  sessions: [], 
};
let a = activities(s, { mode: "break" });
const ids = a.map((x) => x.id);
assert.ok(ids.includes("t:t1") && ids.includes("t:t3"), "next tasks of live projects");
assert.ok(!ids.includes("t:t2"), "blocked tasks are not offered");
assert.ok(ids.includes("e:e3"), "the practice piece for a blocked task is offered");
assert.ok(ids.includes("e:e1") && !ids.includes("e:e2"), "one item per pathway stage");
assert.ok(ids.includes("r:r1") && ids.includes("i:i1") && !ids.includes("i:i3"));
a = activities(s, { mode: "term" });
assert.ok(!a.some((x) => x.id === "t:t3"), "ambitious projects rest in term mode");
assert.ok(a.every((x) => x.minutes <= 60));
const b = bucketed(activities(s, { mode: "term" }), { mode: "term" });
assert.ok(b.reduce((n, x) => n + x.items.length, 0) <= 4);
assert.equal(bucketed(activities(s, { mode: "break" }), { mode: "break" }, 20).flatMap((x) => x.items).every((x) => x.minutes <= 20), true);

// quiet projects: never paused ones, and only past the threshold
const q = quietProjects(s, 7, new Date("2026-12-15T12:00:00Z").getTime());
assert.deepEqual(q.map((p) => p.id), ["p1"]);

// practice stats without streaks
s.sessions = [{ status: "done", date: "2026-12-10", duration_min: 30, skill_id: "k1", project_id: "p1", interest_id: "i1" },
  { status: "done", date: "2026-10-01", duration_min: 60, skill_id: "k2" }, { status: "planned", date: null }];
s.tasks[0].completed_at = "2026-12-11T10:00:00Z";
const st = practiceStats(s, "2026-11-15");
assert.deepEqual([st.sessions, st.minutes, st.skills, st.projects], [1, 30, 1, 1]);
assert.equal(practiceStats(s, null).minutes, 90);
console.log("suggest tests passed");
