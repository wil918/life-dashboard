// Digest card: what needs attention across all inboxes, sorted by the local model.
// Usage: <link rel="stylesheet" href="/mail/mail.css"><script src="/mail/digest.js"></script>
//        MailDigest.mount(el, { onOpen });   // onOpen(item) gets the same shape MailReader.open takes
// Data: GET /api/mail/digest. The × on an item hides it from the card (the email itself is untouched).
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function day(d, t) {
    const dt = new Date(d + "T12:00:00");
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const diff = Math.round((dt - today) / 864e5);
    const name = diff === 0 ? "Today" : diff === 1 ? "Tomorrow"
      : diff < 7 ? dt.toLocaleDateString(undefined, { weekday: "short" })
      : dt.toLocaleDateString(undefined, { day: "numeric", month: "short" });
    return t ? `${name} ${t}` : name;
  }

  function money(a, c) {
    if (a == null) return "";
    try { return new Intl.NumberFormat(undefined, { style: "currency", currency: c || "GBP" }).format(a); }
    catch (e) { return (c ? c + " " : "") + a.toFixed(2); }
  }

  function mount(el, opts = {}) {
    el.classList.add("mail-digest");
    let items = [];

    function row(it, lead, text) {
      const i = items.push(it) - 1;
      return `<li tabindex="0" role="button" data-i="${i}" title="${esc(it.from)}: ${esc(it.subject)}">` +
        `<span class="md-lead">${esc(lead)}</span>` +
        `<span class="md-text">${esc(text)}<small>${esc(it.account_label)}</small></span>` +
        `<button class="md-x" type="button" data-x="${i}" title="Hide from the digest" aria-label="Hide">×</button></li>`;
    }

    function section(title, list, fmt) {
      return `<div class="md-section"><h3>${title}</h3>` +
        (list.length ? `<ul class="md-list">${list.map(fmt).join("")}</ul>` : `<p class="md-empty">Nothing right now.</p>`) + `</div>`;
    }

    async function render() {
      let d;
      try {
        const r = await fetch("/api/mail/digest");
        if (!r.ok) throw new Error(r.status);
        d = await r.json();
      } catch (e) {
        el.innerHTML = `<p class="md-empty">Digest not available. Restart server.py after updating.</p>`;
        return;
      }
      items = [];
      const status = d.unsorted ? (d.model.ok ? `Sorting ${d.unsorted} new email${d.unsorted > 1 ? "s" : ""}…` : `${d.unsorted} waiting for the model`) : "Up to date";
      const counts = Object.entries(d.counts_24h).map(([k, c]) => `${k}: ${c.people} from people, ${c.bulk} newsletters`).join(" · ");
      el.innerHTML =
        `<div class="md-head"><span class="md-title">Digest</span><span class="md-status">${esc(status)}</span></div>` +
        section("Needs a reply", d.reply, (it) => row(it, it.from, it.summary || it.subject)) +
        section("Dates and deadlines", d.dates, (it) => row(it, day(it.due_date, it.due_time), (it.due_what ? it.due_what + ": " : "") + (it.summary || it.subject))) +
        section("Money", d.money, (it) => row(it, money(it.amount, it.currency) || (it.merchant || it.from), (it.merchant && it.amount != null ? it.merchant + ": " : "") + (it.summary || it.subject))) +
        (counts ? `<p class="md-counts">Last 24h · ${esc(counts)}</p>` : "") +
        (d.model.problem ? `<p class="md-problem">${esc(d.model.problem)}</p>` : "");
    }

    el.addEventListener("click", async (e) => {
      const x = e.target.closest("[data-x]");
      if (x) {
        e.stopPropagation();
        const it = items[Number(x.dataset.x)];
        await fetch(`/api/mail/digest/dismiss?account=${encodeURIComponent(it.account)}&uidvalidity=${it.uidvalidity}&uid=${it.uid}`, { method: "POST" });
        render();
        return;
      }
      const li = e.target.closest("li[data-i]");
      if (li && opts.onOpen) opts.onOpen(items[Number(li.dataset.i)]);
    });
    el.addEventListener("keydown", (e) => {
      const li = e.target.closest("li[data-i]");
      if (li && (e.key === "Enter" || e.key === " ") && opts.onOpen) { e.preventDefault(); opts.onOpen(items[Number(li.dataset.i)]); }
    });

    render();
    const timer = setInterval(render, 60000);
    return { refresh: render, stop: () => clearInterval(timer) };
  }

  window.MailDigest = { mount };
})();
