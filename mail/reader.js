// Email reader: shows one full email inside any element. Read-only.
// Usage: <script src="/mail/reader.js"></script>
//        const r = MailReader.open(el, message, { onClose });   // message from /api/mail/recent
//        r.close();
// The email is fetched live from /api/mail/message (stays unread on the server, nothing saved).
// "Draft reply" asks the local model for a suggestion, lets you edit it, and saves it to that
// inbox's Drafts folder (never sent). Pass { allowDraft: false } to hide it.
// "Mark sender important" turns on a Mac notification whenever that sender emails.
// HTML mail runs in a sandboxed iframe: no scripts, and no remote images until the user asks,
// because remote images tell the sender the mail was opened.
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const when = (iso) => iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const people = (list) => list.map((p) => p.name && p.name !== p.addr ? `${esc(p.name)} &lt;${esc(p.addr)}&gt;` : esc(p.addr)).join(", ");
  const size = (n) => n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(1) + " MB";

  function frameDoc(html, remoteImages) {
    const img = remoteImages ? "data: https: http:" : "data:";
    return `<!DOCTYPE html><html><head><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src ${img}; font-src data:">` +
      `<base target="_blank"><style>body{font-family:-apple-system,system-ui,sans-serif;margin:16px;color:#111;background:#fff}img{max-width:100%;height:auto}</style>` +
      `</head><body>${html}</body></html>`;
  }

  function open(el, m, opts = {}) {
    let msg = null, remoteImages = false, plain = false, closed = false;
    let draft = null;   // null, or { text, busy, note } while the reply box is open
    let label = m.account_label || m.account;
    let important = null;   // the pattern that makes this sender important, or "" if none; null until known
    el.classList.add("mail-reader");

    function render() {
      const hasHtml = !!msg.html, usePlain = plain || !hasHtml;
      el.innerHTML =
        `<div class="reader-head"><h2>${esc(msg.subject)}</h2><span class="mw-acct">${esc(label)}</span></div>` +
        `<p class="reader-meta"><b>From</b> ${people(msg.from)}<br><b>To</b> ${people(msg.to)}` +
        (msg.cc.length ? `<br><b>Cc</b> ${people(msg.cc)}` : "") +
        `<br><b>Date</b> ${esc(when(msg.sent_at))}</p>` +
        (msg.attachments.length ? `<p class="reader-atts">Attachments: ${msg.attachments.map((a) => `${esc(a.name)} (${size(a.size)})`).join(", ")}</p>` : "") +
        `<div class="reader-tools">` +
        (hasHtml && msg.text ? `<button type="button" data-act="plain">${usePlain ? "Show formatted" : "Show plain text"}</button>` : "") +
        (hasHtml && !usePlain && !remoteImages ? `<button type="button" data-act="images">Load remote images</button>` : "") +
        (opts.allowDraft === false || draft ? "" : `<button type="button" data-act="draft">Draft reply</button>`) +
        (important === null || !sender() ? "" : important
          ? `<button type="button" data-act="unimportant" aria-pressed="true" title="Alerts on for ${esc(important)}">★ Important sender</button>`
          : `<button type="button" data-act="important" aria-pressed="false" title="Get a Mac notification when they email">☆ Mark sender important</button>`) +
        (opts.hideClose ? "" : `<button type="button" data-act="close">Close</button>`) + `</div>` +
        (draft ? draftBox() : "") +
        (usePlain ? `<pre class="reader-body-text">${esc(msg.text || "(no text)")}</pre>`
                  : `<iframe class="reader-frame" title="Email content" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`);
      const frame = el.querySelector("iframe");
      if (frame) frame.srcdoc = frameDoc(msg.html, remoteImages);
    }

    const sender = () => ((msg && msg.from[0] && msg.from[0].addr) || "").toLowerCase();
    const matchOf = (list) => {
      const a = sender();
      const hit = list.find((i) => a === i.pattern || (i.pattern.startsWith("@") && a.endsWith(i.pattern)));
      return hit ? hit.pattern : "";
    };

    async function setImportant(on) {
      keepText();
      try {
        const r = await fetch(`/api/mail/alerts/important?sender=${encodeURIComponent(on ? sender() : important)}&on=${on ? 1 : 0}`, { method: "POST" });
        const out = await r.json();
        if (!r.ok) throw new Error(out.error || r.statusText);
        important = matchOf(out.important);
      } catch (e) { /* leave the button as it was */ }
      if (!closed) render();
      document.dispatchEvent(new CustomEvent("mail:important-changed"));
    }

    const q = () => `account=${encodeURIComponent(m.account)}&uidvalidity=${m.uidvalidity}&uid=${m.uid}`;

    function draftBox() {
      return `<div class="reader-draft"><textarea rows="8" aria-label="Your reply" ${draft.busy ? "disabled" : ""}>${esc(draft.text)}</textarea>` +
        `<div class="reader-tools"><button type="button" data-act="save-draft" ${draft.busy || !draft.text.trim() ? "disabled" : ""}>Save to Drafts</button>` +
        `<button type="button" data-act="cancel-draft">Cancel</button><span class="reader-note">${esc(draft.note || "")}</span></div></div>`;
    }

    function keepText() {
      const ta = el.querySelector(".reader-draft textarea");
      if (ta && draft) draft.text = ta.value;
    }

    async function post(path, body) {
      const r = await fetch(`/api/mail/${path}?${q()}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || r.statusText);
      return out;
    }

    async function startDraft() {
      draft = { text: "", busy: true, note: "Writing a suggestion with the model on your Mac…" };
      render();
      try {
        const out = await post("draft/suggest");
        if (closed || !draft) return;
        draft = { text: out.text, busy: false, note: "Edit it, then save. Nothing is sent." };
      } catch (e) {
        if (closed || !draft) return;
        draft = { text: "", busy: false, note: "No suggestion (" + e.message + "). You can type your own." };
      }
      render();
      const ta = el.querySelector(".reader-draft textarea");
      if (ta) ta.focus();
    }

    async function saveDraft() {
      keepText();
      draft.busy = true; draft.note = "Saving…"; render();
      try {
        const out = await post("draft/save", { text: draft.text });
        draft = { text: draft.text, busy: true, note: `Saved to ${out.folder || "Drafts"} in ${label}. Send it from your mail app.` };
      } catch (e) {
        draft.busy = false; draft.note = "Not saved: " + e.message;
      }
      render();
    }

    function close() {
      if (closed) return;
      closed = true;
      el.removeEventListener("click", onClick);
      el.innerHTML = "";
      if (opts.onClose) opts.onClose();
    }

    function onClick(e) {
      const act = e.target.dataset && e.target.dataset.act;
      if (act === "close") close();
      if (act === "plain") { keepText(); plain = !plain; render(); }
      if (act === "draft") startDraft();
      if (act === "save-draft") saveDraft();
      if (act === "cancel-draft") { draft = null; render(); }
      if (act === "important") setImportant(true);
      if (act === "unimportant") setImportant(false);
      if (act === "images") { keepText(); remoteImages = true; render(); }
    }
    el.addEventListener("click", onClick);

    el.innerHTML = `<p class="reader-meta">Opening "${esc(m.subject || "email")}"…</p>`;
    fetch(`/api/mail/message?account=${encodeURIComponent(m.account)}&uidvalidity=${m.uidvalidity}&uid=${m.uid}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error === "unknown mail route"
          ? "the dashboard server is running old code; restart server.py" : (body.error || r.statusText));
        if (closed) return;
        msg = body;
        if (!m.account_label && body.account_label) label = body.account_label;
        render();
        fetch("/api/mail/alerts").then((r) => r.ok ? r.json() : null).then((a) => {
          if (a && !closed) { keepText(); important = matchOf(a.important); render(); }
        }).catch(() => {});
      })
      .catch((e) => {
        if (closed) return;
        el.innerHTML = `<p class="reader-meta">Could not open this email: ${esc(e.message)}</p>` +
          (opts.hideClose ? "" : `<div class="reader-tools"><button type="button" data-act="close">Close</button></div>`);
      });

    return { close };
  }

  window.MailReader = { open };
})();
