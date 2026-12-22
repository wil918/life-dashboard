// Knowledge library: books, articles, videos, tutorials, references, with reading notes and saved passages.
import { h, store, by, act, linked, notesOf, LABEL, opts, fmtDate, section, empty, bar, titleInput, pageHead, cols,
  inlineText, submit, select, formDialog, confirmDialog } from "./ui.js";
import { newResource, startActivity, link } from "./actions.js";
import { openCompanion } from "./companion.js";
import { linkPicker, linkList, linkedBlock, notesBlock, tagEditor } from "./interests.js";

const rerender = () => { for (const f of store.listeners) f(); };
let f = { kind: "", status: "active", interest: "", q: "" };
const read = (r, cls = "act") => h("button." + cls, { type: "button", onclick: () => startActivity({ title: "Read " + r.title, minutes: 20, ref: { resource_id: r.id } }) }, "Read now");

export function libraryPage() {
  const s = store.s;
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = s.resources.filter((r) => !r.parent_id || f.kind === "chapter")
    .filter((r) => (f.status === "active" ? r.status !== "archived" : !f.status || r.status === f.status))
    .filter((r) => !f.kind || r.kind === f.kind)
    .filter((r) => !f.interest || linked("resource_interests", r.id).includes(f.interest))
    .filter((r) => words.every((w) => [r.title, r.author, r.subject, r.description, r.notes].join(" ").toLowerCase().includes(w)));
  const kinds = [...new Set(s.resources.filter((r) => !r.parent_id).map((r) => r.kind))];
  if (s.resources.some((r) => r.parent_id)) kinds.push("chapter");
  const q = h("input", { type: "search", id: "libSearch", placeholder: "Search", "aria-label": "Search title, author and notes", value: f.q });
  q.addEventListener("input", () => { f.q = q.value; rerender(); });
  return [
    pageHead("Library", h("button.key", { type: "button", onclick: () => newResource() }, "Add to the library"),
      h("button.key", { type: "button", onclick: () => openCompanion({ role: "learning", prompt: "I'd like to read more widely (fiction, psychology, philosophy) and get into Jung without starting on the densest texts. What could I start with?" }) }, "Ask for reading suggestions")),
    s.resources.length ? h("div.filters", {}, q,
      kinds.length > 1 ? ["", ...new Set(kinds)].map((k) => h("button.t", { type: "button", "aria-pressed": String(f.kind === k), onclick: () => { f.kind = k; rerender(); } }, k ? LABEL.resource[k] : "All")) : null,
      select({ active: "Not archived", "": "Any status", ...LABEL.rstatus }, f.status, (v) => { f.status = v; rerender(); }),
      select({ "": "All interests", ...Object.fromEntries(s.interests.map((i) => [i.id, i.name])) }, f.interest, (v) => { f.interest = v; rerender(); })) : null,
    list.length ? [cols("Title", "Type", "About", "For"), list.map((r) => h("div.r4", {},
      h("div", {}, h("p", {}, link("resource", r)), r.author && r.author !== r.title ? h("p.soft", {}, r.author) : null), h("span.soft", {}, LABEL.resource[r.kind]),
      h("div", {}, r.description ? h("p", {}, r.description) : null,
        r.reading_status ? h("p.soft", {}, LABEL.reading[r.reading_status], r.current_position ? ", at " + r.current_position : "", r.reading_status === "reading" ? [" ", read(r)] : null) : null,
        r.url ? h("p", {}, h("a.act", { href: r.url, target: "_blank", rel: "noopener" }, "Open")) : null),
      h("div", {}, linkList("project", linked("resource_projects", r.id), by.projects), h("p.soft", {}, linked("resource_interests", r.id).map((i) => by.interests[i]?.name).filter(Boolean).join(", ")))))]
      : empty(s.resources.length ? "Nothing matches." : "Books, articles, videos and references you save turn up here."),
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
  const pass = h("textarea", { id: "newPassage", rows: 3, placeholder: "A passage, quoted exactly" });
  const loc = h("input", { placeholder: "Page, chapter or time", "aria-label": "Where it is" });
  const line = (label, k, opts) => section(h("h2", {}, label), inlineText(r[k], put(k), opts));
  return [
    bar("#library", "Back to the library", titleInput(r.title, put("title")),
      h("div.next", {}, r.url ? h("a.act", { href: r.url, target: "_blank", rel: "noopener" }, "Open") : null, r.reading_status === "reading" ? read(r) : null)),
    h("div.split", {},
      h("div", {},
        parent ? section(h("h2", {}, "Chapter of"), h("p", {}, link("resource", parent))) : null,
        line("Description", "description", { multiline: true, placeholder: "What it is" }),
        isBook ? line("Where you are", "current_position", { placeholder: "e.g. p. 112, chapter 4" }) : null,
        isBook ? section(h("h2", {}, "Saved passages"), pass, h("div.row-line", {}, loc,
          h("button.key", { type: "button", onclick: () => submit(pass, (body) => act("POST", "notes", { entity_type: "resource", entity_id: id, kind: "passage", body, location: loc.value.trim() })) }, "Save passage")),
          passages.map((n) => h("div.note", {}, h("p.note-body", {}, "“" + n.body + "”"), h("p.soft", {}, [n.location, fmtDate(n.created_at)].filter(Boolean).join(", "), " ",
            h("button.tool", { type: "button", onclick: () => openCompanion({ role: "learning", entity_type: "resource", entity_id: id, prompt: `Help me understand this passage${n.location ? " (" + n.location + ")" : ""}: "${n.body}"` }) }, "Explain"), " ",
            h("button.tool", { type: "button", onclick: async () => { if (await confirmDialog("Delete this passage?", "Delete")) act("DELETE", "notes/" + n.id); } }, "Delete"))))) : null,
        r.kind === "book" ? section([h("h2", {}, "Chapters"), h("button.act", { type: "button", onclick: () => addChapter(r) }, "Add chapter")],
          chapters.map((c) => h("p.pair", {}, link("resource", c), h("span.soft", {}, LABEL.reading[c.reading_status])))) : null,
        notesBlock("resource", id)),
      h("div", {},
        section(h("h2", {}, "Type"), select(LABEL.resource, r.kind, put("kind"))),
        section(h("h2", {}, "Status"), select(LABEL.rstatus, r.status, put("status"))),
        isBook ? section(h("h2", {}, "Reading"), select({ "": "Not set", ...LABEL.reading }, r.reading_status || "", (v) => put("reading_status")(v || null))) : null,
        line("By", "author", { placeholder: "Author or maker" }),
        line(isBook ? "Genre or subject" : "Subject", "subject", { placeholder: "Not set" }),
        line("Link or file", "url", { placeholder: "https://… or a file path" }),
        linksBox("Interests", "interests", L("resource_interests"), s.interests.filter((x) => x.status !== "archived"), id),
        linksBox("Skills", "skills", L("resource_skills"), s.skills, id),
        linksBox("Projects", "projects", L("resource_projects"), s.projects, id),
        linksBox("Ideas", "ideas", L("resource_ideas"), s.ideas, id),
        section(h("h2", {}, "Tags"), tagEditor("resource", "resources", id)),
        h("button.key", { type: "button", onclick: () => deleteResource(r) }, "Delete from the library"))),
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
  return linkedBlock(title, linkList(type, ids, by[other]), () => linkPicker(title, all, ids, (x) => act("PUT", `resources/${id}/links/${other}`, { ids: x })));
}

function addChapter(book) {
  formDialog({
    title: "Add a chapter",
    fields: [{ name: "title", label: "Chapter", required: true }, { name: "reading_status", label: "Reading status", type: "select", blank: "None", options: opts(LABEL.reading) }],
    save: "Add",
    onSave: async (v) => { await act("POST", "resources", { title: v.title, kind: "chapter", parent_id: book.id, author: book.author, reading_status: v.reading_status || null }); },
  });
}
