// Archive and Projects from the fashion reference tool, read-only.
// Everything comes through the dashboard's proxy (/api/fashion/*, see fashion_proxy.py),
// which only forwards reads for this page and never a search (?q= would load CLIP),
// so filtering is done here on title, tags and description.
const API = "/api/fashion/";
const PAGE = 120; // plates rendered per "Show more"; an archive can run to thousands
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function get(path) {
  const r = await fetch(API + path);
  if (!r.ok) {
    let msg = r.status + "";
    try { msg = (await r.json()).error || msg; } catch {}
    throw new Error(msg);
  }
  return r.json();
}

const thumb = (ref) => `${API}media/${encodeURIComponent(ref.id)}/thumb?v=${encodeURIComponent(ref.content_hash || "")}`;
const file = (ref) => `${API}media/${encodeURIComponent(ref.id)}?v=${encodeURIComponent(ref.content_hash || "")}`;
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".tif", ".tiff", ".heic", ".avif"]);
function kind(ref) {
  if (ref.ext === ".pdf") return "pdf";
  if (IMAGE_EXT.has(ref.ext) || ref.type === "image") return "image";
  return "text";
}

let toolUrl = "http://127.0.0.1:5050";
get("tool").then((t) => { toolUrl = t.url; $("#toolLink").href = toolUrl + "/"; }).catch(() => {});
$("#toolLink").href = toolUrl + "/";

function offline(err) {
  const n = $("#offline");
  n.hidden = false;
  n.textContent = /not running/i.test(err.message)
    ? "The fashion reference tool isn't running. Start it, then reload this page."
    : "Couldn't read from the fashion reference tool: " + err.message;
}

// ---------- reference plates (shared by both tabs) ----------
function plate(ref) {
  const k = kind(ref);
  const inner = k === "text"
    ? `<div class="plate text"><span>${esc(ref.description || ref.title)}</span></div>`
    : `<div class="plate"><img decoding="async" alt="" src="${thumb(ref)}"></div>`;
  return `<div class="ref" data-id="${esc(ref.id)}" title="${esc(ref.title)}">${inner}
    <div class="cap">${ref.is_own_work ? '<span class="own" title="Own work"></span>' : ""}<span class="t">${esc(ref.title)}</span><span class="x">${esc(k)}</span></div></div>`;
}

// Plates load eagerly, never loading="lazy": on the homepage this page sits in an iframe inside a
// CSS3D-transformed wall, where Chrome's lazy-load visibility check is unreliable and images
// added after the first render (a folder switch) could stay unloaded.
// A thumbnail that fails (the fashion tool busy making thumbnails, a proxy timeout) gets one retry.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (img.tagName !== "IMG" || img.dataset.retried) return;
  img.dataset.retried = "1";
  setTimeout(() => { img.src = img.src + "&retry=1"; }, 1500);
}, true);

// A grid that renders in pages and remembers its list, so the viewer can step through it.
function makeGrid(gridEl, moreEl) {
  let list = [], shown = 0;
  function more() {
    const next = list.slice(shown, shown + PAGE);
    gridEl.insertAdjacentHTML("beforeend", next.map(plate).join(""));
    shown += next.length;
    moreEl.hidden = shown >= list.length;
  }
  moreEl.onclick = more;
  gridEl.onclick = (e) => {
    const el = e.target.closest(".ref");
    if (el) openViewer(list, list.findIndex((r) => r.id === el.dataset.id));
  };
  return {
    set(items, emptyText) {
      list = items; shown = 0; gridEl.innerHTML = "";
      if (!items.length) { gridEl.innerHTML = `<div class="empty">${esc(emptyText)}</div>`; moreEl.hidden = true; return; }
      more();
    },
  };
}

function matches(ref, text) {
  if (!text) return true;
  const hay = [ref.title, (ref.tags || []).join(" "), ref.description].join(" ").toLowerCase();
  return text.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

// ---------- Archive ----------
const archive = { all: [], byFolder: null, folder: "", own: "any", type: "", text: "" };
const archiveGrid = makeGrid($("#archiveGrid"), $("#archiveMore"));

function renderArchive() {
  const base = archive.folder ? archive.byFolder : archive.all;
  const items = base.filter((r) =>
    (archive.own === "any" || (archive.own === "only") === !!r.is_own_work) &&
    (!archive.type || kind(r) === archive.type) &&
    matches(r, archive.text));
  $("#archiveCount").textContent = items.length + (items.length === 1 ? " reference" : " references");
  archiveGrid.set(items, archive.all.length ? "Nothing matches these filters." : "The archive is empty.");
}

function renderFolderIndex(rollup) {
  const li = (name, n) => `<li data-name="${esc(name)}" class="${archive.folder === name ? "active" : ""}"><span>${esc(name || "Everything")}</span><span class="n">${n}</span></li>`;
  $("#folderIndex").innerHTML = li("", archive.all.length) + rollup.filter((f) => f.reference_count).map((f) => li(f.name, f.reference_count)).join("");
}

let rollupCache = [];
$("#folderIndex").onclick = async (e) => {
  const el = e.target.closest("li");
  if (!el) return;
  archive.folder = el.dataset.name;
  renderFolderIndex(rollupCache);
  if (archive.folder) {
    try { archive.byFolder = await get(`folders/rollup/${encodeURIComponent(archive.folder)}/references`); }
    catch (err) { offline(err); archive.byFolder = []; }
  }
  renderArchive();
};

function segment(el, key, state, render) {
  el.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    el.querySelectorAll("button").forEach((x) => x.classList.toggle("active", x === b));
    state[key] = b.dataset[key];
    render();
  };
}
segment($("#ownSeg"), "own", archive, renderArchive);
segment($("#typeSeg"), "type", archive, renderArchive);
let filterTimer;
$("#filterText").oninput = (e) => { clearTimeout(filterTimer); filterTimer = setTimeout(() => { archive.text = e.target.value.trim(); renderArchive(); }, 120); };

let archiveLoaded = false;
async function loadArchive() {
  if (archiveLoaded) return;
  archiveLoaded = true;
  try {
    const [refs, rollup] = await Promise.all([get("references?own_work=any"), get("folders/rollup")]);
    archive.all = refs; rollupCache = rollup;
    renderFolderIndex(rollup);
    renderArchive();
  } catch (err) { archiveLoaded = false; offline(err); }
}

// ---------- Projects ----------
const pvGrid = makeGrid($("#pvGrid"), $("#pvMore"));
let projects = null;

async function loadProjects() {
  if (projects) return renderProjects();
  try { projects = await get("projects"); } catch (err) { return offline(err); }
  renderProjects();
}

function renderProjects() {
  $("#projectList").innerHTML = projects.length ? projects.map((p) => `
    <div class="prow" data-id="${esc(p.id)}">
      <div><h3>${esc(p.title)}</h3>${p.description ? `<p class="sub">${esc(p.description)}</p>` : ""}
        <div class="meta">${p.reference_count} ${p.reference_count === 1 ? "reference" : "references"}</div></div>
      <div class="strip">${(p.preview || []).filter((r) => kind(r) !== "text").slice(0, 4)
        .map((r) => `<div class="plate"><img alt="" src="${thumb(r)}"></div>`).join("")}</div>
    </div>`).join("") : `<div class="empty">No projects yet.</div>`;
}
$("#projectList").onclick = (e) => {
  const el = e.target.closest(".prow");
  if (el) location.hash = "project=" + el.dataset.id;
};
$("#pvBack").onclick = () => { location.hash = "projects"; };

let pv = { refs: [], folder: "" };
async function openProject(id) {
  $("#projectList").hidden = true;
  $("#projectView").hidden = false;
  $("#pvTitle").textContent = "";
  $("#pvDesc").textContent = "";
  $("#pvGrid").innerHTML = "";
  $("#pvOpen").href = `${toolUrl}/project.html?id=${encodeURIComponent(id)}`;
  try {
    const [project, folders, deliverables] = await Promise.all([
      get(`projects/${encodeURIComponent(id)}`),
      get(`projects/${encodeURIComponent(id)}/folders`),
      get(`projects/${encodeURIComponent(id)}/deliverables`).catch(() => []),
    ]);
    $("#pvOpen").href = `${toolUrl}/project.html?id=${encodeURIComponent(id)}`;
    $("#pvTitle").textContent = project.title;
    $("#pvDesc").textContent = project.description || "";
    document.title = project.title + " · References";
    pv = { refs: project.references || [], folder: "" };
    const li = (fid, name, n) => `<li data-id="${esc(fid)}" class="${pv.folder === fid ? "active" : ""}"><span>${esc(name)}</span><span class="n">${n}</span></li>`;
    const drawFolders = () => {
      $("#pvFolders").innerHTML = li("", "Everything", pv.refs.length) + folders.map((f) => li(f.id, f.name, f.reference_count)).join("");
    };
    drawFolders();
    $("#pvFolders").onclick = async (e) => {
      const el = e.target.closest("li");
      if (!el) return;
      pv.folder = el.dataset.id;
      drawFolders();
      const items = pv.folder ? await get(`folders/${encodeURIComponent(pv.folder)}/references`).catch(() => []) : pv.refs;
      pvGrid.set(items, "This folder is empty.");
    };
    $("#pvDeliverables").innerHTML = deliverables.length ? deliverables.map((d) =>
      `<li><span>${esc(d.title)}</span>${d.due_at ? `<span class="due">Due ${esc(fmtDate(d.due_at))}</span>` : ""}</li>`).join("")
      : `<li class="none"><span class="sub">None yet</span></li>`;
    pvGrid.set(pv.refs, "No references in this project yet.");
  } catch (err) { offline(err); }
}

function fmtDate(s) {
  const d = new Date(s);
  return isNaN(d) ? s : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// ---------- viewer ----------
const viewer = $("#viewer");
let vList = [], vIndex = 0;
function openViewer(list, i) {
  if (i < 0) return;
  vList = list; vIndex = i;
  showRef();
  if (!viewer.open) viewer.showModal();
}
async function showRef() {
  const ref = vList[vIndex];
  const k = kind(ref);
  $("#vwKind").textContent = [k, ref.ext && ref.ext.slice(1), ref.is_own_work ? "own work" : ""].filter(Boolean).join(" · ");
  $("#vwTitle").textContent = ref.title;
  $("#vwTags").textContent = (ref.tags || []).join(" · ");
  $("#vwDesc").textContent = ref.description || "";
  $("#vwFile").href = file(ref);
  const media = $("#vwMedia");
  if (k === "image") media.innerHTML = `<img alt="" src="${file(ref)}">`;
  else if (k === "pdf") media.innerHTML = `<iframe title="${esc(ref.title)}" src="${file(ref)}"></iframe>`;
  else {
    media.innerHTML = `<pre></pre>`;
    try { media.firstChild.textContent = await (await fetch(file(ref))).text(); } catch {}
  }
}
$("#vwClose").onclick = () => viewer.close();
viewer.addEventListener("click", (e) => { if (e.target === viewer) viewer.close(); });
viewer.addEventListener("close", () => { $("#vwMedia").innerHTML = ""; });
addEventListener("keydown", (e) => {
  if (viewer.open) {
    if (e.key === "ArrowRight" && vIndex < vList.length - 1) { vIndex++; showRef(); }
    if (e.key === "ArrowLeft" && vIndex > 0) { vIndex--; showRef(); }
    return;
  }
  if (e.key === "Escape" && window.top !== window) window.parent.postMessage({ type: "dash:home" }, "*");
});

// ---------- tabs (hash routed: #archive, #projects, #project=<id>) ----------
function route() {
  const h = location.hash.slice(1) || "archive";
  const tab = h.startsWith("project") ? "projects" : "archive";
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + tab));
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  if (tab === "archive") { document.title = "Archive · References"; loadArchive(); return; }
  if (h.startsWith("project=")) return openProject(decodeURIComponent(h.slice(8)));
  document.title = "Projects · References";
  $("#projectView").hidden = true;
  $("#projectList").hidden = false;
  loadProjects();
}
addEventListener("hashchange", route);
route();

// Inside the homepage's 3D room the page is framed: ask the parent to fly back instead of reloading it.
$("#homeLink").onclick = (e) => {
  if (window.top === window) return;
  e.preventDefault();
  window.parent.postMessage({ type: "dash:home" }, "*");
};
