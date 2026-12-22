// The fashion tool's archive, for the Add panel. Read through the dashboard's proxy
// (/api/fashion/*, see fashion_proxy.py), which never searches: a search there loads a model, so
// filtering is done here on title, tags and description, as on the Archive page (fashion/).
// What goes on the canvas is a copy, so it stays when the fashion tool isn't running.
const FASHION = "/api/fashion/";
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp"]);
const MAX_EDGE = 3000; // of a picture that has to be redrawn to fit

async function get(path) {
  const r = await fetch(FASHION + path);
  if (r.status === 502) throw new Error("The fashion reference tool isn't running. Start it, then try again.");
  if (!r.ok) throw new Error("The fashion reference tool answered " + r.status + ".");
  return r;
}
const media = (ref, thumb) => `media/${encodeURIComponent(ref.id)}${thumb ? "/thumb" : ""}?v=${encodeURIComponent(ref.content_hash || "")}`;
export const thumbSrc = (ref) => FASHION + media(ref, true);
export const refKind = (ref) => (IMAGE_EXT.has(ref.ext) ? "image" : ref.ext === ".pdf" ? "pdf" : "text");
/** Kept as the copied image's url, so adding the same reference again reuses the copy. */
export const sourceOf = (ref) => "fashion:" + ref.id;

export const loadArchive = async () => {
  const [refs, folders] = await Promise.all([get("references").then((r) => r.json()), get("folders/rollup").then((r) => r.json()).catch(() => [])]);
  return { refs, folders: folders.filter((f) => f.reference_count) };
};
export const loadFolder = (name) => get(`folders/rollup/${encodeURIComponent(name)}/references`).then((r) => r.json());
export function matches(ref, q) {
  const text = [ref.title, (ref.tags || []).join(" "), ref.description].join(" ").toLowerCase();
  return q.split(/\s+/).every((w) => text.includes(w));
}

async function redraw(blob) {
  const pic = await createImageBitmap(blob), k = Math.min(1, MAX_EDGE / Math.max(pic.width, pic.height));
  const c = document.createElement("canvas"), g = c.getContext("2d");
  c.width = Math.round(pic.width * k); c.height = Math.round(pic.height * k);
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height);
  pic.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("the image couldn't be read"))), "image/jpeg", 0.9));
}
/** The picture as something Explore can store: the original, redrawn if its type or size won't do; a PDF's first page. */
export async function imageOf(ref, { types, maxBytes }) {
  const blob = await (await get(media(ref, refKind(ref) === "pdf"))).blob();
  return types.includes(blob.type) && blob.size <= maxBytes ? blob : redraw(blob);
}
export async function textOf(ref) {
  const text = await get(media(ref)).then((r) => r.text()).catch(() => ref.description || "");
  return [ref.title, text.trim()].filter(Boolean).join("\n\n").slice(0, 20000);
}
