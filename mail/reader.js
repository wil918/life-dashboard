// Email reader: shows one full email inside any element. Read-only.
// Usage: <script src="/mail/reader.js"></script>
//        const r = MailReader.open(el, message, { onClose });   // message from /api/mail/recent
//        r.close();
// The email is fetched live from /api/mail/message (stays unread on the server, nothing saved).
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
    const label = m.account_label || m.account;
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
        (opts.hideClose ? "" : `<button type="button" data-act="close">Close</button>`) + `</div>` +
        (usePlain ? `<pre class="reader-body-text">${esc(msg.text || "(no text)")}</pre>`
                  : `<iframe class="reader-frame" title="Email content" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`);
      const frame = el.querySelector("iframe");
      if (frame) frame.srcdoc = frameDoc(msg.html, remoteImages);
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
      if (act === "plain") { plain = !plain; render(); }
      if (act === "images") { remoteImages = true; render(); }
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
        render();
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
