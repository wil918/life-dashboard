// Explore: the shell. Routing by hash, the mode switch, quick capture, the running-session bar.
import { h, $, store, refresh, api, act, toast, fmtMin } from "./ui.js";
import { openCompanion, closeCompanion } from "./companion.js";
import { logSession } from "./actions.js";
import { overview } from "./overview.js";
import { interestsPage, interestPage, ideaPage } from "./interests.js";
import { projectsPage, projectPage } from "./projects.js";
import { learningPage, pathwayPage, skillPage } from "./learning.js";
import { practicePage } from "./practice.js";
import { libraryPage, resourcePage } from "./library.js";
import { historyPage } from "./history.js";
import { canvasPage, closeCanvas } from "./canvas/page.js";

const ROUTES = {
  overview, interests: interestsPage, interest: interestPage, idea: ideaPage, ideas: interestsPage,
  projects: projectsPage, project: projectPage, canvas: canvasPage, learning: learningPage, pathway: pathwayPage, skill: skillPage,
  practice: practicePage, library: libraryPage, resource: resourcePage, history: historyPage, portfolio: historyPage,
};
const NAV_OF = { interest: "interests", idea: "interests", ideas: "interests", project: "projects", canvas: "projects", pathway: "learning",
  skill: "learning", resource: "library", portfolio: "history" };

// Inside the room the page is framed; "Window" and the title go back.
const framed = window.top !== window;
for (const a of [$("#homeLink"), $("#back")]) a.addEventListener("click", (e) => {
  if (framed) { e.preventDefault(); window.parent.postMessage({ type: "dash:home" }, location.origin); }
});
if (!framed) $("#back").hidden = false;

let lastRoute = "";
function render() {
  if (!store.s) return;
  const [name, id] = (location.hash.slice(1) || "overview").split("/");
  const fn = ROUTES[name] || overview;
  const view = $("#view");
  const scroll = name + id === lastRoute ? view.scrollTop || document.scrollingElement.scrollTop : 0;
  const active = document.activeElement;
  const keepFocus = active && view.contains(active) && active.id ? active.id : null;
  if (name !== "canvas") closeCanvas();
  document.body.classList.toggle("canvas-open", name === "canvas");
  const page = [fn(id, name)].flat(Infinity).filter(Boolean);
  // The canvas keeps its element between redraws; putting it back in place would end a drag or drop the caret.
  if (page.length !== 1 || page[0] !== view.firstChild) view.replaceChildren(...page);
  for (const a of document.querySelectorAll("#nav a")) a.classList.toggle("active", a.dataset.route === (NAV_OF[name] || name));
  if (name + id !== lastRoute) { document.scrollingElement.scrollTop = 0; view.scrollTop = 0; }
  else { document.scrollingElement.scrollTop = scroll; }
  if (keepFocus) document.getElementById(keepFocus)?.focus();
  lastRoute = name + id;
  drawTop();
}
store.listeners.add(render);
addEventListener("hashchange", render);

// ---------- mode ----------
for (const b of document.querySelectorAll(".mode")) b.addEventListener("click", async () => {
  await act("PUT", "prefs", { mode: b.dataset.mode }, `${b.textContent} mode`);
  if (b.dataset.mode === "custom") location.hash = "#practice/settings";
});

// ---------- running session ----------
let tick = null;
function drawTop() {
  const s = store.s;
  for (const b of document.querySelectorAll(".mode")) {
    const on = b.dataset.mode === s.prefs.mode;
    b.classList.toggle("on", on); b.setAttribute("aria-checked", on);
  }
  const running = s.sessions.find((x) => x.status === "active");
  const bar = $("#sessionBar");
  bar.hidden = !running;
  clearInterval(tick);
  if (!running) return;
  const mins = () => Math.max(0, Math.round((Date.now() - new Date(running.started_at)) / 60000));
  const t = h("b", {}, fmtMin(mins()));
  bar.replaceChildren(h("span.rec", { "aria-hidden": "true" }), h("span.sb-title", {}, running.activity || "Session"), t,
    h("button.key.orange", { type: "button", onclick: () => logSession({}, running) }, "Finish"),
    h("button.link", { type: "button", title: "Discard this session", onclick: () => act("DELETE", "sessions/" + running.id, undefined, "Session discarded") }, "Discard"));
  tick = setInterval(() => { t.textContent = fmtMin(mins()); }, 30000);
}

// ---------- quick capture ----------
const cap = $("#capture"), capText = $("#captureText");
function openCapture() {
  const sel = $("#captureInterest");
  sel.replaceChildren(h("option", { value: "" }, "No interest yet"),
    ...store.s.interests.filter((i) => i.status !== "archived").map((i) => h("option", { value: i.id }, i.name)));
  cap.hidden = false; capText.focus();
}
function closeCapture() { cap.hidden = true; }
$("#captureBtn").addEventListener("click", () => (cap.hidden ? openCapture() : closeCapture()));
capText.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#captureForm").requestSubmit(); }
  if (e.key === "Escape") closeCapture();
});
$("#captureForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = capText.value.trim();
  if (!text) return;
  try {
    const idea = await api("POST", "ideas", { text });
    const iid = $("#captureInterest").value;
    if (iid) await api("PUT", `ideas/${idea.id}/links/interests`, { ids: [iid] });
    capText.value = "";
    closeCapture();
    await refresh();
    toast("Idea saved. It stays an idea until you decide otherwise.");
  } catch (x) { toast(x.message, true); }
});
export { openCapture };
document.addEventListener("explore:capture", openCapture);

$("#companionBtn").addEventListener("click", () => {
  const [name, id] = (location.hash.slice(1) || "overview").split("/");
  const ctx = { project: ["project", "project"], canvas: ["project", "project"], idea: ["idea", "idea"], pathway: ["learning", "pathway"], interest: ["general", "interest"],
    resource: ["learning", "resource"], history: ["review", null], practice: ["review", null] }[name];
  if ($("#companion").hidden) openCompanion(ctx && id ? { role: ctx[0], entity_type: ctx[1], entity_id: id } : { role: ctx ? ctx[0] : "general" });
  else closeCompanion();
});

addEventListener("keydown", (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable || document.querySelector("dialog[open]");
  if (typing) return;
  if (e.key === "n" || e.key === "N") { e.preventDefault(); openCapture(); }
  if (e.key === "Escape" && !cap.hidden) closeCapture();
  else if (e.key === "Escape" && framed && $("#companion").hidden && !document.body.classList.contains("canvas-open")) window.parent.postMessage({ type: "dash:home" }, location.origin);
});

refresh().catch((e) => {
  $("#view").replaceChildren(h("div.empty", {}, h("p", {}, "Explore's data couldn't be loaded: " + e.message),
    h("p.muted", {}, "Explore needs the dashboard server: run python3 server.py and open http://localhost:8787/explore/")));
});
