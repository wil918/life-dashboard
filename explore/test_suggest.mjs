// node explore/test_suggest.mjs
import assert from "node:assert/strict";
import { freeWindows, freeNow, ambitiousRest, practiceStats } from "./suggest.js";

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
assert.equal(ambitiousRest({ mode: "break" }), false);
assert.equal(ambitiousRest({ mode: "term" }), true);
assert.equal(ambitiousRest({ mode: "custom", custom: { ambitious: true } }), false);
assert.equal(ambitiousRest({ mode: "custom", custom: { ambitious: false } }), true);

// practice stats without streaks
const s = { tasks: [{ id: "t1", project_id: "p1", completed_at: "2026-12-11T10:00:00Z" }], exercises: [] };
s.sessions = [{ status: "done", date: "2026-12-10", duration_min: 30, skill_id: "k1", project_id: "p1", interest_id: "i1" },
  { status: "done", date: "2026-10-01", duration_min: 60, skill_id: "k2" }, { status: "planned", date: null }];
const st = practiceStats(s, "2026-11-15");
assert.deepEqual([st.sessions, st.minutes, st.skills, st.projects], [1, 30, 1, 1]);
assert.equal(practiceStats(s, null).minutes, 90);
console.log("suggest tests passed");
