// Every write the canvas makes. There is no Save button: adding and deleting go straight out;
// moves, sizes, text and styles are merged per item and sent after a short pause, so a long drag
// is one request.
import { API } from "../ui.js";
const DELAY = 400;

export function createStore(projectId, onError) {
  const pending = new Map(); // "canvas-nodes/<id>" -> fields still to be written
  let timer = null;

  async function request(method, path, body, keepalive = false) {
    const r = await fetch(API + path, { method, keepalive, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error || "The canvas couldn't be saved.");
    return data;
  }
  function queue(path, fields) {
    pending.set(path, { ...pending.get(path), ...fields });
    clearTimeout(timer); timer = setTimeout(flush, DELAY);
  }
  function flush(keepalive = false) {
    clearTimeout(timer);
    const batch = [...pending]; pending.clear();
    return Promise.all(batch.map(([path, fields]) => request("PUT", path, fields, keepalive === true).catch((e) => onError(e.message))));
  }
  function remove(path) { pending.delete(path); return request("DELETE", path); }
  // Closing the tab (or Explore) just after a drag must not lose it.
  const leave = () => flush(true);
  addEventListener("pagehide", leave);

  return {
    load: () => request("GET", `projects/${projectId}/canvas`),
    addNode: (fields) => request("POST", `projects/${projectId}/canvas-nodes`, fields),
    addEdge: (source_id, target_id, style) => request("POST", `projects/${projectId}/canvas-edges`, { source_id, target_id, style }),
    saveNode: (id, fields) => queue("canvas-nodes/" + id, fields),
    saveEdge: (id, style) => queue("canvas-edges/" + id, { style }),
    deleteNode: (id) => remove("canvas-nodes/" + id),
    deleteEdge: (id) => remove("canvas-edges/" + id),
    destroy() { removeEventListener("pagehide", leave); return flush(true); },
  };
}
