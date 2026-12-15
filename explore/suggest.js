// What could I do with the time I have? Pure logic (no DOM), tested by test_suggest.mjs.
// Free time comes from the shared timetable (the fashion tool's commitments, the same
// list the food planner reads), turned into busy blocks with the planner's own helper.
import { commitmentsToBlocks, detectTerms, inTerm, weekStartOf } from "../food/planner.js";

export const BUCKETS = [
  { key: "5", label: "5–15 min", min: 0, max: 15 },
  { key: "15", label: "15–30 min", min: 16, max: 30 },
  { key: "30", label: "30–60 min", min: 31, max: 60 },
  { key: "60", label: "1–2 hours", min: 61, max: 120 },
  { key: "120", label: "Longer sessions", min: 121, max: Infinity },
];
export const bucketOf = (m) => BUCKETS.find((b) => m >= b.min && m <= b.max) || BUCKETS[0];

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

/** Limits for the current mode: break = development, term = maintenance, custom = the user's numbers. */
export function modeLimits(prefs) {
  const mode = prefs?.mode || "break";
  if (mode === "term") return { mode, maxMinutes: 60, ambitious: false, count: 4 };
  if (mode === "custom") {
    const c = prefs.custom || {};
    return { mode, maxMinutes: c.max_minutes || 90, ambitious: !!c.ambitious, count: c.suggestions || 6 };
  }
  return { mode, maxMinutes: Infinity, ambitious: true, count: 12 };
}

const LIVE = new Set(["planning", "ready", "in_progress", "learning_required", "blocked"]);
const DEFAULT_MIN = { exercise: 30, small: 60, ambitious: 90 };

/**
 * Activities you could start now, from projects (next tasks), learning (open exercises),
 * reading in progress and casual practices. Nothing is scheduled; these are just offers.
 */
export function activities(s, prefs) {
  const lim = modeLimits(prefs);
  const out = [];
  const interestOf = (pid) => s.links.project_interests.filter((p) => p[0] === pid).map((p) => p[1]);
  const projects = s.projects.filter((p) => LIVE.has(p.status) && (lim.ambitious || p.kind !== "ambitious"));
  const usedTasks = new Set();
  for (const p of projects) {
    const tasks = s.tasks.filter((t) => t.project_id === p.id);
    const next = p.summary?.next_task;
    const cands = [next && tasks.find((t) => t.id === next.id), ...tasks.filter((t) => t.status === "ready")].filter(Boolean);
    for (const t of cands) {
      if (usedTasks.has(t.id) || t.status === "completed" || t.status === "blocked") continue;
      if (t.status === "learning_required") continue; // its exercises are offered instead
      usedTasks.add(t.id);
      const minutes = t.estimate_min || DEFAULT_MIN[p.kind] || 60;
      out.push({ id: "t:" + t.id, title: t.title, source: p.title, kind: "project", minutes,
        ref: { task_id: t.id, project_id: p.id, skill_id: t.skill_id, interest_id: interestOf(p.id)[0] || null },
        weight: (t.id === next?.id ? 3 : 1) + (p.status === "in_progress" ? 2 : 0) });
    }
  }
  const livePathways = new Set(s.pathways.filter((w) => w.status === "active").map((w) => w.id));
  const stagePath = Object.fromEntries(s.stages.map((x) => [x.id, x.pathway_id]));
  const seenStage = new Set();
  for (const e of s.exercises) {
    if (e.status === "done") continue;
    const pw = e.stage_id && stagePath[e.stage_id];
    const fromTask = e.task_id && s.tasks.find((t) => t.id === e.task_id && t.status !== "completed" &&
      LIVE.has(s.projects.find((p) => p.id === t.project_id)?.status));
    if (!fromTask && !(pw && livePathways.has(pw))) continue;
    if (!fromTask && seenStage.has(e.stage_id)) continue; // one item per pathway stage at a time
    if (e.stage_id) seenStage.add(e.stage_id);
    const pathway = pw && s.pathways.find((w) => w.id === pw);
    out.push({ id: "e:" + e.id, title: e.title, source: fromTask ? "To get unstuck: " + fromTask.title : pathway?.title || "Learning",
      kind: e.kind === "concept" ? "learn" : "exercise", minutes: e.estimate_min || (e.kind === "concept" ? 20 : 45),
      ref: { exercise_id: e.id, skill_id: e.skill_id, project_id: e.project_id, interest_id: pathway?.interest_id || null },
      weight: fromTask ? 4 : 2 });
  }
  for (const r of s.resources) {
    if (r.reading_status !== "reading") continue;
    out.push({ id: "r:" + r.id, title: "Read " + r.title, source: r.current_position ? "From " + r.current_position : r.author || "Library",
      kind: "reading", minutes: 20, ref: { resource_id: r.id }, weight: 2 });
  }
  for (const i of s.interests) {
    if (i.status !== "casual" && i.status !== "active") continue;
    out.push({ id: "i:" + i.id, title: `A short ${i.name.toLowerCase()} session`, source: LABELS[i.status], kind: "practice",
      minutes: 15, ref: { interest_id: i.id }, weight: i.status === "casual" ? (lim.mode === "term" ? 3 : 1) : 0.5 });
  }
  return out
    .filter((a) => a.minutes <= lim.maxMinutes)
    .sort((a, b) => b.weight - a.weight || a.minutes - b.minutes);
}
const LABELS = { casual: "Casual practice", active: "Active pursuit" };

/** Activities grouped into time buckets, trimmed to the mode's count, optionally only what fits `fit` minutes. */
export function bucketed(list, prefs, fit) {
  const lim = modeLimits(prefs);
  const per = Math.max(1, Math.ceil(lim.count / 2));
  const out = BUCKETS.map((b) => ({ ...b, items: [] }));
  let n = 0;
  for (const a of list) {
    if (fit != null && a.minutes > fit) continue;
    const b = out.find((x) => a.minutes >= x.min && a.minutes <= x.max);
    if (b.items.length >= per || n >= lim.count) continue;
    b.items.push(a); n++;
  }
  return out;
}

/** Projects that have gone quiet: a gentle prompt, never "overdue". Paused projects are left alone. */
export function quietProjects(s, days = 21, now = Date.now()) {
  return s.projects.filter((p) => LIVE.has(p.status) && p.last_activity_at && (now - new Date(p.last_activity_at)) / 86400000 >= days)
    .sort((a, b) => new Date(b.last_activity_at) - new Date(a.last_activity_at));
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
