// Vision page: today's goals written out, the distilled life, the reel's chapters and
// media, and the goals list. Data: /api/vision/* (vision/visionsvc.py).
(function () {
  const API = "/api/vision/";
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null && k !== false)); return n; };
  const view = $("#view");
  let S = null, tab = "today";

  async function api(path, body) {
    const opts = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
    let res;
    try { res = await fetch(API + path, opts); } catch { throw new Error("Start server.py to use Vision"); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || (res.status === 404 ? "The dashboard server needs a restart to pick up Vision." : `Server error (${res.status})`));
    return data;
  }
  function flash(el, text, cls = "saved") { el.className = cls; el.textContent = text; setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 2500); }

  // ---------- today ----------
  function todayView() {
    const area = h("textarea", { className: "write", value: S.entry || "", placeholder: "Write your goals as if they are already true.\nI train every morning.\nI write every day.\n…" });
    area.setAttribute("aria-label", "Today's goals");
    const msg = h("span");
    const save = h("button", { type: "button", className: "key dark", textContent: "Save today" });
    save.addEventListener("click", async () => {
      save.disabled = true;
      try { S = await api("entry", { text: area.value }); flash(msg, "Written"); $(".streak b").textContent = S.streak; drawDays(); }
      catch (e) { flash(msg, e.message, "err"); }
      save.disabled = false;
    });
    area.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save.click(); });
    const days = h("div", { className: "days", title: "The last 28 days" });
    function drawDays() {
      const done = new Set((S.recent || []).map((r) => r.date));
      days.replaceChildren();
      const t = new Date(S.today + "T12:00:00");
      for (let i = 27; i >= 0; i--) {
        const d = new Date(t); d.setDate(t.getDate() - i);
        const key = d.toISOString().slice(0, 10);
        days.append(h("i", { className: (done.has(key) ? "on" : "") + (i === 0 ? " today" : ""), title: key }));
      }
    }
    drawDays();
    const past = (S.recent || []).filter((r) => r.date !== S.today);
    return h("div", { className: "grid2" },
      h("section", { className: "card" }, h("h2", { textContent: "Who I am" }), h("ol", { className: "goal-list" }, ...S.goals.map((g) => h("li", { textContent: g })))),
      h("section", { className: "card" },
        h("h2", { textContent: "Write them out, every day, as if they're already true" }), area,
        h("div", { className: "row", style: "margin-top:12px" }, save, msg, h("span", { className: "streak" }, h("b", { textContent: S.streak }), " days in a row")),
        days,
        past.length ? h("div", { className: "past" }, ...past.slice(0, 7).map((r) => h("details", {}, h("summary", { textContent: new Date(r.date + "T12:00:00").toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) }), h("pre", { textContent: r.text })))) : null));
  }

  // ---------- the life ----------
  function lifeView() {
    const wrap = h("section");
    const draw = (editing) => {
      wrap.replaceChildren(h("h2", { textContent: "One life, distilled" }));
      if (!editing) {
        const edit = h("button", { type: "button", className: "link", textContent: "Edit" });
        edit.addEventListener("click", () => draw(true));
        wrap.append(h("p", { className: "statement", textContent: S.statement }), h("p", { className: "note" }, edit));
        return;
      }
      const area = h("textarea", { className: "statement-edit", value: S.statement });
      const msg = h("span");
      const save = h("button", { type: "button", className: "key dark", textContent: "Save" });
      save.addEventListener("click", async () => { try { S = await api("content", { statement: area.value }); draw(false); } catch (e) { flash(msg, e.message, "err"); } });
      const cancel = h("button", { type: "button", className: "key", textContent: "Cancel" });
      cancel.addEventListener("click", () => draw(false));
      wrap.append(area, h("div", { className: "row", style: "margin-top:10px" }, save, cancel, msg));
    };
    draw(false);
    return wrap;
  }

  // ---------- reel ----------
  const slug = (s) => (s || "chapter").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "chapter";
  async function saveChapters(chapters) { S = await api("content", { chapters }); }

  function upload(chapterId, files, status) {
    const list = [...files];
    let chain = Promise.resolve();
    list.forEach((f, i) => {
      chain = chain.then(async () => {
        status.textContent = `Adding ${i + 1} of ${list.length}…`;
        const res = await fetch(`${API}media?chapter=${encodeURIComponent(chapterId)}&name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${f.name}: ${data.error || res.status}`);
        S = data;
      });
    });
    chain.then(() => { status.textContent = ""; render(); }).catch((e) => { status.className = "err"; status.textContent = e.message; render(); });
  }

  function chapterCard(c, i, all) {
    const media = S.media?.[c.id] || [];
    const time = h("input", { className: "time", value: c.time || "", placeholder: "06:10", ariaLabel: "Time" });
    const title = h("input", { className: "title", value: c.title || "", placeholder: "Title", ariaLabel: "Title" });
    const tint = h("input", { type: "color", value: c.tint || "#202020", title: "Colour when there's no picture" });
    const lines = h("textarea", { value: (c.lines || []).join("\n"), ariaLabel: "Lines, one per line" });
    const msg = h("span");
    const commit = async () => {
      const next = S.chapters.map((x) => ({ ...x }));
      const at = next.findIndex((x) => x.id === c.id);
      if (at < 0) return;
      next[at] = { ...next[at], time: time.value, title: title.value, tint: tint.value, lines: lines.value.split("\n").map((l) => l.trim()).filter(Boolean) };
      try { await saveChapters(next); flash(msg, "Saved"); } catch (e) { flash(msg, e.message, "err"); }
    };
    for (const el of [time, title, tint, lines]) el.addEventListener("change", commit);
    const move = (d) => async () => {
      const next = all.slice(); const j = i + d;
      if (j < 0 || j >= next.length) return;
      [next[i], next[j]] = [next[j], next[i]];
      try { await saveChapters(next); render(); } catch (e) { flash(msg, e.message, "err"); }
    };
    const up = h("button", { type: "button", className: "link", textContent: "↑", title: "Earlier" }); up.addEventListener("click", move(-1));
    const down = h("button", { type: "button", className: "link", textContent: "↓", title: "Later" }); down.addEventListener("click", move(1));
    const del = h("button", { type: "button", className: "link", textContent: "Remove" });
    del.addEventListener("click", async () => {
      if (!confirm(`Remove “${c.title || "this chapter"}” from the reel? Its pictures stay in vision/media/${c.id}.`)) return;
      try { await saveChapters(all.filter((_, k) => k !== i)); render(); } catch (e) { flash(msg, e.message, "err"); }
    });

    const status = h("span", { className: "uploading" });
    const file = h("input", { type: "file", multiple: true, accept: "image/*,video/mp4,video/quicktime,video/webm", hidden: true });
    file.addEventListener("change", () => upload(c.id, file.files, status));
    const drop = h("div", { className: "drop", tabIndex: 0, role: "button", innerHTML: "Add photos<br>or clips" });
    drop.addEventListener("click", () => file.click());
    drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); file.click(); } });
    drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); upload(c.id, e.dataTransfer.files, status); });
    const thumbs = h("div", { className: "thumbs" }, ...media.map((m) => {
      const x = h("button", { type: "button", title: "Remove", textContent: "×" });
      x.addEventListener("click", async () => { try { S = await api("media/delete", { chapter: c.id, name: m.name }); render(); } catch (e) { flash(msg, e.message, "err"); } });
      const el = m.kind === "video" ? h("video", { src: m.url + "#t=1", muted: true, preload: "metadata" }) : h("img", { src: m.url, alt: m.name, loading: "lazy" });
      return h("div", { className: "thumb", title: m.name }, el, m.kind === "video" ? h("span", { className: "kind", textContent: "clip" }) : null, x);
    }), drop, file);
    const shots = (c.shots || []).length ? h("p", { className: "shots" }, "Look for: ", ...c.shots.flatMap((s, k) => [k ? " · " : "", h("a", { href: `https://www.pexels.com/search/videos/${encodeURIComponent(s)}/`, target: "_blank", rel: "noopener", textContent: s })])) : null;

    return h("article", { className: "chapter" },
      h("div", { className: "tint", style: `background:${c.tint || "#202020"}` }),
      h("div", { className: "body" },
        h("div", { className: "head" }, time, title, tint, msg, h("span", { className: "spacer" }), up, down, del),
        h("div", {}, h("h2", { textContent: "Lines, one per line" }), lines),
        h("div", {}, h("h2", { textContent: `Pictures and clips (${media.length})` }), thumbs, status, shots)));
  }

  function reelView() {
    const all = S.chapters || [];
    const add = h("button", { type: "button", className: "key", textContent: "+ Chapter" });
    add.addEventListener("click", async () => {
      const name = prompt("Chapter title");
      if (!name) return;
      let id = slug(name), n = 2;
      while (all.some((c) => c.id === id)) id = slug(name) + "-" + n++;
      const next = all.slice();
      const at = next.length && !next[next.length - 1].title ? next.length - 1 : next.length;   // before the closing card
      next.splice(at, 0, { id, time: "", title: name, tint: "#303030", lines: [], shots: [] });
      try { await saveChapters(next); render(); } catch (e) { alert(e.message); }
    });
    const reset = h("button", { type: "button", className: "link", textContent: "Restore the original text" });
    reset.addEventListener("click", async () => {
      if (!confirm("Put the lines, statement and goals back to the original version? Your pictures and written days stay.")) return;
      S = await api("content/reset", {}); render();
    });
    const sw = (key, label) => {
      const box = h("input", { type: "checkbox", checked: S.settings?.[key] !== false });
      box.addEventListener("change", async () => {
        try { S = await api("settings", { [key]: box.checked }); } catch (e) { box.checked = !box.checked; alert(e.message); }
      });
      return h("label", { className: "switch" }, box, " " + label);
    };
    return h("section", {},
      h("div", { className: "row switches" }, h("h2", { textContent: "Plays by itself", style: "margin:0" }),
        sw("play_bedtime", "Before bed, when sleep mode starts"), sw("play_alarm", "In the morning, while the alarm rings")),
      h("div", { className: "row", style: "margin-bottom:14px" },
        h("p", { className: "note", style: "margin:0;flex:1" }, "Each chapter plays its lines over its pictures and clips (or over its colour and the room, when it has none). Drop files on a chapter, or put them straight into ", h("code", { textContent: "vision/media/<chapter>/" }), ". The links under each chapter search Pexels, where clips are free to use."),
        add),
      h("div", { className: "chapters" }, ...all.map((c, i) => chapterCard(c, i, all))),
      h("p", { className: "note" }, reset));
  }

  // ---------- goals ----------
  function goalsView() {
    const area = h("textarea", { className: "goals-edit", value: S.goals.join("\n") });
    area.setAttribute("aria-label", "Goals, one per line");
    const msg = h("span");
    const save = h("button", { type: "button", className: "key dark", textContent: "Save goals" });
    save.addEventListener("click", async () => {
      try { S = await api("content", { goals: area.value.split("\n").map((l) => l.trim()).filter(Boolean) }); flash(msg, "Saved"); } catch (e) { flash(msg, e.message, "err"); }
    });
    return h("section", { className: "grid2" },
      h("div", { className: "card" }, h("h2", { textContent: "Goals, one per line, in the present tense" }), area, h("div", { className: "row", style: "margin-top:10px" }, save, msg)),
      h("div", {}, h("p", { className: "note", style: "margin-top:0" }, "Write each one as something already true: “I write every day”, not “I want to write”. They show on the morning page after the alarm and on Today, where you write them out yourself each day.")));
  }

  // ---------- shell ----------
  function render() {
    for (const a of document.querySelectorAll(".tabs a")) a.classList.toggle("on", a.dataset.tab === tab);
    if (!S) return;
    const v = { today: todayView, life: lifeView, reel: reelView, goals: goalsView }[tab] || todayView;
    view.replaceChildren(v());
  }
  function route() { tab = (location.hash || "#today").slice(1); if (!["today", "life", "reel", "goals"].includes(tab)) tab = "today"; render(); }
  addEventListener("hashchange", route);

  const inFrame = window.top !== window;
  const home = (e) => { if (!inFrame) return; e.preventDefault(); window.top.postMessage({ type: "dash:home" }, location.origin); };
  $("#back").addEventListener("click", home);
  $("h1 a").addEventListener("click", home);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && inFrame && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) window.top.postMessage({ type: "dash:home" }, location.origin); });
  $("#playBtn").addEventListener("click", () => {
    if (inFrame) window.top.postMessage({ type: "vision:play" }, location.origin);
    else location.href = "../index.html";
  });

  route();
  api("state").then((s) => { S = s; render(); }).catch((e) => { view.replaceChildren(h("p", { className: "err", textContent: e.message })); });
})();
