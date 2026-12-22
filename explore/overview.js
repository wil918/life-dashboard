// Overview: where you left off, what you could do with the time you have, what you're pursuing.
import { h, store, by, act, api, refresh, linked, LABEL, ago, fmtMin, fmtDate, progress, section, empty, chips, mediaSrc, daysSince } from "./ui.js";
import { activities, bucketed, quietProjects, modeLimits, bucketOf } from "./suggest.js";
import { today, hm } from "./timetable.js";
import { startActivity, newProject } from "./actions.js";
import { openCompanion } from "./companion.js";

const LIVE = ["in_progress", "ready", "learning_required", "blocked", "planning"];
let fitOnly = false;

export function overview() {
  const s = store.s;
  const t = today();
  const live = s.projects.filter((p) => LIVE.includes(p.status));
  const lim = modeLimits(s.prefs);
  const resting = lim.ambitious ? [] : live.filter((p) => p.kind === "ambitious");
  const active = live.filter((p) => !resting.includes(p));
  const recent = [...active].sort((a, b) => (b.last_activity_at || "").localeCompare(a.last_activity_at || "")).slice(0, 2);
  const quiet = quietProjects(s, s.prefs.reactivate_days).filter((p) => !resting.includes(p) && !recent.slice(0, 1).includes(p)).slice(0, 2);

  return [
    h("header.page-head", {},
      h("div", {}, h("p.eyebrow", {}, fmtDate(s.today, { weekday: "long", day: "numeric", month: "long" }) + " · " + modeName(s.prefs.mode)),
        h("h1", {}, "Overview")),
      freeLine(t)),
    termHint(t),
    recent.length ? section(h("h2", {}, "Pick up where you left off"), h("div.resume-grid", {}, recent.map(resumeCard)))
      : section(h("h2", {}, "Pick up where you left off"), empty("No projects on the go yet. Ideas can stay ideas; when one feels ready, make it a project.",
        h("button.key.dark", { type: "button", onclick: () => newProject() }, "New project"),
        h("button.key", { type: "button", onclick: () => openCompanion({ role: "general", prompt: "Help me turn one of my interests into a small first project." }) }, "Plan one with the companion"))),
    quiet.length ? section(h("h2", {}, "Worth another look"), h("div.quiet", {}, quiet.map(quietCard))) : null,
    available(s, t),
    pursuits(s, active, resting),
    upcoming(s),
    interestsBlock(s),
  ];
}

const modeName = (m) => ({ break: "Break mode", term: "Term mode", custom: "Custom mode" }[m]);

function freeLine(t) {
  if (!t) return h("p.free.muted", {}, "Reading your timetable…");
  if (t.error && !t.count) return h("p.free.muted", { title: t.error }, "Timetable not reachable (is the fashion tool running?). Suggestions ignore it for now.");
  const f = t.free;
  if (!f) return h("p.free", {}, "Nothing more free today inside your hours.");
  if (f.now) return h("p.free", {}, h("b", {}, `Free for ${fmtMin(f.minutes)}`), f.before ? ` until ${f.before} at ${hm(f.until)}` : ` until ${hm(f.until)}`);
  return h("p.free", {}, "Next free: ", h("b", {}, `${hm(f.from)}–${hm(f.until)}`), ` (${fmtMin(f.minutes)})`);
}

function termHint(t) {
  const s = store.s;
  if (!t || !t.term?.inTerm || s.prefs.mode !== "break" || s.prefs.dismissed_term_hint === s.today) return null;
  return h("div.hint-bar", {}, "Your timetable looks like term time. Term mode keeps one or two light practices and lets ambitious projects rest.",
    h("button.key.dark", { type: "button", onclick: () => act("PUT", "prefs", { mode: "term" }, "Term mode") }, "Switch to term mode"),
    h("button.link", { type: "button", onclick: () => act("PUT", "prefs", { dismissed_term_hint: s.today }) }, "Not now"));
}

function interestNames(pid) { return linked("project_interests", pid).map((i) => by.interests[i]?.name).filter(Boolean); }

function resumeCard(p) {
  const sm = p.summary;
  const next = sm.next_task && by.tasks[sm.next_task.id];
  // The newest images, from the canvas or the journal, newest first.
  const shots = store.s.media.filter((m) => m.project_id === p.id).slice(-4).reverse();
  return h("article.resume", {},
    shots.length ? h("div.resume-shots", { "data-n": shots.length }, shots.map((m) => h("div", {}, h("img", { src: mediaSrc(m), alt: m.caption || "",
      // two tall images fit better side by side than stacked
      onload: (e) => { if (e.target.naturalHeight > e.target.naturalWidth) e.target.closest(".resume-shots").classList.add("tall"); } })))) : null,
    h("div.resume-body", {},
      h("p.eyebrow", {}, [interestNames(p.id).join(" · "), sm.stage && "Stage: " + sm.stage].filter(Boolean).join(" — ") || LABEL.kind[p.kind]),
      h("h3", {}, h("a", { href: "#project/" + p.id }, p.title)),
      progress(sm.tasks_done, sm.tasks_total),
      h("dl.state", {},
        sm.last_done ? [h("dt", {}, "Last done"), h("dd", {}, sm.last_done.title, h("span.muted", {}, " · " + ago(sm.last_done.at)))] : null,
        h("dt", {}, "Next"), h("dd", {}, next ? [next.title, next.estimate_min ? h("span.muted", {}, " · " + fmtMin(next.estimate_min)) : null] : h("span.muted", {}, "No next task yet. Add one, or ask the companion.")),
        sm.open_blockers.length ? [h("dt", {}, "Stuck on"), h("dd.warn", {}, sm.open_blockers.map((b) => by.tasks[b.task_id]?.title).join(", "))] : null,
        sm.last_session?.next_step ? [h("dt", {}, "Last time"), h("dd", {}, "“" + sm.last_session.next_step + "”")] :
          sm.last_note ? [h("dt", {}, "Note"), h("dd", {}, sm.last_note.slice(0, 160))] : null),
      h("div.actions", {},
        h("a.key.dark", { href: "#project/" + p.id }, "Resume project"),
        next && next.status !== "blocked" ? h("button.key", { type: "button", onclick: () => startActivity({ title: next.title, minutes: next.estimate_min || 60,
          ref: { task_id: next.id, project_id: p.id, skill_id: next.skill_id, interest_id: linked("project_interests", p.id)[0] } }) }, "Start next task") : null,
        sm.open_blockers[0] ? h("button.key", { type: "button", onclick: () => openCompanion({ role: "unblock", entity_type: "blocker", entity_id: sm.open_blockers[0].id }) }, "Work through the blocker") : null),
      h("p.muted.small", {}, "Last worked on " + ago(p.last_activity_at))));
}

function quietCard(p) {
  const sm = p.summary;
  return h("article.quiet-card", {},
    h("p", {}, h("a", { href: "#project/" + p.id }, h("b", {}, p.title)), h("span.muted", {}, ` · quiet for ${Math.round(daysSince(p.last_activity_at))} days`)),
    h("p.small", {}, `Done ${sm.tasks_done} of ${sm.tasks_total} tasks.`, sm.open_blockers.length ? ` ${sm.open_blockers.length} open blocker.` : "",
      sm.next_task ? [" One next step: ", h("b", {}, sm.next_task.title), "."] : ""),
    h("div.actions", {},
      h("a.key", { href: "#project/" + p.id }, "Pick it up"),
      h("button.key", { type: "button", onclick: () => openCompanion({ role: "project", entity_type: "project", entity_id: p.id,
        prompt: "I'm coming back to this after a while. Summarise what was done, what's unresolved, and suggest one next step." }) }, "Recap with the companion"),
      h("button.link", { type: "button", onclick: () => act("POST", `projects/${p.id}/pause`, {}, "Paused. It keeps its place.") }, "Pause it")));
}

function available(s, t) {
  const list = activities(s, s.prefs);
  const known = t && !(t.error && !t.count);
  const fit = fitOnly && known && t.free?.now ? t.free.minutes : null;
  const buckets = bucketed(list, s.prefs, fit).filter((b) => b.items.length);
  const head = [h("h2", {}, "Available now"),
    known && t.free?.now ? h("label.check.small", {}, h("input", { type: "checkbox", checked: fitOnly, onchange: (e) => { fitOnly = e.target.checked; for (const f of store.listeners) f(); } }),
      ` Only what fits in ${fmtMin(t.free.minutes)}`) : null];
  if (!buckets.length) return section(head, empty(list.length ? "Nothing fits that time. Untick the box to see everything." :
    "Nothing to suggest yet. Activities come from your projects' next tasks, open exercises in learning pathways, books you're reading and casual practices."));
  return section(head, h("p.sub", {}, "Pick something up whenever it suits you. Nothing here is scheduled or due."),
    h("div.buckets", {}, buckets.map((b) => h("div.bucket", {}, h("h3", {}, b.label),
      h("ul.acts", {}, b.items.map((a) => h("li.act", {},
        h("div", {}, h("p.act-title", {}, a.title), h("p.act-src", {}, a.source + " · " + fmtMin(a.minutes))),
        h("button.key", { type: "button", onclick: () => startActivity(a) }, "Start"))))))));
}

function pursuits(s, active, resting) {
  const cards = active.map((p) => projectCard(p));
  return section([h("h2", {}, "Active pursuits"), h("a.link", { href: "#projects" }, "All projects")],
    cards.length ? h("div.cards", {}, cards) : empty("No active projects."),
    resting.length ? h("p.sub", {}, `Resting in term mode: ${resting.map((p) => p.title).join(", ")}. Their place is kept.`) : null);
}

export function projectCard(p) {
  const sm = p.summary;
  return h("a.card.project-card", { href: "#project/" + p.id },
    h("p.eyebrow", {}, interestNames(p.id).join(" · ") || LABEL.kind[p.kind]),
    h("h3", {}, p.title),
    p.description ? h("p.desc", {}, p.description.slice(0, 140)) : null,
    progress(sm.tasks_done, sm.tasks_total),
    h("dl.mini", {},
      h("dt", {}, "Status"), h("dd", {}, h("span.status." + p.status, {}, LABEL.project[p.status])),
      sm.stage ? [h("dt", {}, "Stage"), h("dd", {}, sm.stage)] : null,
      h("dt", {}, "Next"), h("dd", {}, sm.next_task ? sm.next_task.title : "—"),
      h("dt", {}, "Last"), h("dd", {}, ago(p.last_activity_at))));
}

function upcoming(s) {
  const planned = s.sessions.filter((x) => x.status === "planned" && x.scheduled_for && x.scheduled_for >= s.today).sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for)).slice(0, 4);
  if (!planned.length) return null;
  return section([h("h2", {}, "Reserved time"), h("a.link", { href: "#practice" }, "Practice")],
    h("ul.plain", {}, planned.map((x) => h("li", {}, h("b", {}, fmtDate(x.scheduled_for, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })), " · ", x.activity,
      x.duration_min ? h("span.muted", {}, " · " + fmtMin(x.duration_min)) : null,
      h("button.link", { type: "button", onclick: () => act("POST", "sessions/start", { activity: x.activity, kind: x.kind, interest_id: x.interest_id, project_id: x.project_id, task_id: x.task_id, skill_id: x.skill_id, exercise_id: x.exercise_id })
        .then(() => act("DELETE", "sessions/" + x.id)) }, "Start now")))));
}

function interestsBlock(s) {
  const list = s.interests.filter((i) => i.status !== "archived");
  return section([h("h2", {}, "Interests"), h("a.link", { href: "#interests" }, "Interests & ideas")],
    h("div.interest-strip", {}, list.map((i) => interestChip(i))),
    h("p.sub", {}, ((n) => `${n} idea${n === 1 ? "" : "s"} in the library · `)(s.ideas.filter((i) => !["converted", "archived"].includes(i.status)).length),
      h("button.link", { type: "button", onclick: () => document.dispatchEvent(new Event("explore:capture")) }, "Capture one")));
}

export function interestChip(i) {
  const s = store.s;
  const img = i.image_url || (s.media.filter((m) => m.interest_id === i.id).slice(-1)[0] && mediaSrc(s.media.filter((m) => m.interest_id === i.id).slice(-1)[0]));
  const nProj = linked("project_interests", i.id, 1).filter((pid) => LIVE.includes(by.projects[pid]?.status)).length;
  return h("a.interest-card", { href: "#interest/" + i.id },
    img ? h("img", { src: img, alt: "" }) : h("span.swatch." + i.status, { "aria-hidden": "true" }),
    h("span.i-name", {}, i.name),
    h("span.i-status", {}, h("i.dot." + i.status), LABEL.interest[i.status]),
    h("span.i-meta", {}, nProj ? `${nProj} active project${nProj > 1 ? "s" : ""}` : "No active projects"));
}
