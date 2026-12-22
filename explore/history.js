// Development history and portfolio: what you explored, learned, made and struggled with, over time.
import { h, store, by, act, linked, notesOf, fmtDate, fmtMin, section, empty, bar, pageHead, select } from "./ui.js";
import { practiceStats } from "./suggest.js";
import { link, logSession } from "./actions.js";
import { openCompanion } from "./companion.js";
import { sessionRow, reserve } from "./practice.js";
import { picture } from "./viewer.js";

const rerender = () => { for (const f of store.listeners) f(); };
let filt = { interest: "", kind: "" };

const KIND = {
  project_started: "Started", project_done: "Finished", project_paused: "Paused", project_resumed: "Picked back up", project_status: "Project",
  task_done: "Done", milestone: "Stage reached", session: "Practised", exercise_done: "Learned", skill_level: "Skill moved on",
  blocked: "Got stuck", unblocked: "Got unstuck", idea: "Idea", interest_status: "Interest", media: "Image", mode: "Mode",
};
const GROUP = { made: ["project_started", "project_done", "milestone", "task_done", "media"], learned: ["exercise_done", "skill_level", "unblocked", "blocked"],
  practised: ["session"], explored: ["idea", "interest_status", "project_paused", "project_resumed", "project_status", "mode"] };

export function historyPage() {
  const s = store.s;
  const inKind = (kinds) => (e) => kinds.includes(e.kind);
  const list = s.events.filter((e) => (!filt.kind || GROUP[filt.kind].includes(e.kind)) &&
    (!filt.interest || e.interest_id === filt.interest || (e.project_id && linked("project_interests", e.project_id).includes(filt.interest)) ||
      (e.skill_id && linked("interest_skills", e.skill_id, 1).includes(filt.interest))));
  // Finished sessions are shown from their own records, with what you wrote about them; the event would repeat them.
  const sessions = s.sessions.filter((x) => x.status === "done" && (!filt.kind || filt.kind === "practised") &&
    (!filt.interest || x.interest_id === filt.interest || (x.project_id && linked("project_interests", x.project_id).includes(filt.interest))));
  const rows = [...grouped(list.filter((e) => e.kind !== "session")).map((e) => ({ at: e.created_at, el: () => eventRow(e) })),
    ...sessions.map((x) => ({ at: (x.date || x.created_at.slice(0, 10)) + "T12:00:00", el: () => sessionRow(x) }))].sort((a, b) => b.at.localeCompare(a.at));
  const months = new Map();
  for (const r of rows) { const m = r.at.slice(0, 7); months.set(m, [...(months.get(m) || []), r]); }
  const planned = s.sessions.filter((x) => x.status === "planned").sort((a, b) => (a.scheduled_for || "").localeCompare(b.scheduled_for || ""));
  const kinds = Object.entries({ made: "Made", learned: "Learned", practised: "Practised", explored: "Explored" }).filter(([k]) => s.events.some(inKind(GROUP[k])) || (k === "practised" && s.sessions.some((x) => x.status === "done")));
  const all = practiceStats(s, null);
  return [
    pageHead("History", h("button.key", { type: "button", onclick: () => logSession({ kind: "micro" }) }, "Log a session"), h("button.key", { type: "button", onclick: reserve }, "Reserve time"),
      s.projects.some((p) => p.portfolio || p.status === "completed") ? h("a.key", { href: "#portfolio" }, "Portfolio") : null,
      h("button.key", { type: "button", onclick: () => openCompanion({ role: "review", prompt: "Look back over my recent development with me: what I explored, learned and made, and what I struggled with." }) }, "Look back with the companion")),
    h("div.filters", {}, [["", "Everything"], ...kinds].map(([k, l]) => h("button.t", { type: "button", "aria-pressed": String(filt.kind === k), onclick: () => { filt.kind = k; rerender(); } }, l)),
      select({ "": "All interests", ...Object.fromEntries(s.interests.map((i) => [i.id, i.name])) }, filt.interest, (v) => { filt.interest = v; rerender(); })),
    planned.length ? section(h("h2", {}, "Reserved time"), planned.map(sessionRow)) : null,
    all.sessions ? h("p.soft.total", {}, `${all.sessions} session${all.sessions === 1 ? "" : "s"} so far, ${fmtMin(all.minutes)} in all.`) : null,
    rows.length ? [...months].map(([m, r]) => section(h("h2", {}, fmtDate(m + "-15", { month: "long", year: "numeric" })), r.map((x) => x.el()))) : empty("Nothing here yet."),
  ];
}

/** Images added to one project on one day make one line. */
function grouped(list) {
  const first = new Map(), out = [];
  for (const e of list) {
    const key = e.kind === "media" && e.project_id ? e.project_id + e.created_at.slice(0, 10) : null, seen = key && first.get(key);
    if (seen) { seen.count++; continue; }
    const row = { ...e, count: 1 };
    if (key) first.set(key, row);
    out.push(row);
  }
  return out;
}
function eventRow(e) {
  const p = e.project_id && by.projects[e.project_id], k = e.skill_id && by.skills[e.skill_id];
  const images = e.kind === "media" && p;
  return h("div.r4", {}, h("span.num.soft", {}, fmtDate(e.created_at, { day: "numeric", month: "short" })), h("span.soft", {}, KIND[e.kind] || e.kind.replaceAll("_", " ")),
    h("div", {}, h("p", {}, images ? (e.count > 1 ? `${e.count} images` : "An image") : e.kind.startsWith("project") && p ? link("project", p) : k ? link("skill", k, e.title) : e.title),
      e.detail && !images ? h("p.soft", {}, e.detail.replaceAll("_", " ")) : null),
    h("div", {}, p && !e.kind.startsWith("project") ? h("p", {}, link("project", p)) : null));
}

export function portfolioPage() {
  const s = store.s, shown = s.projects.filter((p) => p.portfolio), hidden = s.projects.filter((p) => p.status === "completed" && !p.portfolio);
  return [
    bar("#history", "Back to history", "Portfolio"),
    shown.map((p) => {
      const media = s.media.filter((m) => m.project_id === p.id), final = media.filter((m) => m.kind === "final");
      const hero = final[final.length - 1] || media[media.length - 1];
      const reflection = notesOf("project", p.id, "reflection").pop();
      return h("article.folio", {}, h("div", {}, h("p", {}, link("project", p)), p.completed_at ? h("p.soft", {}, fmtDate(p.completed_at, { month: "long", year: "numeric" })) : null,
        p.outcome || p.description ? h("p", {}, p.outcome || p.description) : null, reflection ? h("p", {}, reflection.body) : null, media.length > 1 ? h("p.soft", {}, media.length + " images") : null),
        hero ? picture(hero, media, p.title) : null);
    }),
    shown.length ? null : empty("Nothing shown yet. Tick “Show it in my portfolio” on a project's plan, or add a finished one here."),
    hidden.length ? section(h("h2", {}, "Finished, not shown"), hidden.map((p) => h("p.pair", {}, link("project", p), h("button.act", { type: "button", onclick: () => act("PUT", "projects/" + p.id, { portfolio: true }) }, "Add to portfolio")))) : null,
  ];
}
