// Projects: tangible outcomes, broken into editable stages and tasks, with the unblocking workflow.
import { h, store, by, act, api, refresh, toast, linked, notesOf, LABEL, ago, fmtDate, fmtMin,
  empty, bar, titleInput, pageHead, fact, inlineText, submit, addInput, select, formDialog, confirmDialog, pickImages, mediaSrc } from "./ui.js";
import { ambitiousRest } from "./suggest.js";
import { today } from "./timetable.js";
import { newProject, blockFlow, startActivity, logSession, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { tagEditor, linkPicker } from "./interests.js";
import { picture } from "./viewer.js";
import { nameOf, noteOf, siteOf } from "../food/ideas.js";

const openTasks = new Set();
const rerender = () => { for (const f of store.listeners) f(); };
const GROUPS = { active: ["idea", "planning", "ready", "in_progress", "learning_required", "blocked"], paused: ["paused"], completed: ["completed"], abandoned: ["abandoned"] };
const byPlace = (a, b) => a.position - b.position;
const stagesOf = (pid) => store.s.milestones.filter((m) => m.project_id === pid).sort(byPlace);
const imagesOf = (pid) => store.s.media.filter((m) => m.project_id === pid);
const talkAbout = (p, prompt) => openCompanion({ role: "project", entity_type: "project", entity_id: p.id, prompt });

// ---------- the list, beside the image of the project you point at ----------
let filter = "active";
let pointed = null; // project id
let move = () => {}, openPointed = () => {};

export function projectsPage() {
  const s = store.s, rests = ambitiousRest(s.prefs);
  const resting = (p) => rests && p.kind === "ambitious" && GROUPS.active.includes(p.status);
  const groups = Object.entries({ active: "On the go", paused: "Paused", completed: "Completed", abandoned: "Let go" })
    .filter(([g]) => g === "active" || s.projects.some((p) => GROUPS[g].includes(p.status)));
  if (!groups.some(([g]) => g === filter)) filter = "active";
  const list = s.projects.filter((p) => GROUPS[filter].includes(p.status)).sort((a, b) => resting(a) - resting(b));
  const rows = list.map((p, i) => {
    const sm = p.summary;
    return h("a.row", { href: "#project/" + p.id, onmouseenter: () => point(i), onfocus: () => point(i) },
      h("span.row-name", {}, p.title), h("span.num", {}, sm.tasks_total ? `${sm.tasks_done} of ${sm.tasks_total} done` : ""),
      h("span.row-next", {}, resting(p) ? "Resting while you are in " + s.prefs.mode + " mode" : p.status === "completed" ? "Finished " + ago(p.completed_at || p.last_activity_at)
        : sm.next_task ? "Next: " + sm.next_task.title : sm.tasks_total ? "All tasks done" : "No tasks yet"));
  });
  const pane = h("div.pane");
  function point(i) {
    i = Math.max(0, Math.min(list.length - 1, i));
    rows.forEach((r, n) => r.classList.toggle("at", n === i));
    if (pane.dataset.id === list[i].id) return;
    pointed = pane.dataset.id = list[i].id;
    pane.replaceChildren(preview(list[i]));
  }
  const at = () => Math.max(0, list.findIndex((p) => p.id === pointed));
  move = (d) => { if (rows.length) { point(at() + d); rows[at()].scrollIntoView({ block: "nearest" }); } };
  openPointed = () => rows[at()]?.click();
  if (list.length) point(at());
  return h("div.index", {},
    h("div.list", {}, pageHead("Projects", h("button.key", { type: "button", onclick: () => newProject() }, "New project"),
      h("button.key", { type: "button", onclick: () => openCompanion({ role: "general", prompt: "Help me shape a new project. Ask me what I'd like to make." }) }, "Shape one with the companion")),
    termHint(),
    groups.length > 1 ? h("div.filters", {}, groups.map(([g, l]) => h("button.t", { type: "button", "aria-pressed": String(filter === g), onclick: () => { filter = g; rerender(); } }, l))) : null,
    rows.length ? rows : empty("No projects on the go. Ideas can stay ideas; when one feels ready, make it a project.")), pane);
}

/** Arrow keys move down the list, Enter opens. */
export function projectKeys(e) {
  if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); move(e.key === "ArrowUp" ? -1 : 1); }
  else if (e.key === "Enter" && !e.target.closest?.("a,button")) openPointed();
}

const area = new Map(); // media id -> pixels, once it has loaded
/** The largest image leads. A project without one shows its stages as text. */
function preview(p) {
  const about = p.description ? h("p.lead", {}, p.description) : null, media = imagesOf(p.id);
  if (!media.length) {
    return h("div", {}, about, h("div.plate", {}, stagesOf(p.id).map((m) => h("div", {}, h("p", {}, m.title),
      store.s.tasks.filter((t) => t.milestone_id === m.id).sort(byPlace).map((t) => h("p.soft", {}, t.title))))));
  }
  const spot = h("div.lead-image");
  Promise.all(media.map((m) => new Promise((res) => {
    if (area.has(m.id)) return res();
    const i = new Image();
    i.onload = () => { area.set(m.id, i.naturalWidth * i.naturalHeight); res(); };
    i.onerror = () => { area.set(m.id, 0); res(); };
    i.src = mediaSrc(m);
  }))).then(() => {
    const lead = media.reduce((a, b) => (area.get(b.id) > area.get(a.id) ? b : a));
    if (area.get(lead.id)) spot.append(h("img", { src: mediaSrc(lead), alt: lead.caption || "Lead image of " + p.title, onload: (e) => { e.target.style.width = e.target.naturalWidth * 2 + "px"; } }));
  });
  return h("div", {}, spot, about);
}

function termHint() {
  const s = store.s, t = today();
  if (!t?.term?.inTerm || s.prefs.mode !== "break" || s.prefs.dismissed_term_hint === s.today) return null;
  return h("p.hint-bar", {}, "Your timetable looks like term time. ",
    h("button.act", { type: "button", onclick: () => act("PUT", "prefs", { mode: "term" }) }, "Switch to term mode"), " ",
    h("button.act", { type: "button", onclick: () => act("PUT", "prefs", { dismissed_term_hint: s.today }) }, "Not now"));
}

// ---------- one project ----------
const TABS = "dash.explore.tabs"; // the tab each project was left on
const readTabs = () => { try { return JSON.parse(localStorage.getItem(TABS)) || {}; } catch { return {}; } };
export const lastTab = (id) => readTabs()[id] || "plan";
function keepTab(id, tab) {
  const all = readTabs();
  if (all[id] !== tab) { all[id] = tab; try { localStorage.setItem(TABS, JSON.stringify(all)); } catch { /* it opens on the plan next time */ } }
}

export function projectPage(id, tab) {
  const p = by.projects[id];
  if (!p) return empty("That project doesn't exist any more.", h("a.key", { href: "#projects" }, "All projects"));
  const on = (tab || lastTab(id)) === "journal" ? "journal" : "plan";
  return [projectBar(p, on), on === "journal" ? journal(p) : planPage(p)];
}

/** Back, the name, the tabs and the one next step. The canvas is a page of its own because it needs all the space. */
export function projectBar(p, on) {
  keepTab(p.id, on);
  const sm = p.summary, tab = (k, href, label) => h("a", { href, "aria-current": on === k && "page" }, label);
  return bar("#projects", "Back to projects", titleInput(p.title, (v) => act("PUT", "projects/" + p.id, { title: v })),
    h("nav", { "aria-label": "This project" }, tab("plan", `#project/${p.id}/plan`, sm.tasks_total ? `Plan (${sm.tasks_done} of ${sm.tasks_total} done)` : "Plan"),
      tab("canvas", "#canvas/" + p.id, "Canvas"), tab("journal", `#project/${p.id}/journal`, "Journal")),
    nextStep(p));
}
function nextStep(p) {
  const next = p.summary.next_task && by.tasks[p.summary.next_task.id];
  if (p.status === "paused") return h("div.next", {}, h("p.soft", {}, "Paused, with its place kept"), h("button.act", { type: "button", onclick: () => act("POST", `projects/${p.id}/resume`, {}) }, "Resume"));
  if (!p.summary.tasks_total) return h("div.next", {}, h("button.act", { type: "button", onclick: () => talkAbout(p, "Help me break this project into stages and tasks. If you need to know something first, ask me once, then suggest the plan.") }, "Break it down with the companion"));
  if (!next) return null;
  const stuck = ["blocked", "learning_required"].includes(next.status);
  const running = store.s.sessions.some((x) => x.status === "active" && x.task_id === next.id);
  return h("div.next", {}, h("p.soft", { title: next.title }, (running ? "Now: " : "Next: ") + next.title),
    stuck ? h("button.act", { type: "button", onclick: () => showTask(next.id, p.id) }, "See what's in the way")
      : running ? null : h("button.act", { type: "button", onclick: () => startTask(next, p) }, "Start next task" + (next.estimate_min ? ", " + fmtMin(next.estimate_min) : "")));
}
const startTask = (t, p) => startActivity({ title: t.title, minutes: t.estimate_min || 60, ref: { task_id: t.id, project_id: p.id, skill_id: t.skill_id, interest_id: linked("project_interests", p.id)[0] } });

/** Go to a task, opened, on its project's plan. */
export function showTask(id, projectId) {
  openTasks.add(id);
  const to = `#project/${projectId}/plan`;
  if (location.hash === to) rerender(); else location.hash = to;
}

function planPage(p) { return h("div.cols", {}, facts(p), plan(p)); }

// ---------- facts ----------
const moreOpen = new Set();
function facts(p) {
  const s = store.s, id = p.id, sm = p.summary, idea = p.idea_id && by.ideas[p.idea_id];
  const ints = linked("project_interests", id).filter((x) => by.interests[x]), sks = linked("project_skills", id).filter((x) => by.skills[x]);
  const put = (k) => (v) => act("PUT", "projects/" + id, { [k]: v });
  const text = (label, k, placeholder) => fact(label, inlineText(p[k], put(k), { multiline: true, placeholder }));
  const pick = (title, all, ids, other) => h("button.act", { type: "button", onclick: () => linkPicker(title, all, ids, (x) => act("PUT", `projects/${id}/links/${other}`, { ids: x })) }, ids.length ? "Edit" : "Add");
  const last = sm.last_session;
  return h("div.facts", {},
    fact("Status", select(LABEL.project, p.status, put("status"))),
    fact("Type", select(LABEL.kind, p.kind, put("kind"))),
    fact("Interests", ints.map((x, n) => [n ? ", " : "", link("interest", by.interests[x])]), " ", pick("Interests", s.interests.filter((x) => x.status !== "archived"), ints, "interests")),
    text("Outcome", "outcome", "What you'll have at the end"),
    text("Description", "description", "What it is"),
    last ? fact("Last session, " + fmtDate(last.date), h("p", {}, last.activity), last.outcome ? h("p", {}, last.outcome) : null, last.next_step ? h("p", {}, "Next time: " + last.next_step) : null) : null,
    sm.last_done ? fact("Last finished", sm.last_done.title + ", " + ago(sm.last_done.at)) : null,
    h("details.more", { open: moreOpen.has(id), ontoggle: (e) => { if (e.target.open) moreOpen.add(id); else moreOpen.delete(id); } }, h("summary", {}, "More about this project"),
      fact("Estimate", inlineText(p.estimate, put("estimate"), { placeholder: "e.g. 3 weekends" })),
      fact("Difficulty", select({ "": "Not set", 1: "1 of 5", 2: "2 of 5", 3: "3 of 5", 4: "4 of 5", 5: "5 of 5" }, String(p.difficulty || ""), (v) => put("difficulty")(v || null))),
      fact("Skills it needs", sks.map((x, n) => [n ? ", " : "", link("skill", by.skills[x])]), " ", pick("Skills", s.skills, sks, "skills")),
      text("Materials and equipment", "materials", "What you need to have"),
      text("Notes", "notes", "Anything to remember"),
      fact("Tags", tagEditor("project", "projects", id)),
      fact("Portfolio", h("label.check", {}, h("input", { type: "checkbox", checked: !!p.portfolio, onchange: (e) => put("portfolio")(e.target.checked) }), "Show it in my portfolio (private, on this Mac)")),
      idea ? fact("Started from the idea", link("idea", idea)) : null,
      fact("Started", fmtDate(p.created_at, { day: "numeric", month: "short", year: "numeric" })),
      fact("Last worked on", ago(p.last_activity_at)),
      h("div.actions", {},
        GROUPS.active.includes(p.status) ? h("button.key", { type: "button", onclick: () => act("POST", `projects/${id}/pause`, {}, "Paused. It keeps its place.") }, "Pause") : null,
        h("button.key", { type: "button", onclick: () => deleteProject(p) }, "Delete project"))));
}

// ---------- plan: stages and tasks ----------
const tool = (text, label, onclick, disabled) => h("button.tool", { type: "button", title: label, "aria-label": label, disabled, onclick }, text);
function plan(p) {
  const ms = stagesOf(p.id), ts = store.s.tasks.filter((t) => t.project_id === p.id).sort(byPlace);
  const loose = ts.filter((t) => !t.milestone_id);
  const addStage = addInput("addStage", "Add a stage", (title) => act("POST", "milestones", { project_id: p.id, title }));
  const stage = (m, tasks, i) => h("section.stage" + (m?.done_at ? ".done" : ""), {},
    h("div.stage-head", {}, m ? inlineText(m.title, (v) => act("PUT", "milestones/" + m.id, { title: v }), { multiline: true, cls: "stage-title" }) : h("p", {}, ms.length ? "Not in a stage" : "Tasks"),
      m ? h("div.stage-tools", {},
        h("label.check", {}, h("input", { type: "checkbox", checked: !!m.done_at, onchange: (e) => act("PUT", "milestones/" + m.id, { done: e.target.checked }) }), "Done"),
        tool("Up", "Move stage up", () => moveStage(ms, i, -1), i === 0), tool("Down", "Move stage down", () => moveStage(ms, i, 1), i === ms.length - 1),
        tool("Delete", "Delete stage (its tasks stay)", async () => { if (await confirmDialog(`Delete the stage “${m.title}”? Its tasks are kept.`, "Delete")) act("DELETE", "milestones/" + m.id); })) : null),
    h("div", {}, h("ol.tasks", { ondragover: (e) => e.preventDefault(), ondrop: (e) => dropOn(e, p, m, null) }, tasks.map((t) => taskRow(t, p, ms))), addTask(p, m)));
  return h("div.plan", {},
    ms.map((m, i) => stage(m, ts.filter((t) => t.milestone_id === m.id), i)),
    loose.length || !ms.length ? stage(null, loose) : null,
    ideasToUse(p), references(p),
    h("section.stage", {}, addStage, h("div.soft", {}, "Click a task to open it. Drag it, or press Alt with an arrow key, to move it. ",
      h("button.act", { type: "button", onclick: () => talkAbout(p, "Propose stages and tasks for this project that fit it (not a fixed template).") }, "Propose a breakdown with the companion"))));
}

/** Ideas kept for this project. The picker starts with ones that share its interests. */
function ideasToUse(p) {
  const ids = linked("idea_projects", p.id, 1).filter((x) => by.ideas[x] && by.ideas[x].status !== "archived"), mine = new Set(linked("project_interests", p.id));
  const near = (i) => ids.includes(i.id) || linked("idea_interests", i.id).some((x) => mine.has(x));
  const all = store.s.ideas.filter((i) => i.status !== "archived" && i.id !== p.idea_id).map((i) => ({ id: i.id, name: nameOf(i), near: near(i) })).sort((a, b) => b.near - a.near);
  if (!ids.length && !all.length) return null;
  return h("section.stage", {}, h("div.stage-head", {}, h("p", {}, "Ideas to use")),
    h("div", {}, ids.map((x) => by.ideas[x]).map((i) => h("div.ref-row", {}, h("p", {}, link("idea", i, nameOf(i)), i.url ? [" ", h("a.act", { href: i.url, target: "_blank", rel: "noopener noreferrer" }, "Open on " + siteOf(i.url))] : null), noteOf(i) ? h("p.soft", {}, noteOf(i)) : null)),
      h("button.act", { type: "button", onclick: () => linkPicker("Ideas to use", all, ids, (x) => act("PUT", `projects/${p.id}/links/ideas`, { ids: x })) }, ids.length ? "Edit ideas" : "Add from your ideas")));
}

function references(p) {
  const s = store.s, ids = linked("resource_projects", p.id, 1).filter((x) => by.resources[x] && by.resources[x].status !== "archived");
  const edit = () => linkPicker("References", s.resources.filter((r) => r.status !== "archived"), ids, async (want) => {
    for (const r of s.resources) {
      const now = linked("resource_projects", r.id), has = now.includes(p.id);
      if (has !== want.includes(r.id) && r.status !== "archived") await api("PUT", `resources/${r.id}/links/projects`, { ids: has ? now.filter((x) => x !== p.id) : [...now, p.id] });
    }
    await refresh();
  });
  return h("section.stage", {}, h("div.stage-head", {}, h("p", {}, "References")),
    h("div", {}, ids.map((x) => by.resources[x]).map((r) => h("p.ref-row", {}, link("resource", r), h("span.soft", {}, " " + (LABEL.resource[r.kind] || r.kind)),
      r.url ? [" ", h("a.act", { href: r.url, target: "_blank", rel: "noopener" }, "Open")] : null)),
      h("button.act", { type: "button", onclick: edit }, ids.length ? "Edit references" : "Add from the library")));
}

async function moveStage(ms, i, d) {
  const ids = ms.map((m) => m.id);
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  await act("POST", "milestones/reorder", { ids });
}

const addTask = (p, m) => addInput("addTask-" + (m ? m.id : ""), "Add a task", (title) => act("POST", "tasks", { project_id: p.id, milestone_id: m ? m.id : null, title }));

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
  const open = openTasks.has(t.id), done = t.status === "completed";
  const deps = linked("task_dependencies", t.id).map((x) => by.tasks[x]).filter(Boolean);
  const waiting = deps.filter((d) => d.status !== "completed");
  const blocker = store.s.blockers.find((b) => b.task_id === t.id && !b.resolved_at);
  const word = p.summary.next_task?.id === t.id && !["blocked", "learning_required"].includes(t.status) ? "Next" : waiting.length ? "Waits on " + waiting.length
    : ["not_started", "completed"].includes(t.status) ? "" : LABEL.task[t.status];
  return h("li.task" + (done ? ".done" : ""), {
    draggable: !open, // an open task has text to select
    ondragstart: (e) => { dragId = t.id; e.dataTransfer.effectAllowed = "move"; },
    ondrop: (e) => dropOn(e, p, t.milestone_id ? by.milestones[t.milestone_id] : null, t),
  },
    h("div.task-line", {},
      h("input", { type: "checkbox", id: "done-" + t.id, checked: done, "aria-label": "Done: " + t.title, onchange: (e) => act("PUT", "tasks/" + t.id, { status: e.target.checked ? "completed" : "ready" }) }),
      h("button.task-title", { type: "button", id: "task-" + t.id, "aria-expanded": String(open), onclick: () => { open ? openTasks.delete(t.id) : openTasks.add(t.id); rerender(); },
        onkeydown: (e) => { if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); nudge(t, e.key === "ArrowUp" ? -1 : 1); } } }, t.title),
      h("span.num", {}, fmtMin(t.estimate_min)), h("span", { title: waiting.length ? "Waiting on: " + waiting.map((d) => d.title).join(", ") : "" }, word)),
    open ? taskDetail(t, p, ms, deps, blocker) : blocker ? h("p.blocker-line", {}, "Stuck: " + (blocker.summary || "not described yet")) : null);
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
      h("label.field.wide", {}, h("span.lbl", {}, "Task"), inlineText(t.title, (v) => (v.trim() ? act("PUT", "tasks/" + t.id, { title: v.trim() }) : rerender()))),
      h("label.field", {}, h("span.lbl", {}, "Description"), inlineText(t.description, (v) => act("PUT", "tasks/" + t.id, { description: v }), { multiline: true, placeholder: "What this involves" })),
      h("label.field", {}, h("span.lbl", {}, "Notes"), inlineText(t.notes, (v) => act("PUT", "tasks/" + t.id, { notes: v }), { multiline: true, placeholder: "Anything to remember" })),
      h("div.task-side", {},
        h("label.field", {}, h("span.lbl", {}, "Status"), select(LABEL.task, t.status, (v) => (["blocked", "learning_required"].includes(v) ? blockFlow(t, v) : act("PUT", "tasks/" + t.id, { status: v })))),
        h("label.field", {}, h("span.lbl", {}, "Estimate (min)"), h("input", { type: "number", min: 1, max: 6000, value: t.estimate_min || "", onchange: (e) => act("PUT", "tasks/" + t.id, { estimate_min: e.target.value || null }) })),
        h("label.field", {}, h("span.lbl", {}, "Skill"), h("select", { onchange: (e) => act("PUT", "tasks/" + t.id, { skill_id: e.target.value || null }) },
          h("option", { value: "" }, "None"), s.skills.map((k) => h("option", { value: k.id, selected: k.id === t.skill_id }, k.name)))),
        h("label.field", {}, h("span.lbl", {}, "Stage"), h("select", { onchange: (e) => act("PUT", "tasks/" + t.id, { milestone_id: e.target.value || null }) },
          h("option", { value: "" }, "None"), ms.map((m) => h("option", { value: m.id, selected: m.id === t.milestone_id }, m.title)))))),
    h("div.task-links", {},
      h("p", {}, h("b", {}, "Waits on: "), deps.length ? deps.map((d, i) => [i ? ", " : "", d.title, d.status === "completed" ? " ✓" : ""]) : h("span.muted", {}, "nothing"), " ",
        h("button.link", { type: "button", onclick: () => linkPicker("This task waits on…", s.tasks.filter((x) => x.project_id === p.id && x.id !== t.id), deps.map((d) => d.id), (ids) => act("PUT", `tasks/${t.id}/links/dependencies`, { ids })) }, "Edit")),
      h("p", {}, h("b", {}, "Resources: "), res.length ? res.map((r, i) => [i ? ", " : "", link("resource", r)]) : h("span.muted", {}, "none"), " ",
        h("button.link", { type: "button", onclick: () => linkPicker("Resources for this task", s.resources.filter((r) => r.status !== "archived"), res.map((r) => r.id), (ids) => act("PUT", `tasks/${t.id}/links/resources`, { ids })) }, "Edit")),
      exercises.length ? h("p", {}, h("b", {}, "Practice for this: "), exercises.map((e, i) => [i ? ", " : "", e.title, e.status === "done" ? " ✓" : ""])) : null),
    notesOf("task", t.id).length ? h("ul.notes.compact", {}, notesOf("task", t.id).map((n) => h("li.note." + n.kind, {}, h("p.note-meta", {}, n.kind === "ai" ? "Companion" : n.kind, " · ", fmtDate(n.created_at)), h("p.note-body", {}, n.body)))) : null,
    h("div.actions", {},
      t.status !== "completed" ? h("button.key.orange", { type: "button", onclick: () => startTask(t, p) }, "Start session") : null,
      h("button.key", { type: "button", onclick: () => logSession({ activity: t.title, kind: "project", project_id: p.id, task_id: t.id, skill_id: t.skill_id }) }, "Log time"),
      !blocker && t.status !== "completed" ? h("button.key", { type: "button", onclick: () => blockFlow(t) }, "I'm stuck on this") : null,
      h("button.key", { type: "button", onclick: () => nudge(t, -1) }, "Move up"), h("button.key", { type: "button", onclick: () => nudge(t, 1) }, "Move down"),
      h("button.key", { type: "button", onclick: async () => { if (await confirmDialog(`Delete “${t.title}”?`, "Delete")) act("DELETE", "tasks/" + t.id); } }, "Delete")));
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
      { name: "skill_id", label: "Skill", type: "select", blank: "None", options: store.s.skills.map((k) => ({ value: k.id, label: k.name })) },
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

// ---------- journal: everything dated, newest first ----------
let uploadKind = "development", noteKind = "note";
function journal(p) {
  const s = store.s, media = imagesOf(p.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const entries = [
    ...media.map((m) => ({ at: m.created_at, kind: LABEL.media[m.kind], body: imageEntry(m, media, p.title), remove: () => remove("Remove this image? If it's on the canvas, it goes from there too.", "Remove", "media/" + m.id) })),
    ...notesOf("project", p.id).map((n) => ({ at: n.created_at, kind: { ai: "Companion's note", reflection: "Reflection" }[n.kind] || "Note", body: h("p.note-body", {}, n.kind === "ai" ? n.body.replaceAll("**", "") : n.body), remove: () => remove("Delete this note?", "Delete", "notes/" + n.id) })),
    ...s.sessions.filter((x) => x.project_id === p.id && x.status === "done").map((x) => ({ at: x.date + "T23:59:59", kind: "Session" + (x.duration_min ? ", " + fmtMin(x.duration_min) : ""), body: [h("p", {}, x.activity), h("p", {}, x.outcome), h("p", {}, x.reflection)] })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const note = h("textarea", { id: "journalNote", rows: 2, "aria-label": "New entry", placeholder: "What happened, what you noticed, what you'd change" });
  const caption = h("input", { placeholder: "Caption (optional)", "aria-label": "Caption" });
  return h("div.journal", {},
    h("div.journal-add", {},
      h("div", {}, note, h("div.row-line", {}, select({ note: "Note", reflection: "Reflection" }, noteKind, (v) => { noteKind = v; }),
        h("button.key", { type: "button", onclick: () => submit(note, (body) => act("POST", "notes", { entity_type: "project", entity_id: p.id, kind: noteKind, body })) }, "Add to the journal"))),
      h("div", {}, caption, h("div.row-line", {}, select(LABEL.media, uploadKind, (v) => { uploadKind = v; }),
        h("button.key", { type: "button", onclick: async () => {
          for (const d of await pickImages(true)) await api("POST", "media", { data_url: d, project_id: p.id, kind: uploadKind, caption: caption.value }).catch((e) => toast(e.message, true));
          refresh();
        } }, "Add images")))),
    entries.map((e) => h("div.r4.entry", {}, h("span.num", {}, fmtDate(e.at, { day: "numeric", month: "short", year: "numeric" })), h("span.soft", {}, e.kind), h("div", {}, e.body),
      h("div", {}, e.remove ? h("button.tool", { type: "button", onclick: e.remove }, "Remove") : null))));
}
const remove = async (question, yes, path) => { if (await confirmDialog(question, yes)) act("DELETE", path); };
const imageEntry = (m, all, title) => [picture(m, all, title), inlineText(m.caption, (v) => act("PUT", "media/" + m.id, { caption: v }), { placeholder: "Add a caption" })];

async function deleteProject(p) {
  if (await confirmDialog(`Delete “${p.title}” and its stages, tasks and images? Its entries in your history stay. (Pausing or marking it abandoned keeps everything.)`, "Delete")) {
    await act("DELETE", "projects/" + p.id);
    location.hash = "#projects";
  }
}
