// Development history and portfolio: what you explored, learned, made and struggled with, over time.
import { h, store, by, act, linked, notesOf, LABEL, fmtDate, fmtMin, section, empty, select, mediaSrc } from "./ui.js";
import { practiceStats } from "./suggest.js";
import { link } from "./actions.js";
import { openCompanion } from "./companion.js";

const rerender = () => { for (const f of store.listeners) f(); };
let filt = { interest: "", kind: "" };

const KIND = {
  project_started: "Started", project_done: "Finished", project_paused: "Paused", project_resumed: "Picked back up", project_status: "Project",
  task_done: "Done", milestone: "Stage reached", session: "Practised", exercise_done: "Learned", skill_level: "Skill moved on",
  blocked: "Got stuck", unblocked: "Got unstuck", idea: "Idea", interest_status: "Interest", media: "Image", mode: "Mode",
};
const GROUP = { made: ["project_started", "project_done", "milestone", "task_done", "media"], learned: ["exercise_done", "skill_level", "unblocked", "blocked"],
  practised: ["session"], explored: ["idea", "interest_status", "project_paused", "project_resumed", "project_status", "mode"] };

export function historyPage(_, name) {
  if (name === "portfolio") return portfolio();
  const s = store.s;
  const all = practiceStats(s, null);
  const ev = s.events.filter((e) => (!filt.kind || GROUP[filt.kind].includes(e.kind)) &&
    (!filt.interest || e.interest_id === filt.interest || (e.project_id && linked("project_interests", e.project_id).includes(filt.interest)) ||
      (e.skill_id && linked("interest_skills", e.skill_id, 1).includes(filt.interest))));
  const months = {};
  for (const e of ev) (months[e.created_at.slice(0, 7)] ||= []).push(e);
  const finished = s.projects.filter((p) => p.status === "completed");
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "History")),
      h("div.actions", {},
        h("a.key", { href: "#portfolio" }, "Portfolio"),
        h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "review", prompt: "Look back over my recent development with me: what I explored, learned and made, and what I struggled with." }) }, "Reflect with the companion"))),
    h("div.stats", {}, h("div.stat", {}, h("p.lbl", {}, "So far"), h("div.stat-items", {},
      [[s.interests.filter((i) => i.status !== "archived").length, "interests"], [finished.length, "projects finished"], [all.sessions, "sessions"],
        [fmtMin(all.minutes) || "0 min", "practice"], [s.exercises.filter((e) => e.status === "done").length, "concepts and exercises"],
        [s.skill_history.length, "skill changes"]].map(([v, l]) => h("div.si", {}, h("b", {}, String(v)), h("span", {}, l)))))),
    h("div.filters", {},
      select({ "": "Everything", made: "What I made", learned: "What I learned", practised: "What I practised", explored: "What I explored" }, filt.kind, (v) => { filt.kind = v; rerender(); }),
      select({ "": "All interests", ...Object.fromEntries(s.interests.map((i) => [i.id, i.name])) }, filt.interest, (v) => { filt.interest = v; rerender(); })),
    ev.length ? Object.entries(months).map(([m, list]) => section(h("h2", {}, fmtDate(m + "-15", { month: "long", year: "numeric" })),
      h("ol.history", {}, list.map((e) => h("li.ev.ev-" + e.kind, {},
        h("span.when", {}, fmtDate(e.created_at, { day: "numeric", month: "short" })),
        h("span.ev-kind", {}, KIND[e.kind] || e.kind),
        h("span.ev-title", {}, e.project_id && by.projects[e.project_id] && !e.kind.startsWith("project") ? [e.title, h("span.muted", {}, " · "), link("project", by.projects[e.project_id])]
          : e.project_id && by.projects[e.project_id] ? link("project", by.projects[e.project_id], e.title)
            : e.skill_id && by.skills[e.skill_id] ? link("skill", by.skills[e.skill_id], e.title) : e.title,
          e.detail ? h("span.muted", {}, " — " + e.detail.replaceAll("_", " ")) : null))))))
      : empty("Your history fills in as you work: sessions, finished tasks and stages, things learned, skills moving on, getting unstuck."),
  ];
}

function portfolio() {
  const s = store.s;
  const list = s.projects.filter((p) => p.portfolio || p.status === "completed");
  const shown = list.filter((p) => p.portfolio);
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, h("a", { href: "#history" }, "History"), " / "), h("h1", {}, "Portfolio")),
      h("p.sub", {}, "Private, on this Mac. Projects appear here when you tick “Show in my portfolio”.")),
    shown.length ? h("div.portfolio", {}, shown.map((p) => {
      const media = s.media.filter((m) => m.project_id === p.id);
      const final = media.filter((m) => m.kind === "final");
      const hero = final[final.length - 1] || media[media.length - 1];
      const reflections = notesOf("project", p.id, "reflection");
      return h("article.folio", {},
        hero ? h("img", { src: mediaSrc(hero), alt: hero.caption || p.title, loading: "lazy" }) : h("div.folio-blank", {}, "No images yet"),
        h("div.folio-text", {},
          h("p.eyebrow", {}, linked("project_interests", p.id).map((i) => by.interests[i]?.name).filter(Boolean).join(" · "), p.completed_at ? " · " + fmtDate(p.completed_at, { month: "long", year: "numeric" }) : ""),
          h("h3", {}, link("project", p)),
          p.outcome ? h("p", {}, p.outcome) : p.description ? h("p", {}, p.description) : null,
          reflections.length ? h("p.reflect", {}, reflections[reflections.length - 1].body) : null,
          media.length > 1 ? h("div.folio-strip", {}, media.slice(-6).map((m) => h("img", { src: mediaSrc(m), alt: m.caption || LABEL.media[m.kind], title: LABEL.media[m.kind], loading: "lazy" }))) : null));
    })) : empty("Nothing in the portfolio yet."),
    list.filter((p) => !p.portfolio).length ? section(h("h2", {}, "Finished, not shown"), h("ul.plain", {}, list.filter((p) => !p.portfolio).map((p) => h("li", {}, link("project", p), " ",
      h("button.link", { type: "button", onclick: () => act("PUT", "projects/" + p.id, { portfolio: true }) }, "Add to portfolio"))))) : null,
  ];
}
