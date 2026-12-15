// The Explore companion: a side drawer that talks to the local model through /api/explore/ai/chat.
// Conversations are saved per subject (an idea, a project, a blocked task...). The model can only
// propose changes; each proposal is a card with Accept / Not now, and nothing changes until Accept.
import { h, $, api, store, by, refresh, toast, API, LABEL } from "./ui.js";

const box = () => $("#companion");
let cur = null; // { role, entity_type, entity_id, title, conversation }
let busy = false;
let modelState = { text: "Checking the model…", cls: "cmp-status" };

const ROLE_TITLE = { idea: "Developing an idea", learning: "Planning learning", project: "Project companion",
  unblock: "Getting unstuck", review: "Looking back", general: "Companion" };

const STARTERS = {
  idea: ["Expand this idea", "Which of my interests does it relate to?", "What skills would it need?", "What are some possible approaches?",
    "What materials and equipment might it need?", "Suggest a small first experiment"],
  learning: ["Plan a pathway for this with me", "What should the foundations cover, kept small?", "Suggest a first attempt", "What could I apply this to?"],
  project: ["Where did I leave off?", "Help me break this project into stages", "What's the one next step?", "Summarise this project", "Is there a simpler version of this?"],
  unblock: ["Help me work out what I'm stuck on", "What methods are there for this?", "Suggest a practice piece before the real thing", "Is there a simpler way to do this?"],
  review: ["How has the last month gone?", "Which skills have I actually been developing?", "What could I pick back up?"],
  general: ["What could I do with an hour today?", "Help me turn an interest into a first project", "Suggest an accessible book to start with Jung"],
};

/** Open the drawer on a subject. Reuses the latest conversation for the same subject and role. */
export async function openCompanion({ role = "general", entity_type = null, entity_id = null, title = "", prompt = null, fresh = false } = {}) {
  const s = store.s;
  let conv = null;
  if (!fresh) {
    if (entity_type === "blocker" && by.blockers[entity_id]?.conversation_id) conv = by.conversations[by.blockers[entity_id].conversation_id];
    conv = conv || s.conversations.find((c) => c.role === role && (c.entity_type || null) === entity_type && (c.entity_id || null) === entity_id);
  }
  cur = { role, entity_type, entity_id, title, conversation: null };
  box().hidden = false;
  document.body.classList.add("companion-open");
  draw();
  if (conv) {
    try { cur.conversation = await api("GET", "ai/conversations/" + conv.id); } catch { /* start a new one */ }
    draw();
  }
  checkModel();
  if (prompt) send(prompt);
}
export function closeCompanion() {
  box().hidden = true;
  document.body.classList.remove("companion-open");
  cur = null;
}

async function checkModel() {
  try {
    const st = await api("GET", "ai/status");
    modelState = { text: st.ok ? "Local model: " + st.model : st.problem, cls: "cmp-status " + (st.ok ? "ok" : "bad") };
  } catch { modelState = { text: "Model status unknown", cls: "cmp-status bad" }; }
  const el = $("#cmpStatus");
  if (el) { el.textContent = modelState.text; el.className = modelState.cls; }
}

function subjectLabel() {
  const { entity_type: t, entity_id: id } = cur;
  if (!t) return "All of Explore";
  const x = { idea: by.ideas, project: by.projects, interest: by.interests, pathway: by.pathways, resource: by.resources, task: by.tasks }[t]?.[id];
  if (t === "blocker") { const b = by.blockers[id]; return b ? "Task: " + (by.tasks[b.task_id]?.title || "") : ""; }
  return x ? (x.title || x.name || x.text?.slice(0, 80)) : "";
}

function draw() {
  const b = box();
  b.replaceChildren();
  if (!cur) return;
  const msgs = cur.conversation?.messages || [];
  const props = cur.conversation?.proposals || [];
  const log = h("div.cmp-log", { id: "cmpLog" });
  if (!msgs.length) {
    log.append(h("p.cmp-intro", {}, cur.role === "unblock"
      ? "Let's work through it one step at a time: what you're trying to do, what exactly is unclear, what you already know, then a small practice piece before going back to the real task."
      : "Ask anything about this, or start with one of these. Suggestions come as cards you can accept or ignore; nothing changes on its own."));
  }
  for (const m of msgs) {
    const el = h("div.msg." + m.role, {}, h("div.msg-text", {}, m.content));
    if (m.role === "assistant" && m.content && cur.entity_type && cur.entity_type !== "blocker") {
      el.append(h("button.link.small", { type: "button", onclick: () => saveNote(m.content) }, "Save to notes"));
    }
    log.append(el);
    for (const p of props.filter((p) => p.message_id === m.id)) log.append(proposalCard(p));
  }
  for (const p of props.filter((p) => !p.message_id)) log.append(proposalCard(p));
  const ta = h("textarea", { id: "cmpInput", rows: 2, placeholder: cur.role === "unblock" ? "What are you trying to do, and where does it stop making sense?" : "Ask or describe…" });
  ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(ta.value); } });
  b.append(
    h("div.cmp-head", {},
      h("div", {}, h("p.cmp-role", {}, ROLE_TITLE[cur.role] || "Companion"), h("p.cmp-subject", {}, subjectLabel())),
      h("button.icon", { type: "button", title: "New conversation", onclick: () => openCompanion({ ...cur, fresh: true, prompt: null }) }, "New"),
      h("button.icon", { type: "button", title: "Close (Esc)", "aria-label": "Close", onclick: closeCompanion }, "×")),
    h("p", { id: "cmpStatus", class: modelState.cls }, modelState.text),
    log,
    h("div.cmp-starters", {}, (STARTERS[cur.role] || []).map((t) => h("button.chip.btn", { type: "button", onclick: () => send(t) }, t))),
    h("form.cmp-form", { onsubmit: (e) => { e.preventDefault(); send(ta.value); } }, ta,
      h("button.key.dark", { type: "submit", disabled: busy }, busy ? "…" : "Send")),
    h("p.cmp-foot", {}, "Runs on this Mac. Explanations are the model's own words, not the original sources."));
  log.scrollTop = log.scrollHeight;
}

function proposalCard(p) {
  const el = h("div.proposal." + p.status, {},
    h("p.p-kind", {}, "Suggestion"),
    h("p.p-summary", {}, p.summary),
    details(p));
  if (p.status === "pending") {
    el.append(h("div.actions", {},
      h("button.key.orange", { type: "button", onclick: () => decide(p, true) }, "Accept"),
      h("button.key", { type: "button", onclick: () => decide(p, false) }, "Not now")));
  } else el.append(h("p.p-state", {}, p.status === "accepted" ? "Accepted" : "Set aside"));
  return el;
}

function details(p) {
  const x = p.payload || {};
  const lines = [];
  if (x.body) lines.push(h("p", {}, x.body));
  if (x.description) lines.push(h("p", {}, x.description));
  if (x.text) lines.push(h("p", {}, x.text));
  if (x.missing) lines.push(h("p", {}, h("b", {}, "Unsure about: "), x.missing));
  if (x.known) lines.push(h("p", {}, h("b", {}, "Already know: "), x.known));
  if (x.approach) lines.push(h("p", {}, h("b", {}, "Approach: "), x.approach));
  if (x.add_materials) lines.push(h("p", {}, h("b", {}, "Add to materials: "), x.add_materials));
  if (x.materials) lines.push(h("p", {}, h("b", {}, "Materials: "), x.materials));
  if (Array.isArray(x.tasks) && !Array.isArray(x.stages)) {
    lines.push(h("ul", {}, x.tasks.filter((t) => t && t.title).map((t) => h("li", {}, t.title + (t.estimate_min ? ` · ${t.estimate_min} min` : "")))));
  }
  if (Array.isArray(x.stages)) {
    lines.push(h("ol.p-stages", {}, x.stages.map((s) => h("li", {}, h("b", {}, s.title || ""), s.kind ? ` (${LABEL.stage[s.kind] || s.kind})` : "",
      (s.tasks || s.items || []).length ? h("ul", {}, (s.tasks || s.items).map((t) => h("li", {}, t.title + (t.estimate_min ? ` · ${t.estimate_min} min` : "")))) : null))));
  }
  return lines.length ? h("details.p-details", { open: lines.length && p.status === "pending" && !Array.isArray(x.stages) }, h("summary", {}, "Details"), lines) : null;
}

async function decide(p, accept) {
  try {
    await api("POST", `ai/proposals/${p.id}/${accept ? "accept" : "reject"}`, {});
    p.status = accept ? "accepted" : "rejected";
    await refresh();
    if (cur?.conversation?.id) {
      cur.conversation = await api("GET", "ai/conversations/" + cur.conversation.id);
      Object.assign(cur, { role: cur.conversation.role, entity_type: cur.conversation.entity_type || null, entity_id: cur.conversation.entity_id || null });
    }
    draw();
    if (accept) toast("Done");
  } catch (e) { toast(e.message, true); }
}

async function saveNote(text) {
  try {
    await api("POST", "notes", { entity_type: cur.entity_type, entity_id: cur.entity_id, kind: "ai", body: text });
    await refresh();
    toast("Saved as an assistant note");
  } catch (e) { toast(e.message, true); }
}

async function send(text) {
  text = (text || "").trim();
  if (!text || busy || !cur) return;
  busy = true;
  const c = cur;
  c.conversation = c.conversation || { messages: [], proposals: [] };
  c.conversation.messages.push({ id: "u" + Date.now(), role: "user", content: text });
  const pending = { id: "a" + Date.now(), role: "assistant", content: "" };
  c.conversation.messages.push(pending);
  draw();
  const textEl = () => $("#cmpLog")?.lastElementChild?.querySelector(".msg-text");
  textEl() && (textEl().textContent = "Thinking…");
  try {
    const r = await fetch(API + "ai/chat", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ conversation_id: c.conversation.id, role: c.role, entity_type: c.entity_type, entity_id: c.entity_id, title: subjectLabel(), message: text }) });
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = "", final = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.type === "delta") { pending.content += ev.text; if (cur === c && textEl()) textEl().textContent = pending.content; }
        else if (ev.type === "reset") { pending.content = ""; if (cur === c && textEl()) textEl().textContent = "Thinking it through to make the change…"; }
        else if (ev.type === "status") { if (cur === c && textEl() && !pending.content) textEl().textContent = ev.text; }
        else if (ev.type === "error") throw new Error(ev.error);
        else if (ev.type === "done") final = ev;
      }
    }
    if (final) {
      c.conversation = await api("GET", "ai/conversations/" + final.conversation_id);
      await refresh();
    }
  } catch (e) {
    checkModel();
    pending.content = "";
    c.conversation.messages = c.conversation.messages.filter((m) => m !== pending);
    c.conversation.messages.push({ id: "e" + Date.now(), role: "assistant", content: "The companion isn't available: " + e.message + " Everything else in Explore still works." });
  } finally {
    busy = false;
    if (cur === c) { draw(); $("#cmpInput")?.focus(); }
  }
}

addEventListener("keydown", (e) => { if (e.key === "Escape" && cur && !document.querySelector("dialog[open]")) closeCompanion(); });
