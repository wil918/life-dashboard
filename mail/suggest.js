// Suggested tasks: dates found in your emails (mail/suggest.py), waiting for Add or ×.
// Usage: <link rel="stylesheet" href="/mail/mail.css"><script src="/mail/suggest.js"></script>
//        MailSuggest.mount(el, { onOpen, onChange, showEmpty, limit });
// onOpen(item) gets the shape MailReader.open takes; onChange runs after the task list changed.
// Without showEmpty the element stays empty when there is nothing to suggest.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function day(d) {
    const dt = new Date(d + "T12:00:00"), today = new Date();
    today.setHours(12, 0, 0, 0);
    const diff = Math.round((dt - today) / 864e5);
    return diff === 0 ? "Today" : diff === 1 ? "Tomorrow"
      : dt.toLocaleDateString(undefined, diff < 7 ? { weekday: "short", day: "numeric" } : { day: "numeric", month: "short" });
  }

  async function post(action, body) {
    const r = await fetch("/api/mail/suggestions/" + action, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || "Error " + r.status);
    return out;
  }

  function mount(el, opts = {}) {
    el.classList.add("mail-suggest");
    let items = [], cats = [], waiting = 0, loaded = false;
    let editing = null;       // id being edited
    let done = null;          // { id, text }: the last thing decided, with its Undo
    let problem = "", busy = false, doneTimer;

    const row = (it) => it.id === editing ? editRow(it)
      : `<li data-id="${esc(it.id)}"><span class="md-lead">${esc(day(it.date))}${it.time ? " " + esc(it.time) : ""}</span>` +
        `<button type="button" class="ms-open" data-act="open" title="Open the email from ${esc(it.from)}: ${esc(it.subject)}">` +
        `<span>${esc(it.title)}</span><small>${it.check_date ? '<b>Check the date</b> · ' : ""}${esc(it.from || it.from_addr)}</small></button>` +
        `<span class="ms-acts"><button type="button" data-act="add" class="ms-add">Add</button>` +
        `<button type="button" data-act="edit" class="ms-quiet">Edit</button>` +
        `<button type="button" data-act="dismiss" class="md-x" title="Dismiss" aria-label="Dismiss ${esc(it.title)}">×</button></span></li>`;

    function editRow(it) {
      const names = [...new Set([...cats, it.category].filter(Boolean))];
      return `<li data-id="${esc(it.id)}" class="ms-editing"><form class="ms-form">` +
        `<input name="title" value="${esc(it.title)}" aria-label="Task" required maxlength="200">` +
        `<input name="date" type="date" value="${esc(it.date)}" aria-label="Due" required>` +
        `<select name="category" aria-label="Category">${names.map((n) => `<option ${n === it.category ? "selected" : ""}>${esc(n)}</option>`).join("")}</select>` +
        `<button class="ms-add">Add</button><button type="button" data-act="cancel" class="ms-quiet">Cancel</button></form></li>`;
    }

    function draw() {
      const nothing = !items.length && !done && !problem;
      if (nothing && !(opts.showEmpty && loaded)) { el.innerHTML = ""; return; }
      const shown = items.slice(0, opts.limit || items.length);
      const status = waiting ? `${waiting} email${waiting > 1 ? "s" : ""} still to read` : "";
      el.innerHTML = `<div class="md-section"><h3>Suggested tasks</h3>` +
        (items.length ? `<ul class="md-list ms-list">${shown.map(row).join("")}</ul>` + (items.length > shown.length ? `<p class="md-counts">${items.length - shown.length} more on the Mail page</p>` : "") : nothing ? `<p class="md-empty">No dates in your emails need a task.</p>` : "") +
        (done ? `<p class="ms-done" role="status">${esc(done.text)} <button type="button" data-act="undo" class="ms-quiet">Undo</button></p>` : "") +
        (problem ? `<p class="md-problem" role="alert">${esc(problem)}</p>` : "") +
        (opts.showEmpty && status ? `<p class="md-counts">${esc(status)}</p>` : "") + `</div>`;
    }

    async function refresh() {
      if (editing || busy) return;           // don't pull the form out from under the person
      try {
        const r = await fetch("/api/mail/suggestions", { cache: "no-store" });
        if (!r.ok) throw new Error(r.status);
        const d = await r.json();
        if (editing || busy) return;
        items = d.suggestions; waiting = d.waiting; loaded = true;
      } catch (e) { items = []; }
      draw();
    }

    async function run(action, body, text) {
      if (busy) return;
      busy = true; problem = "";
      try {
        const out = await post(action, body);
        clearTimeout(doneTimer);
        done = text ? { id: body.id, text: text(out) } : null;
        if (done) doneTimer = setTimeout(() => { done = null; if (!editing) draw(); }, 10000);
        editing = null;
        items = items.filter((i) => i.id !== body.id);
        if (action !== "dismiss") {
          opts.onChange?.();
          try { window.top.dispatchEvent(new CustomEvent("dash:tasks")); } catch (e) { /* not framed by the homepage */ }
        }
      } catch (e) { problem = e.message; }
      busy = false;
      if (problem) draw(); else await refresh();
    }

    const added = (out) => `Added “${out.title}” to your tasks.`;
    el.addEventListener("click", async (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      const id = e.target.closest("[data-id]")?.dataset.id;
      const it = items.find((i) => i.id === id);
      if (act === "open") opts.onOpen?.(it);
      if (act === "add") run("accept", { id }, added);
      if (act === "dismiss") run("dismiss", { id }, () => `Dismissed “${it.title}”.`);
      if (act === "undo") run("undo", { id: done.id });
      if (act === "cancel") { editing = null; problem = ""; refresh(); }
      if (act === "edit") {
        try { cats = (await (await fetch("/api/fashion/categories")).json()).map((c) => c.name); } catch (err) { cats = []; }
        editing = id; draw();
        el.querySelector(".ms-form input")?.focus({ preventScroll: true });
      }
    });
    el.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target));
      Object.assign(items.find((i) => i.id === editing), v);   // keep the edits if adding fails
      run("accept", { id: editing, ...v }, added);
    });
    el.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && editing) { e.stopPropagation(); editing = null; refresh(); }
    });

    refresh();
    const timer = setInterval(refresh, 60000);
    return { refresh, stop: () => clearInterval(timer) };
  }

  window.MailSuggest = { mount };
})();
