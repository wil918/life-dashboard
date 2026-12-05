// Inbox widget: recent mail from people (newsletters hidden) across all accounts.
// Usage: <div id="inbox"></div><script src="/mail/widget.js"></script>
//        MailWidget.mount(document.getElementById("inbox"), { limit: 8, onOpen });
// Clicking an email calls onOpen(message) when given (the message has account, uidvalidity
// and uid, which /api/mail/message takes). Without onOpen it goes to /mail/?open=<key>.
// Data comes from the dashboard server's /api/mail/* routes (mail/mailsvc.py).
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function ago(iso) {
    if (!iso) return "";
    const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (mins < 1) return "now";
    if (mins < 60) return mins + "m";
    if (mins < 60 * 24) return Math.round(mins / 60) + "h";
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }

  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    if (!r.ok) throw new Error(r.status + " " + r.statusText);
    return r.json();
  }

  function mount(el, opts = {}) {
    const limit = opts.limit || 8;
    el.classList.add("mail-widget");
    el.innerHTML = '<div class="mw-head"><span class="mw-title">Inbox</span><span class="mw-counts"></span>' +
      '<button class="mw-sync" type="button" title="Check mail now">Sync</button></div><ul class="mw-list"></ul><p class="mw-note"></p>';
    const list = el.querySelector(".mw-list"), note = el.querySelector(".mw-note"), counts = el.querySelector(".mw-counts");
    const btn = el.querySelector(".mw-sync");

    let shown = [];
    function open(li) {
      const m = shown[Number(li.dataset.i)];
      if (!m) return;
      if (opts.onOpen) opts.onOpen(m);
      else location.href = "/mail/?open=" + encodeURIComponent(MailWidget.keyOf(m));
    }
    list.addEventListener("click", (e) => { const li = e.target.closest("li[data-i]"); if (li) open(li); });
    list.addEventListener("keydown", (e) => {
      const li = e.target.closest("li[data-i]");
      if (li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(li); }
    });

    async function render() {
      try {
        const [{ accounts }, data] = await Promise.all([
          getJSON("/api/mail/accounts"),
          getJSON("/api/mail/recent?limit=" + limit),
        ]);
        if (!accounts.length) {
          list.innerHTML = "";
          note.innerHTML = 'No inboxes connected yet. See <a href="/mail/">Mail setup</a>.';
          counts.textContent = "";
          return;
        }
        const people = Object.values(data.last_24h).reduce((n, c) => n + c.people, 0);
        const bulk = Object.values(data.last_24h).reduce((n, c) => n + c.bulk, 0);
        counts.textContent = `24h: ${people} from people · ${bulk} newsletters`;
        shown = data.messages;
        list.innerHTML = data.messages.map((m, i) =>
          `<li tabindex="0" role="button" data-i="${i}" title="${esc(m.from_addr)}"><span class="mw-acct">${esc(m.account_label)}</span>` +
          `<span class="mw-from">${esc(m.from)}</span><span class="mw-subj">${esc(m.subject)}</span>` +
          `<span class="mw-time">${esc(ago(m.sent_at))}</span></li>`).join("") || "<li class='mw-empty'>Nothing new from people.</li>";
        const errs = accounts.filter((a) => a.error);
        note.textContent = errs.map((a) => `${a.label}: ${a.error}`).join(" · ");
      } catch (e) {
        note.textContent = "Mail service not reachable (start the dashboard with server.py).";
      }
    }

    btn.addEventListener("click", async () => {
      btn.disabled = true; btn.textContent = "Syncing…";
      try { await getJSON("/api/mail/sync", { method: "POST" }); } catch (e) { /* shown by render */ }
      btn.disabled = false; btn.textContent = "Sync";
      render();
    });

    render();
    const timer = setInterval(render, 60000);
    return { refresh: render, stop: () => clearInterval(timer) };
  }

  const keyOf = (m) => `${m.account}:${m.uidvalidity}:${m.uid}`;
  window.MailWidget = { mount, keyOf };
})();
