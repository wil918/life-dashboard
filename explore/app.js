// Explore: the shell. Routing by hash, the two edges of the screen, quick capture, the running session.
import { h, $, store, by, refresh, api, act, toast, fmtMin } from "./ui.js";
import { openCompanion, closeCompanion } from "./companion.js";
import { logSession } from "./actions.js";
import { interestsPage, interestPage, ideasPage, ideaPage } from "./interests.js";
import { closeIdeaMap } from "./idea-map.js";
import { splitLink } from "../food/ideas.js";
import { projectsPage, projectPage, projectBar, projectKeys, lastTab } from "./projects.js";
import { learningPage, pathwayPage, skillPage } from "./learning.js";
import { settingsPage } from "./practice.js";
import { libraryPage, resourcePage } from "./library.js";
import { historyPage, portfolioPage } from "./history.js";
import { canvasPage, closeCanvas } from "./canvas/page.js";
import { today, hm } from "./timetable.js";

const canvas = (id) => (by.projects[id] ? [projectBar(by.projects[id], "canvas"), canvasPage(id)] : projectPage(id));
const ROUTES = {
  projects: projectsPage, project: projectPage, canvas, interests: interestsPage, interest: interestPage, ideas: ideasPage, idea: ideaPage,
  learning: learningPage, pathway: pathwayPage, skill: skillPage, library: libraryPage, resource: resourcePage,
  history: historyPage, portfolio: portfolioPage, settings: settingsPage,
};
const NAV_OF = { interest: "interests", idea: "ideas", project: "projects", canvas: "projects", settings: "projects", pathway: "learning",
  skill: "learning", resource: "library", portfolio: "history" };

/** The page in the address, e.g. { name: "project", id: "ab12", tab: "journal" }. */
function where() {
  const [name, id, tab] = location.hash.slice(1).split("/");
  if (!Object.hasOwn(ROUTES, name)) return { name: "projects" };
  // A project opens on the tab it was left on.
  if (name === "project" && !tab && lastTab(id) === "canvas") return { name: "canvas", id };
  return { name, id, tab };
}

// Inside the room the page is framed, and "Window" goes back to it.
const framed = window.top !== window;
const leave = () => window.parent.postMessage({ type: "dash:home" }, location.origin);
$("#back").addEventListener("click", (e) => { if (framed) { e.preventDefault(); leave(); } });

let lastRoute = "";
function render() {
  if (!store.s) return;
  const { name, id, tab } = where();
  const view = $("#view"), route = [name, id, tab].join("/"), scroll = route === lastRoute ? view.scrollTop : 0;
  const active = document.activeElement;
  const keepFocus = active && view.contains(active) && active.id ? active.id : null;
  if (name !== "canvas") closeCanvas();
  if (name !== "ideas") closeIdeaMap();
  const drafts = route === lastRoute ? [...view.querySelectorAll("textarea[id], .add[id]")].filter((el) => el.value).map((el) => [el.id, el.value]) : [];
  const parts = [ROUTES[name](id, tab)].flat(Infinity).filter(Boolean);
  const bar = parts.find((x) => x.classList?.contains("bar")), page = parts.filter((x) => x !== bar);
  document.body.dataset.page = name;
  $("#sub").hidden = !bar;
  $("#sub").replaceChildren(...(bar ? bar.childNodes : []));
  // The canvas keeps its element between redraws; putting it back in place would end a drag or drop the caret.
  if (page.length !== 1 || page[0] !== view.firstChild) view.replaceChildren(...page);
  for (const [k, text] of drafts) { const el = document.getElementById(k); if (el) el.value = text; }
  view.scrollTop = scroll;
  for (const a of document.querySelectorAll("#nav a")) {
    if (a.dataset.route === (NAV_OF[name] || name)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  if (keepFocus) document.getElementById(keepFocus)?.focus();
  lastRoute = route;
  drawEdges(name);
}
store.listeners.add(render);
addEventListener("hashchange", render);
// The timetable is read again now and then. Only what shows it is redrawn, so nothing half-typed is lost.
document.addEventListener("explore:timetable", () => {
  if (!store.s) return;
  const { name } = where();
  if (name === "projects" || (name === "settings" && !$("#view").contains(document.activeElement))) render();
  else $("#free").textContent = freeText();
});

// ---------- the bottom edge: clock, mode, running session, free time ----------
for (const b of document.querySelectorAll("#modes button")) b.addEventListener("click", async () => {
  await act("PUT", "prefs", { mode: b.dataset.mode });
  if (b.dataset.mode === "custom") location.hash = "#settings";
});

let ticks = null;
function drawEdges(name) {
  const s = store.s, running = s.sessions.find((x) => x.status === "active");
  $("#modes").hidden = name !== "projects";
  for (const b of document.querySelectorAll("#modes button")) b.setAttribute("aria-checked", b.dataset.mode === s.prefs.mode);
  $("#run").hidden = !running;
  ticks = null;
  if (running) {
    const t = h("span.num");
    ticks = () => { t.textContent = hms((Date.now() - new Date(running.started_at)) / 1000); };
    $("#run").replaceChildren(t, h("span.run-name", {}, running.activity || "Session"),
      h("button.act", { type: "button", onclick: () => logSession({}, running) }, "Finish"),
      h("button.act", { type: "button", title: "Discard this session", onclick: () => act("DELETE", "sessions/" + running.id, undefined, "Session discarded") }, "Discard"));
  }
  $("#free").textContent = freeText();
  tick();
}
function freeText() {
  const t = today(), f = t?.free;
  if (!t || (t.error && !t.count)) return ""; // the timetable comes from the fashion tool, which may be off
  if (!f) return "No more free time today";
  return f.now ? `Free for ${fmtMin(f.minutes)}, until ${f.before ? `${f.before} at ` : ""}${hm(f.until)}` : `Next free ${hm(f.from)} to ${hm(f.until)}`;
}
const two = (n) => String(Math.floor(n)).padStart(2, "0");
const hms = (s) => { s = Math.max(0, s); return `${two(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}`; };
function tick() {
  const d = new Date();
  $("#clock").textContent = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
  ticks?.();
}
tick(); setInterval(tick, 1000);
setInterval(() => { if (store.s) $("#free").textContent = freeText(); }, 60000);

// ---------- quick capture ----------
const cap = $("#capture"), capText = $("#captureText");
function openCapture() {
  if (!store.s) return;
  $("#captureInterest").replaceChildren(h("option", { value: "" }, "No interest yet"),
    ...store.s.interests.filter((i) => i.status !== "archived").map((i) => h("option", { value: i.id }, i.name)));
  cap.hidden = false; capText.focus();
}
const closeCapture = () => { cap.hidden = true; };
$("#captureBtn").addEventListener("click", () => (cap.hidden ? openCapture() : closeCapture()));
$("#captureX").addEventListener("click", closeCapture);
document.addEventListener("explore:capture", openCapture);
capText.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#captureForm").requestSubmit(); }
});
$("#captureForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = capText.value.trim();
  if (!text) return;
  try {
    const { url, rest } = splitLink(text);
    const idea = await api("POST", "ideas", { text: rest || text, url });
    capText.value = "";
    closeCapture();
    const iid = $("#captureInterest").value;
    if (iid) await api("PUT", `ideas/${idea.id}/links/interests`, { ids: [iid] });
    await refresh();
    location.hash = "#idea/" + idea.id;
  } catch (x) { toast(x.message, true); }
});

$("#companionBtn").addEventListener("click", () => {
  if (!$("#companion").hidden) return closeCompanion();
  const { name, id } = where();
  const ctx = { project: ["project", "project"], canvas: ["project", "project"], idea: ["idea", "idea"], pathway: ["learning", "pathway"], interest: ["general", "interest"],
    resource: ["learning", "resource"], history: ["review", null] }[name];
  openCompanion(ctx && id ? { role: ctx[0], entity_type: ctx[1], entity_id: id } : { role: ctx ? ctx[0] : "general" });
});

// ---------- keys ----------
// Esc closes what is open, then goes back to the list, then out to the room. On the canvas it only lets go of things.
addEventListener("keydown", (e) => {
  if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
  if (e.key === "Escape") {
    if (!cap.hidden) return closeCapture();
    if (!$("#companion").hidden) return closeCompanion();
    const el = document.activeElement;
    if (el?.matches?.("input,textarea,select,[contenteditable=true]")) return el.blur();
    const { name } = where(), back = $("#sub:not([hidden]) .back");
    if (name === "canvas") return;
    if (back) location.hash = back.hash; else if (framed) leave();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
  if (e.key === "n" || e.key === "N") { e.preventDefault(); openCapture(); }
  else if (where().name === "projects") projectKeys(e);
});

refresh().catch((e) => {
  $("#view").replaceChildren(h("p", {}, "Explore's data couldn't be loaded: " + e.message),
    h("p.soft", {}, "Explore needs the dashboard server: run python3 server.py and open http://localhost:8787/explore/"));
});
