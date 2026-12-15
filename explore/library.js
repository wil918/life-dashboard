// Knowledge library: books, articles, videos, tutorials, references, with reading notes and saved passages.
import { h, store, by, act, api, refresh, linked, notesOf, LABEL, opts, ago, fmtDate, section, empty, chips,
  inlineText, select, formDialog, confirmDialog } from "./ui.js";
import { newResource, startActivity, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { linkPicker, notesBlock, tagEditor } from "./interests.js";

const rerender = () => { for (const f of store.listeners) f(); };
let f = { kind: "", status: "active", interest: "", q: "" };

export function libraryPage() {
  const s = store.s;
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = s.resources.filter((r) => !r.parent_id || f.kind === "chapter")
    .filter((r) => (f.status === "active" ? r.status !== "archived" : !f.status || r.status === f.status))
    .filter((r) => !f.kind || r.kind === f.kind)
    .filter((r) => !f.interest || linked("resource_interests", r.id).includes(f.interest))
    .filter((r) => words.every((w) => [r.title, r.author, r.subject, r.description, r.notes].join(" ").toLowerCase().includes(w)));
  const reading = s.resources.filter((r) => r.reading_status === "reading");
  const q = h("input", { type: "search", id: "libSearch", placeholder: "Search title, author, notes", value: f.q });
  q.addEventListener("input", () => { f.q = q.value; rerender(); });
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, "Explore"), h("h1", {}, "Library")),
      h("div.actions", {},
        h("button.key", { type: "button", onclick: () => openCompanion({ role: "learning", prompt: "I'd like to read more widely (fiction, psychology, philosophy) and get into Jung without starting on the densest texts. What could I start with?" }) }, "Ask for reading suggestions"),
        h("button.key.dark", { type: "button", onclick: () => newResource() }, "Add"))),
    reading.length ? section(h("h2", {}, "Reading now"), h("div.cards", {}, reading.map((r) => h("div.card.book", {},
      h("p.eyebrow", {}, r.author || LABEL.resource[r.kind]), h("h3", {}, link("resource", r)),
      h("p.small", {}, r.current_position ? "At: " + r.current_position : "No position saved"),
      h("div.actions", {}, h("button.key", { type: "button", onclick: () => startActivity({ title: "Read " + r.title, minutes: 20, ref: { resource_id: r.id } }) }, "Read now")))))) : null,
    h("div.filters", {}, q,
      select({ "": "All types", ...LABEL.resource }, f.kind, (v) => { f.kind = v; rerender(); }),
      select({ active: "Not archived", "": "Any status", ...LABEL.rstatus }, f.status, (v) => { f.status = v; rerender(); }),
      select({ "": "All interests", ...Object.fromEntries(s.interests.map((i) => [i.id, i.name])) }, f.interest, (v) => { f.interest = v; rerender(); })),
    list.length ? h("ul.lib", {}, list.map((r) => h("li", {}, h("a.lib-row", { href: "#resource/" + r.id },
      h("span.lib-kind", {}, LABEL.resource[r.kind]),
      h("span.lib-title", {}, r.title, r.author ? h("span.muted", {}, " — " + r.author) : null),
      h("span.lib-meta", {}, r.reading_status ? LABEL.reading[r.reading_status] : LABEL.rstatus[r.status], " · ", linked("resource_interests", r.id).map((i) => by.interests[i]?.name).filter(Boolean).join(", "))))))
      : empty(s.resources.length ? "Nothing matches." : "The library is empty. Save books, articles, videos, tutorials, material references and your own research here."),
  ];
}

export function resourcePage(id) {
  const r = by.resources[id];
  if (!r) return empty("That resource doesn't exist any more.", h("a.key", { href: "#library" }, "Library"));
  const s = store.s;
  const put = (k) => (v) => act("PUT", "resources/" + id, { [k]: v });
  const isBook = r.kind === "book" || r.kind === "chapter";
  const chapters = s.resources.filter((x) => x.parent_id === id);
  const parent = r.parent_id && by.resources[r.parent_id];
  const L = (table, side = 0) => linked(table, id, side);
  const passages = notesOf("resource", id, "passage").slice().reverse();
  const pass = h("textarea", { rows: 3, placeholder: "A passage, quoted exactly" });
  const loc = h("input", { placeholder: "Page / chapter / timestamp" });
  return [
    h("header.page-head", {}, h("div", {}, h("p.eyebrow", {}, h("a", { href: "#library" }, "Library"), " / ", LABEL.resource[r.kind], parent ? [" in ", link("resource", parent)] : null),
      h("h1", {}, inlineText(r.title, put("title"), { cls: "h1-input" })),
      h("div.row", {}, select(LABEL.resource, r.kind, put("kind")), select(LABEL.rstatus, r.status, put("status")),
        isBook ? select({ "": "Reading status", ...LABEL.reading }, r.reading_status || "", (v) => put("reading_status")(v || null)) : null,
        tagEditor("resource", "resources", id))),
      h("div.actions", {},
        r.url ? h("a.key", { href: r.url, target: "_blank", rel: "noopener" }, "Open") : null,
        h("button.key.dark", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "resource", entity_id: id }) }, isBook ? "Discuss with the companion" : "Companion"),
        h("button.key", { type: "button", title: "Delete from the library", onclick: () => deleteResource(r) }, "Delete"))),
    h("div.two-col", {},
      h("div", {},
        h("div.meta-grid", {},
          h("label.field", {}, h("span.lbl", {}, "Author / maker"), inlineText(r.author, put("author"))),
          h("label.field", {}, h("span.lbl", {}, isBook ? "Genre or subject" : "Subject"), inlineText(r.subject, put("subject"))),
          h("label.field", {}, h("span.lbl", {}, "Link or file"), inlineText(r.url, put("url"), { placeholder: "https://… or a file path" })),
          isBook ? h("label.field", {}, h("span.lbl", {}, "Where you are"), inlineText(r.current_position, put("current_position"), { placeholder: "e.g. p. 112, chapter 4" })) : null),
        section(h("h2", {}, "Description"), inlineText(r.description, put("description"), { multiline: true })),
        isBook ? section(h("h2", {}, "Saved passages"),
          h("div.note-add.passage-add", {}, pass, loc, h("button.key", { type: "button", onclick: () => pass.value.trim() && act("POST", "notes", { entity_type: "resource", entity_id: id, kind: "passage", body: pass.value.trim(), location: loc.value.trim() }, "Passage saved") }, "Save")),
          passages.length ? h("ul.passages", {}, passages.map((n) => h("li", {}, h("blockquote", {}, n.body), h("p.small.muted", {}, n.location || "", n.location ? " · " : "", fmtDate(n.created_at), " ",
            h("button.link.small", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "resource", entity_id: id, prompt: `Help me understand this passage${n.location ? " (" + n.location + ")" : ""}: "${n.body}"` }) }, "Explain"),
            h("button.link.small", { type: "button", onclick: async () => { if (await confirmDialog("Delete this passage?", "Delete")) act("DELETE", "notes/" + n.id); } }, "Delete"))))) : null) : null,
        notesBlock("resource", id, { title: isBook ? "Reading notes and reflections" : "Notes" }),
        isBook && r.kind === "book" ? section([h("h2", {}, "Chapters"), h("button.link", { type: "button", onclick: () => addChapter(r) }, "Add chapter")],
          chapters.length ? h("ul.plain", {}, chapters.map((c) => h("li", {}, link("resource", c), c.reading_status ? h("span.muted", {}, " · " + LABEL.reading[c.reading_status]) : null))) : h("p.muted", {}, "Record chapters to keep notes per chapter.")) : null),
      h("aside", {},
        linksBox("Interests", "interests", L("resource_interests"), s.interests.filter((x) => x.status !== "archived"), id),
        linksBox("Skills", "skills", L("resource_skills"), s.skills, id),
        linksBox("Projects", "projects", L("resource_projects"), s.projects, id),
        linksBox("Ideas", "ideas", L("resource_ideas"), s.ideas, id),
        s.notes.some((n) => n.entity_type === "resource" && n.entity_id === id && n.kind === "ai") ? h("p.small.muted", {}, "Notes marked “Companion” are the model's explanations, kept apart from the source and your own notes.") : null,
        h("p", {}, h("button.link.small", { type: "button", onclick: () => act("DELETE", "resources/" + id, undefined, "Archived") }, "Archive")))),
  ];
}

async function deleteResource(r) {
  const chapters = store.s.resources.filter((c) => c.parent_id === r.id).length;
  const what = `Delete “${r.title}”${chapters ? ` and its ${chapters} chapter${chapters === 1 ? "" : "s"}` : ""} and its notes from the library? This can't be undone. (Archive hides it and keeps everything.)`;
  if (await confirmDialog(what, "Delete")) {
    await act("DELETE", `resources/${r.id}/forever`, undefined, "Deleted");
    location.hash = "#library";
  }
}

function linksBox(title, other, ids, all, id) {
  const type = { interests: "interest", skills: "skill", projects: "project", ideas: "idea" }[other];
  return section([h("h2", {}, title), h("button.link", { type: "button", onclick: () => linkPicker(title, all, ids, (x) => act("PUT", `resources/${id}/links/${other}`, { ids: x })) }, "Edit")],
    ids.length ? h("ul.plain", {}, ids.map((x) => { const r = by[other][x]; return r ? h("li", {}, link(type, r, r.name || r.title || r.text?.slice(0, 60))) : null; })) : h("p.muted", {}, "None."));
}

function addChapter(book) {
  formDialog({
    title: "Add a chapter",
    fields: [{ name: "title", label: "Chapter", required: true }, { name: "reading_status", label: "Reading status", type: "select", blank: "—", options: opts(LABEL.reading) }],
    save: "Add",
    onSave: async (v) => { await act("POST", "resources", { title: v.title, kind: "chapter", parent_id: book.id, author: book.author, reading_status: v.reading_status || null }); },
  });
}
