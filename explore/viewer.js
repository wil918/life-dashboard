// The image viewer: one picture at a time on black, never cropped. It lies over the page rather than
// being a page of its own, so the canvas underneath keeps its place, its zoom and its undo.
import { h, mediaSrc, LABEL, fmtDate } from "./ui.js";

/** Open `list` (media records) at the one with this id. */
export function openViewer(list, id, title = "") {
  let at = Math.max(0, list.findIndex((m) => m.id === id));
  const many = list.length > 1;
  // A small image stops at twice its own size, so it doesn't go too blurry on a large screen.
  const img = h("img.viewer-img", { onload: () => { img.style.width = img.naturalWidth * 2 + "px"; } });
  const caption = h("span.viewer-cap"), count = h("span.num");
  const thumbs = many ? list.map((m, i) => h("button", { type: "button", "aria-label": "Image " + (i + 1), onclick: () => show(i) }, h("img", { src: mediaSrc(m), alt: "" }))) : [];
  const step = (d) => show((at + d + list.length) % list.length);
  const dlg = h("dialog.viewer", { onclose: () => dlg.remove(), "aria-label": "Images" },
    h("div.viewer-top", {}, h("button", { type: "button", onclick: () => dlg.close() }, "Close image"), h("span", {}, title)),
    h("div.viewer-stage", {}, img,
      many ? [h("button.viewer-prev", { type: "button", tabindex: "-1", "aria-hidden": "true", onclick: () => step(-1) }), h("button.viewer-next", { type: "button", tabindex: "-1", "aria-hidden": "true", onclick: () => step(1) })] : null),
    h("div.viewer-end", {}, caption, many ? [h("span.viewer-strip", {}, thumbs), count,
      h("button", { type: "button", onclick: () => step(-1) }, "Previous"), h("button", { type: "button", onclick: () => step(1) }, "Next")] : null));
  function show(i) {
    at = i;
    const m = list[at];
    img.src = mediaSrc(m); img.alt = m.caption || LABEL.media[m.kind];
    caption.textContent = [m.caption || LABEL.media[m.kind], fmtDate(m.created_at, { day: "numeric", month: "short", year: "numeric" })].join(", ");
    count.textContent = `${at + 1} of ${list.length}`;
    thumbs.forEach((b, n) => { b.toggleAttribute("aria-current", n === at); if (n === at) b.scrollIntoView?.({ block: "nearest", inline: "nearest" }); });
  }
  dlg.addEventListener("keydown", (e) => { if (many && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); } });
  document.body.append(dlg);
  dlg.showModal();
  show(at);
}

/** An image that opens full screen, with the rest of its set to step through. */
export function picture(m, list, title, attrs = {}) {
  return h("button.shot", { type: "button", "aria-label": "Open image full screen", onclick: () => openViewer(list, m.id, title), ...attrs },
    h("img", { src: mediaSrc(m), alt: m.caption || LABEL.media[m.kind], loading: "lazy" }));
}
