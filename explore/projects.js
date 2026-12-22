// Projects: tangible outcomes, broken into editable stages and tasks, with the unblocking workflow.
import { h, store, by, act, api, refresh, toast, linked, notesOf, LABEL, opts, ago, fmtDate, fmtMin, progress,
  section, empty, chips, inlineText, select, formDialog, confirmDialog, pickImages, mediaSrc } from "./ui.js";
import { projectCard } from "./overview.js";
import { newProject, setTaskStatus, blockFlow, startActivity, logSession, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { tagEditor, linkPicker, notesBlock } from "./interests.js";

let filter = "active";
let tab = "plan";
const openTasks = new Set();
const rerender = () => { for (const f of store.listeners) f(); };
const GROUPS = { active: ["idea", "planning", "ready", "in_progress", "learning_required", "blocked"], paused: ["paused"], completed: ["completed"], abandoned: ["abandoned"] };

export function projectsPage() {
  const s = store.s;
  const list = s.projects.filter((p) => filter === "all" || GROUPS[filter].includes(p.status));
  const count = (g) => s.projects.filter((p) => GROUPS[g].includes(p.status)).length;
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "Projects")),
      h("div.actions", {},
        h("button.key", { type: "button", onclick: () => openCompanion({ role: "general", prompt: "Help me shape a new project. Ask me what I'd like to make." }) }, "Shape one with the companion"),
        h("button.key.dark", { type: "button", onclick: () => newProject() }, "New project"))),
    h("div.seg", { role: "tablist" }, [["active", "On the go"], ["paused", "Paused"], ["completed", "Completed"], ["abandoned", "Let go"], ["all", "All"]].map(([k, l]) =>
      h("button", { type: "button", class: filter === k ? "on" : "", onclick: () => { filter = k; rerender(); } }, l, k !== "all" ? h("span.n", {}, count(k)) : null))),
    list.length ? h("div.cards", {}, list.map(projectCard)) : empty(filter === "active" ? "Nothing on the go. Paused projects keep their place." : "Nothing here."),
  ];
}

export function projectPage(id) {
  const p = by.projects[id];
  if (!p) return empty("That project doesn't exist any more.", h("a.key", { href: "#projects" }, "All projects"));
  const s = store.s;
  const sm = p.summary;
  const ints = linked("project_interests", id).map((x) => by.interests[x]).filter(Boolean);
  return [
    h("header.page-head", {},
      h("div", {},
        h("p.eyebrow", {}, h("a", { href: "#projects" }, "Projects"), " / ", ints.map((i, n) => [n ? ", " : "", link("interest", i)])),
        h("h1", {}, inlineText(p.title, (v) => act("PUT", "projects/" + id, { title: v }), { cls: "h1-input" })),
        h("div.row", {},
          select(LABEL.kind, p.kind, (v) => act("PUT", "projects/" + id, { kind: v })),
          select(LABEL.project, p.status, (v) => act("PUT", "projects/" + id, { status: v })),
          h("span.muted.small", {}, "Last worked on " + ago(p.last_activity_at)))),
      h("div.actions", {},
        p.status === "paused"
          ? h("button.key.dark", { type: "button", onclick: () => act("POST", `projects/${id}/resume`, {}, "Back on. Everything is where you left it.") }, "Resume")
          : !["completed", "abandoned"].includes(p.status) ? h("button.key", { type: "button", onclick: () => act("POST", `projects/${id}/pause`, {}, "Paused. It keeps its place.") }, "Pause") : null,
        h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "project", entity_type: "project", entity_id: id }) }, "Companion"),
        h("button.key", { type: "button", title: "Delete this project", onclick: () => deleteProject(p) }, "Delete"))),
    whereYouAre(p),
    projectTabs(id, tab),
    tab === "plan" ? plan(p) : tab === "journal" ? journal(p) : details(p),
  ];
}

/** Plan, Journal and Details are tabs of the project page; the canvas needs the whole space, so it's a page of its own. */
export function projectTabs(id, on) {
  const go = (k) => { if (k === "canvas") { location.hash = "#canvas/" + id; return; } tab = k; if (on === "canvas") location.hash = "#project/" + id; else rerender(); };
  return h("div.seg", { role: "tablist" }, [["plan", "Plan"], ["journal", "Journal"], ["canvas", "Canvas"], ["details", "Details"]].map(([k, l]) =>
    h("button", { type: "button", role: "tab", "aria-selected": String(on === k), class: on === k ? "on" : "", onclick: () => go(k) }, l)));
}
/** Have a task open on the Plan tab the next time its project is shown. */
export function showTask(id) { openTasks.add(id); tab = "plan"; }

function whereYouAre(p) {
  const sm = p.summary;
  const next = sm.next_task && by.tasks[sm.next_task.id];
  return h("section.where", {},
    h("div", {}, h("p.lbl", {}, "Where you are"),
      h("p.big", {}, next ? next.title : sm.tasks_total ? "All tasks done" : "No tasks yet"),
      next ? h("p.muted.small", {}, [LABEL.task[next.status], next.estimate_min && fmtMin(next.estimate_min), sm.stage && "Stage: " + sm.stage].filter(Boolean).join(" · ")) : null,
      h("div.actions", {},
        next && !["blocked", "learning_required"].includes(next.status) ? h("button.key.orange", { type: "button", onclick: () => startActivity({ title: next.title, minutes: next.estimate_min || 60,
          ref: { task_id: next.id, project_id: p.id, skill_id: next.skill_id, interest_id: linked("project_interests", p.id)[0] } }) }, "Start") : null,
        next && ["blocked", "learning_required"].includes(next.status) ? h("button.key.orange", { type: "button", onclick: () => { openTasks.add(next.id); tab = "plan"; rerender(); } }, "See what's in the way") : null,
        !sm.tasks_total ? h("button.key", { type: "button", onclick: () => openCompanion({ role: "project", entity_type: "project", entity_id: p.id, prompt: "Help me break this project into stages and tasks. If you need to know something first, ask me once, then suggest the plan." }) }, "Break it down with the companion") : null)),
    h("dl.state", {},
      h("dt", {}, "Progress"), h("dd", {}, progress(sm.tasks_done, sm.tasks_total), h("span.small.muted", {}, `${sm.tasks_done} of ${sm.tasks_total} tasks · ${sm.milestones_done} of ${sm.milestones_total} stages`)),
      sm.last_done ? [h("dt", {}, "Last done"), h("dd", {}, sm.last_done.title, h("span.muted", {}, " · " + ago(sm.last_done.at)))] : null,
      sm.open_blockers.length ? [h("dt", {}, "Unresolved"), h("dd.warn", {}, sm.open_blockers.map((b) => h("button.link", { type: "button", onclick: () => { openTasks.add(b.task_id); tab = "plan"; rerender(); } }, by.tasks[b.task_id]?.title)))] : null,
      sm.last_session ? [h("dt", {}, "Last session"), h("dd", {}, fmtDate(sm.last_session.date), sm.last_session.activity ? " · " + sm.last_session.activity : "",
        sm.last_session.outcome ? h("span.block-text", {}, sm.last_session.outcome) : null,
        sm.last_session.next_step ? h("span.block-text", {}, "Next time: " + sm.last_session.next_step) : null)] : null,
      sm.last_note && !sm.last_session ? [h("dt", {}, "Last note"), h("dd", {}, sm.last_note.slice(0, 240))] : null));
}

// ---------- plan: stages and tasks ----------
function plan(p) {
  const s = store.s;
  const ms = s.milestones.filter((m) => m.project_id === p.id).sort((a, b) => a.position - b.position);
  const ts = s.tasks.filter((t) => t.project_id === p.id);
  const groups = ms.map((m) => ({ m, tasks: ts.filter((t) => t.milestone_id === m.id).sort((a, b) => a.position - b.position) }));
  const loose = ts.filter((t) => !t.milestone_id).sort((a, b) => a.position - b.position);
  if (loose.length || !ms.length) groups.push({ m: null, tasks: loose });
  const addStage = h("input.add", { placeholder: "+ Add a stage (e.g. Research and design)", "aria-label": "Add a stage" });
  addStage.addEventListener("keydown", (e) => { if (e.key === "Enter" && addStage.value.trim()) act("POST", "milestones", { project_id: p.id, title: addStage.value.trim() }); });
  return h("div.plan", {},
    h("p.sub", {}, "Stages and tasks are yours to edit and reorder (drag, or Alt+↑/↓). Mark a task ", h("b", {}, "Learning required"), " or ", h("b", {}, "Blocked"), " when you're unsure: that opens help, not a red flag."),
    groups.map(({ m, tasks }, gi) => h("section.stage" + (m?.done_at ? ".done" : ""), { "data-mid": m ? m.id : "" },
      h("div.stage-head", {},
        m ? h("input", { type: "checkbox", checked: !!m.done_at, title: "Stage done", onchange: (e) => act("PUT", "milestones/" + m.id, { done: e.target.checked }) }) : null,
        m ? h("span.stage-n", {}, String(gi + 1).padStart(2, "0")) : null,
        m ? inlineText(m.title, (v) => act("PUT", "milestones/" + m.id, { title: v }), { cls: "stage-title" }) : h("span.stage-title", {}, ms.length ? "Not in a stage" : "Tasks"),
        m ? h("span.stage-tools", {},
          h("button.icon", { type: "button", title: "Move stage up", disabled: gi === 0, onclick: () => moveStage(ms, gi, -1) }, "↑"),
          h("button.icon", { type: "button", title: "Move stage down", disabled: gi >= ms.length - 1, onclick: () => moveStage(ms, gi, 1) }, "↓"),
          h("button.icon", { type: "button", title: "Delete stage (its tasks stay)", onclick: async () => { if (await confirmDialog(`Delete the stage “${m.title}”? Its tasks are kept.`, "Delete")) act("DELETE", "milestones/" + m.id); } }, "×")) : null),
      h("ol.tasks", { ondragover: (e) => e.preventDefault(), ondrop: (e) => dropOn(e, p, m, null) }, tasks.map((t) => taskRow(t, p, ms))),
      addTask(p, m))),
    references(p),
    h("div.stage-add", {}, addStage,
      h("button.link", { type: "button", onclick: () => openCompanion({ role: "project", entity_type: "project", entity_id: p.id, prompt: "Propose stages and tasks for this project that fit it (not a fixed template)." }) }, "Propose a breakdown with the companion")));
}

function references(p) {
  const res = linked("resource_projects", p.id, 1).map((x) => by.resources[x]).filter((r) => r && r.status !== "archived");
  if (!res.length) return null;
  return h("section.stage.refs", {},
    h("div.stage-head", {}, h("span.stage-title", {}, "References")),
    h("ul.plain", {}, res.map((r) => h("li", {}, link("resource", r), h("span.muted", {}, " · " + (LABEL.resource[r.kind] || r.kind)),
      r.url ? [" · ", h("a", { href: r.url, target: "_blank", rel: "noopener" }, "Open")] : null))));
}

async function moveStage(ms, i, d) {
  const ids = ms.map((m) => m.id);
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  await act("POST", "milestones/reorder", { ids });
}

function addTask(p, m) {
  const i = h("input.add", { placeholder: "+ Add a task", "aria-label": "Add a task" });
  i.addEventListener("keydown", (e) => { if (e.key === "Enter" && i.value.trim()) act("POST", "tasks", { project_id: p.id, milestone_id: m ? m.id : null, title: i.value.trim() }); });
  return i;
}

let dragId = null;
async function dropOn(e, p, m, beforeTask) {
  e.preventDefault(); e.stopPropagation();
  if (!dragId) return;
  const s = store.s;
  const moving = by.tasks[dragId];
  dragId = null;
  if (!moving) return;
  if ((moving.milestone_id || null) !== (m ? m.id : null)) await api("PUT", "tasks/" + moving.id, { milestone_id: m ? m.id : null });
  const siblings = s.tasks.filter((t) => t.project_id === p.id && (t.milestone_id || null) === (m ? m.id : null) && t.id !== moving.id).sort((a, b) => a.position - b.position).map((t) => t.id);
  const at = beforeTask ? siblings.indexOf(beforeTask.id) : siblings.length;
  siblings.splice(at < 0 ? siblings.length : at, 0, moving.id);
  await act("POST", "tasks/reorder", { ids: siblings });
}

function taskRow(t, p, ms) {
  const s = store.s;
  const open = openTasks.has(t.id);
  const deps = linked("task_dependencies", t.id).map((x) => by.tasks[x]).filter(Boolean);
  const waiting = deps.filter((d) => d.status !== "completed");
  const blocker = s.blockers.find((b) => b.task_id === t.id && !b.resolved_at);
  const skill = t.skill_id && by.skills[t.skill_id];
  const row = h("li.task.st-" + t.status + (open ? ".open" : ""), {
    draggable: true, tabindex: -1,
    ondragstart: (e) => { dragId = t.id; e.dataTransfer.effectAllowed = "move"; },
    ondrop: (e) => dropOn(e, p, t.milestone_id ? by.milestones[t.milestone_id] : null, t),
  },
    h("div.task-line", {},
      h("span.grip", { "aria-hidden": "true", title: "Drag to reorder" }, "⋮⋮"),
      select(LABEL.task, t.status, (v) => setTaskStatus(t, v), "task-status st-" + t.status),
      h("button.task-title", { type: "button", "aria-expanded": open, onclick: () => { open ? openTasks.delete(t.id) : openTasks.add(t.id); rerender(); },
        onkeydown: (e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); nudge(t, e.key === "ArrowUp" ? -1 : 1); } } }, t.title),
      h("span.task-meta", {},
        waiting.length ? h("span.wait", { title: "Waiting on: " + waiting.map((d) => d.title).join(", ") }, "waits on " + waiting.length) : null,
        skill ? h("span", {}, skill.name) : null,
        t.estimate_min ? h("span", {}, fmtMin(t.estimate_min)) : null,
        t.completed_at ? h("span", {}, fmtDate(t.completed_at)) : null)),
    open ? taskDetail(t, p, ms, deps, blocker) : null,
    !open && blocker ? h("p.blocker-line", {}, "Stuck: " + (blocker.summary || "not described yet"), " — ", LABEL.blocker[blocker.stage]) : null);
  return row;
}

async function nudge(t, d) {
  const sib = store.s.tasks.filter((x) => x.project_id === t.project_id && (x.milestone_id || null) === (t.milestone_id || null)).sort((a, b) => a.position - b.position).map((x) => x.id);
  const i = sib.indexOf(t.id), j = i + d;
  if (j < 0 || j >= sib.length) return;
  [sib[i], sib[j]] = [sib[j], sib[i]];
  await act("POST", "tasks/reorder", { ids: sib });
}

function taskDetail(t, p, ms, deps, blocker) {
  const s = store.s;
  const res = linked("task_resources", t.id).map((x) => by.resources[x]).filter(Boolean);
  const exercises = s.exercises.filter((e) => e.task_id === t.id);
  return h("div.task-detail", {},
    blocker ? unblockPanel(blocker, t) : null,
    h("div.task-grid", {},
      h("label.field", {}, h("span.lbl", {}, "Description"), inlineText(t.description, (v) => act("PUT", "tasks/" + t.id, { description: v }), { multiline: true, placeholder: "What this involves" })),
      h("label.field", {}, h("span.lbl", {}, "Notes"), inlineText(t.notes, (v) => act("PUT", "tasks/" + t.id, { notes: v }), { multiline: true, placeholder: "Anything to remember" })),
      h("div.task-side", {},
        h("label.field", {}, h("span.lbl", {}, "Estimate (min)"), h("input", { type: "number", min: 1, max: 6000, value: t.estimate_min || "", onchange: (e) => act("PUT", "tasks/" + t.id, { estimate_min: e.target.value || null }) })),
        h("label.field", {}, h("span.lbl", {}, "Skill"), h("select", { onchange: (e) => act("PUT", "tasks/" + t.id, { skill_id: e.target.value || null }) },
          h("option", { value: "" }, "—"), s.skills.map((k) => h("option", { value: k.id, selected: k.id === t.skill_id }, k.name)))),
        h("label.field", {}, h("span.lbl", {}, "Stage"), h("select", { onchange: (e) => act("PUT", "tasks/" + t.id, { milestone_id: e.target.value || null }) },
          h("option", { value: "" }, "—"), ms.map((m) => h("option", { value: m.id, selected: m.id === t.milestone_id }, m.title)))))),
    h("div.task-links", {},
      h("p", {}, h("b", {}, "Waits on: "), deps.length ? deps.map((d, i) => [i ? ", " : "", d.title, d.status === "completed" ? " ✓" : ""]) : h("span.muted", {}, "nothing"), " ",
        h("button.link", { type: "button", onclick: () => linkPicker("This task waits on…", s.tasks.filter((x) => x.project_id === p.id && x.id !== t.id), deps.map((d) => d.id), (ids) => act("PUT", `tasks/${t.id}/links/dependencies`, { ids })) }, "Edit")),
      h("p", {}, h("b", {}, "Resources: "), res.length ? res.map((r, i) => [i ? ", " : "", link("resource", r)]) : h("span.muted", {}, "none"), " ",
        h("button.link", { type: "button", onclick: () => linkPicker("Resources for this task", s.resources.filter((r) => r.status !== "archived"), res.map((r) => r.id), (ids) => act("PUT", `tasks/${t.id}/links/resources`, { ids })) }, "Edit")),
      exercises.length ? h("p", {}, h("b", {}, "Practice for this: "), exercises.map((e, i) => [i ? ", " : "", e.title, e.status === "done" ? " ✓" : ""])) : null),
    notesOf("task", t.id).length ? h("ul.notes.compact", {}, notesOf("task", t.id).map((n) => h("li.note." + n.kind, {}, h("p.note-meta", {}, n.kind === "ai" ? "Companion" : n.kind, " · ", fmtDate(n.created_at)), h("p.note-body", {}, n.body)))) : null,
    h("div.actions", {},
      t.status !== "completed" ? h("button.key.orange", { type: "button", onclick: () => startActivity({ title: t.title, minutes: t.estimate_min || 60, ref: { task_id: t.id, project_id: p.id, skill_id: t.skill_id, interest_id: linked("project_interests", p.id)[0] } }) }, "Start session") : null,
      h("button.key", { type: "button", onclick: () => logSession({ activity: t.title, kind: "project", project_id: p.id, task_id: t.id, skill_id: t.skill_id }) }, "Log time"),
      !blocker && t.status !== "completed" ? h("button.key", { type: "button", onclick: () => blockFlow(t) }, "I'm stuck on this") : null,
      t.status !== "completed" ? h("button.key", { type: "button", onclick: () => act("PUT", "tasks/" + t.id, { status: "completed" }, "Done") }, "Mark done") : null,
      h("button.link", { type: "button", onclick: async () => { if (await confirmDialog(`Delete “${t.title}”?`, "Delete")) act("DELETE", "tasks/" + t.id); } }, "Delete")));
}

// ---------- unblocking ----------
const FLOW = ["identify", "learn", "methods", "practice", "confirm"];
function unblockPanel(b, t) {
  const ex = b.exercise_id && by.exercises[b.exercise_id];
  const at = FLOW.indexOf(b.stage);
  return h("div.unblock", {},
    h("div.unblock-head", {}, h("p.lbl", {}, "Getting unstuck"),
      h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "unblock", entity_type: "blocker", entity_id: b.id }) }, b.conversation_id ? "Continue with the companion" : "Talk it through")),
    h("ol.flow", {}, FLOW.map((k, i) => h("li", { class: i < at ? "past" : i === at ? "now" : "" },
      h("button", { type: "button", onclick: () => act("PUT", "blockers/" + b.id, { stage: k }) }, LABEL.blocker[k]))),
      h("li", {}, h("button", { type: "button", onclick: () => resolve(b, t) }, "Return to task"))),
    h("div.unblock-grid", {},
      field("What you're trying to do / what's unclear", b.summary, (v) => act("PUT", "blockers/" + b.id, { summary: v })),
      field("What you already know", b.known, (v) => act("PUT", "blockers/" + b.id, { known: v })),
      field("What's missing", b.missing, (v) => act("PUT", "blockers/" + b.id, { missing: v })),
      field("Method chosen", b.approach, (v) => act("PUT", "blockers/" + b.id, { approach: v }))),
    h("div.unblock-ex", {},
      ex ? [h("p", {}, h("b", {}, ex.kind === "concept" ? "Concept to learn: " : "Practice exercise: "), ex.title, ex.estimate_min ? ` · ${fmtMin(ex.estimate_min)}` : "", ex.status === "done" ? " ✓ done" : ""),
        ex.description ? h("p.small", {}, ex.description) : null,
        h("div.actions", {},
          ex.status !== "done" ? h("button.key", { type: "button", onclick: () => startActivity({ title: ex.title, minutes: ex.estimate_min || 30, ref: { exercise_id: ex.id, skill_id: ex.skill_id, project_id: t.project_id } }) }, "Start it") : null,
          ex.status !== "done" ? h("button.key", { type: "button", onclick: async () => { await api("PUT", "exercises/" + ex.id, { status: "done" }); await act("PUT", "blockers/" + b.id, { stage: "confirm" }, "Nice. Confirm you've got it, then go back to the task."); } }, "Done") : null)]
        : [h("p.muted.small", {}, "A small test piece often helps (e.g. on scrap material) before the real thing."),
          h("button.key", { type: "button", onclick: () => addPractice(b, t) }, "Add a practice exercise")]),
    h("div.actions", {}, h("button.key.orange", { type: "button", onclick: () => resolve(b, t) }, "I can do this now: back to the task")));
}
function field(label, value, save) {
  return h("label.field", {}, h("span.lbl", {}, label), inlineText(value, save, { multiline: true }));
}
function addPractice(b, t) {
  formDialog({
    title: "Practice exercise for this task",
    fields: [
      { name: "title", label: "Exercise", required: true, placeholder: "e.g. Attach a test strap to scrap leather two ways" },
      { name: "description", label: "How", type: "textarea", rows: 3 },
      { name: "kind", label: "Type", type: "select", options: [{ value: "exercise", label: "Practice exercise" }, { value: "concept", label: "Concept to learn" }] },
      { name: "estimate_min", label: "Minutes", type: "number", min: 1, max: 6000 },
      { name: "skill_id", label: "Skill", type: "select", blank: "—", options: store.s.skills.map((k) => ({ value: k.id, label: k.name })) },
    ],
    values: { kind: "exercise", skill_id: t.skill_id || "" },
    save: "Add",
    onSave: async (v) => {
      const ex = await api("POST", "exercises", { ...v, skill_id: v.skill_id || null, task_id: t.id, project_id: t.project_id });
      await act("PUT", "blockers/" + b.id, { exercise_id: ex.id, stage: "practice" });
    },
  });
}
function resolve(b, t) {
  formDialog({
    title: "Back to the task",
    fields: [{ name: "note", label: "What helped? (optional, kept with the task)", type: "textarea", rows: 3 }],
    save: "Return to task",
    onSave: async (v) => { await api("POST", `blockers/${b.id}/resolve`, v); await refresh(); toast(`“${t.title}” is ready again`); },
  });
}

// ---------- journal ----------
const JOURNAL_ORDER = ["idea", "inspiration", "research", "sketch", "development", "material", "failed", "revision", "final", "other"];
let uploadKind = "development";
function journal(p) {
  const s = store.s;
  const media = s.media.filter((m) => m.project_id === p.id);
  const entries = [
    ...media.map((m) => ({ at: m.created_at, m })),
    ...notesOf("project", p.id).map((n) => ({ at: n.created_at, n })),
    ...s.sessions.filter((x) => x.project_id === p.id && x.status === "done").map((x) => ({ at: x.date + "T23:59:59", x })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const caption = h("input", { placeholder: "Caption (optional)" });
  return h("div.journal", {},
    section(h("h2", {}, "Add to the journal"),
      h("div.row", {}, select(LABEL.media, uploadKind, (v) => { uploadKind = v; }), caption,
        h("button.key.dark", { type: "button", onclick: async () => {
          const files = await pickImages(true);
          for (const d of files) await api("POST", "media", { data_url: d, project_id: p.id, kind: uploadKind, caption: caption.value }).catch((e) => toast(e.message, true));
          refresh();
        } }, "Add images")),
      h("p.sub", {}, "Initial idea, inspiration, research, sketches, development, material experiments, failed attempts, revisions, final outcome. Images stay on this Mac.")),
    media.length ? section(h("h2", {}, "By stage of the work"), h("div.journal-kinds", {}, JOURNAL_ORDER.filter((k) => media.some((m) => m.kind === k)).map((k) =>
      h("div", {}, h("h3", {}, LABEL.media[k]), h("div.media-grid", {}, media.filter((m) => m.kind === k).map((m) => figure(m))))))) : null,
    notesBlock("project", p.id, { title: "Notes and reflections", placeholder: "What happened, what you noticed, what you'd change…" }),
    entries.length ? section(h("h2", {}, "Timeline"), h("ol.timeline", {}, entries.map((e) => h("li", {},
      h("span.when", {}, fmtDate(e.at)),
      e.m ? h("span", {}, LABEL.media[e.m.kind], e.m.caption ? ": " + e.m.caption : "") :
        e.n ? h("span", {}, e.n.kind === "ai" ? "Companion note: " : e.n.kind === "reflection" ? "Reflection: " : "Note: ", e.n.body.slice(0, 200)) :
          h("span", {}, "Session: ", e.x.activity || "", e.x.duration_min ? ` (${fmtMin(e.x.duration_min)})` : "", e.x.outcome ? " — " + e.x.outcome : ""))))) : null);
}
function figure(m) {
  return h("figure", {}, h("a", { href: mediaSrc(m), target: "_blank", rel: "noopener" }, h("img", { src: mediaSrc(m), alt: m.caption || LABEL.media[m.kind], loading: "lazy" })),
    h("figcaption", {}, inlineText(m.caption, (v) => act("PUT", "media/" + m.id, { caption: v }), { placeholder: "Caption" }),
      h("span.small.muted", {}, fmtDate(m.created_at)),
      h("button.link.small", { type: "button", onclick: async () => { if (await confirmDialog("Remove this image? If it's on the canvas, it goes from there too.", "Remove")) act("DELETE", "media/" + m.id); } }, "Remove")));
}

// ---------- details ----------
function details(p) {
  const s = store.s;
  const id = p.id;
  const ints = linked("project_interests", id);
  const sks = linked("project_skills", id);
  const res = linked("resource_projects", id, 1);
  const idea = p.idea_id && by.ideas[p.idea_id];
  const sessions = s.sessions.filter((x) => x.project_id === id && x.status === "done");
  const put = (k) => (v) => act("PUT", "projects/" + id, { [k]: v });
  return h("div.two-col", {},
    h("div", {},
      section(h("h2", {}, "Description"), inlineText(p.description, put("description"), { multiline: true })),
      section(h("h2", {}, "Intended outcome"), inlineText(p.outcome, put("outcome"), { multiline: true, placeholder: "What you'll have at the end" })),
      section(h("h2", {}, "Materials and equipment"), inlineText(p.materials, put("materials"), { multiline: true })),
      section(h("h2", {}, "Notes"), inlineText(p.notes, put("notes"), { multiline: true })),
      section(h("h2", {}, `Sessions (${sessions.length})`), sessions.length ? h("ul.plain", {}, sessions.map((x) => h("li", {}, fmtDate(x.date), " · ", x.activity || "Session", x.duration_min ? " · " + fmtMin(x.duration_min) : ""))) : h("p.muted", {}, "None yet."))),
    h("aside", {},
      section(h("h2", {}, "About"),
        h("label.field", {}, h("span.lbl", {}, "Difficulty"), h("select", { onchange: (e) => put("difficulty")(e.target.value || null) }, h("option", { value: "" }, "—"),
          [1, 2, 3, 4, 5].map((n) => h("option", { value: n, selected: p.difficulty === n }, "●".repeat(n) + "○".repeat(5 - n))))),
        h("label.field", {}, h("span.lbl", {}, "Estimated time"), inlineText(p.estimate, put("estimate"), { placeholder: "e.g. 3 weekends" })),
        h("label.field.inline", {}, h("input", { type: "checkbox", checked: !!p.portfolio, onchange: (e) => put("portfolio")(e.target.checked) }), h("span", {}, "Show in my portfolio (private, on this Mac)")),
        idea ? h("p.small", {}, "Started from the idea ", link("idea", idea, "“" + (idea.title || idea.text.slice(0, 50)) + "”")) : null,
        tagEditor("project", "projects", id)),
      section([h("h2", {}, "Interests"), h("button.link", { type: "button", onclick: () => linkPicker("Interests", s.interests.filter((x) => x.status !== "archived"), ints, (ids) => act("PUT", `projects/${id}/links/interests`, { ids })) }, "Edit")],
        chips(ints.map((x) => by.interests[x]?.name).filter(Boolean)) || h("p.muted", {}, "None.")),
      section([h("h2", {}, "Skills it needs"), h("button.link", { type: "button", onclick: () => linkPicker("Skills", s.skills, sks, (ids) => act("PUT", `projects/${id}/links/skills`, { ids })) }, "Edit")],
        sks.length ? h("ul.plain", {}, sks.map((x) => h("li", {}, link("skill", by.skills[x]), h("span.muted", {}, " · " + LABEL.level[by.skills[x].level])))) : h("p.muted", {}, "None.")),
      section([h("h2", {}, "Resources"), h("button.link", { type: "button", onclick: () => linkPicker("Resources", s.resources.filter((r) => r.status !== "archived"), res, async (ids) => {
        for (const r of s.resources) {
          const has = linked("resource_projects", r.id).includes(id), want = ids.includes(r.id);
          if (has !== want) await api("PUT", `resources/${r.id}/links/projects`, { ids: want ? [...linked("resource_projects", r.id), id] : linked("resource_projects", r.id).filter((x) => x !== id) });
        }
        await refresh();
      }) }, "Edit")],
        res.length ? h("ul.plain", {}, res.map((x) => h("li", {}, link("resource", by.resources[x])))) : h("p.muted", {}, "None.")),
      h("p", {}, h("button.link.small", { type: "button", onclick: () => deleteProject(p) }, "Delete project"))));
}

async function deleteProject(p) {
  if (await confirmDialog(`Delete “${p.title}” and its stages, tasks and images? Its entries in your history stay. (Pausing or marking it abandoned keeps everything.)`, "Delete")) {
    await act("DELETE", "projects/" + p.id);
    location.hash = "#projects";
  }
}
