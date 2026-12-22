// Free time, term dates and practice totals. Pure logic (no DOM), tested by test_suggest.mjs.
// Free time comes from the shared timetable (the fashion tool's commitments, the same
// list the food planner reads), turned into busy blocks with the planner's own helper.
import { commitmentsToBlocks, detectTerms, inTerm, weekStartOf } from "../food/planner.js";

const toMin = (s) => { const [a, b] = String(s || "0:0").split(":").map(Number); return a * 60 + (b || 0); };

/** Free windows on `day` (a Date) between the availability hours, around timetable commitments. */
export function freeWindows(commitments, day, avail = {}) {
  const startOfWeek = weekStartOf(day), dow = day.getDay();
  const blocks = commitmentsToBlocks(commitments || [], startOfWeek).filter((b) => b.day === dow).sort((a, b) => a.start - b.start);
  const from = toMin(avail.day_start || "08:00"), to = toMin(avail.day_end || "22:00"), gap = avail.min_gap || 15;
  if (avail.weekend === false && (dow === 0 || dow === 6)) return [];
  const out = [];
  let t = from;
  for (const b of blocks) {
    if (b.end <= t) continue;
    if (b.start > t) out.push({ start: t, end: Math.min(b.start, to), before: b.title });
    t = Math.max(t, b.end);
    if (t >= to) break;
  }
  if (t < to) out.push({ start: t, end: to, before: null });
  return out.filter((w) => w.end - w.start >= gap);
}

/** The free window you're in now (or the next one today), with minutes left. */
export function freeNow(windows, nowMin) {
  const cur = windows.find((w) => w.start <= nowMin && nowMin < w.end);
  if (cur) return { now: true, minutes: cur.end - nowMin, until: cur.end, before: cur.before };
  const next = windows.find((w) => w.start > nowMin);
  return next ? { now: false, minutes: next.end - next.start, from: next.start, until: next.end, before: next.before } : null;
}

export function termToday(commitments, today = new Date()) {
  const terms = detectTerms(commitments || []);
  return { inTerm: inTerm(today, terms), terms };
}

/** Do ambitious projects rest? In term mode they do, and in custom mode when you say so. They keep their place. */
export function ambitiousRest(prefs) {
  return prefs?.mode === "term" || (prefs?.mode === "custom" && !prefs.custom?.ambitious);
}

/** Time and practice over a period, without streaks. */
export function practiceStats(s, sinceIso) {
  const done = s.sessions.filter((x) => x.status === "done" && (!sinceIso || (x.date || "") >= sinceIso));
  const skills = new Set(done.map((x) => x.skill_id).filter(Boolean));
  const projects = new Set(done.map((x) => x.project_id).filter(Boolean));
  for (const t of s.tasks) if (t.completed_at && (!sinceIso || t.completed_at.slice(0, 10) >= sinceIso)) projects.add(t.project_id);
  const techniques = s.exercises.filter((e) => e.status === "done" && e.kind === "exercise" && (!sinceIso || (e.done_at || "").slice(0, 10) >= sinceIso)).length;
  const interests = new Set(done.map((x) => x.interest_id).filter(Boolean));
  return { sessions: done.length, minutes: done.reduce((a, x) => a + (x.duration_min || 0), 0), skills: skills.size,
    techniques, projects: projects.size, interests: interests.size };
}
