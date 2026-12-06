// The hi-fi on the right wall shows what Spotify is playing: a display on the tape deck's
// face with the cover, title and buttons, and the cover's colour lighting the room around
// it. The Mac side is hifi/hifisvc.py (AppleScript; it never starts Spotify). When Spotify
// isn't running the display is off and the tape deck shows as modelled.
import * as THREE from "three";
import { CSS3DObject } from "three/addons/renderers/CSS3DRenderer.js";

// tape deck face (tools/build_room.py: module "TapeDeck" at R + 0.31, BY = 2.32, 0.23 out)
const FACE = { x: 6.875 - 0.232, y: 2.32, z: 4.6 + 0.31, w: 0.56, h: 0.27 };
const PX_W = 560, PX_H = 270;

export function createHifi({ scene, cssScene, S }) {
  const el = document.createElement("div");
  el.className = "hifi-now off";
  el.style.width = PX_W + "px"; el.style.height = PX_H + "px";
  el.innerHTML = `
    <div class="hn-art"><img alt="" hidden></div>
    <div class="hn-info">
      <div class="hn-state">Spotify</div>
      <div class="hn-name"></div>
      <div class="hn-artist"></div>
      <div class="hn-bar"><span></span></div>
      <div class="hn-time"><span class="hn-pos">0:00</span><span class="hn-dur">0:00</span></div>
      <div class="hn-keys">
        <button type="button" data-cmd="previous" aria-label="Previous track"><svg viewBox="0 0 24 24"><path d="M7 6v12M18 6l-9 6 9 6z"/></svg></button>
        <button type="button" data-cmd="playpause" class="hn-play" aria-label="Play or pause"><svg viewBox="0 0 24 24"><path class="i-play" d="M8 5l11 7-11 7z"/><path class="i-pause" d="M8 5v14M16 5v14"/></svg></button>
        <button type="button" data-cmd="next" aria-label="Next track"><svg viewBox="0 0 24 24"><path d="M17 6v12M6 6l9 6-9 6z"/></svg></button>
      </div>
    </div>`;
  const obj = new CSS3DObject(el);
  obj.position.set(FACE.x, FACE.y, FACE.z).multiplyScalar(S);
  obj.rotation.y = -Math.PI / 2;
  obj.scale.setScalar((FACE.w / PX_W) * S);
  cssScene.add(obj);
  const $ = (s) => el.querySelector(s);

  // the cover's colour, cast from in front of the unit onto the wall, page and floor
  const light = new THREE.PointLight(0xffffff, 0, 4.5, 2);
  light.position.set(6.1, 1.75, 4.75);
  scene.add(light);
  const target = new THREE.Color(0xffffff), current = new THREE.Color(0xffffff);
  let level = 0;

  const st = { now: { state: "off" }, at: performance.now(), art: "", busy: false, timer: null };
  async function poll() {
    clearTimeout(st.timer);
    if (!document.hidden) {
      try {
        const r = await fetch("/api/hifi/now", { cache: "no-store" });
        if (r.ok) { st.now = await r.json(); st.at = performance.now(); show(); }
      } catch {}
    }
    st.timer = setTimeout(poll, st.now.state === "playing" || st.now.state === "paused" ? 2000 : 6000);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  function show() {
    const n = st.now, on = n.state === "playing" || n.state === "paused";
    el.classList.toggle("off", !on);
    el.classList.toggle("playing", n.state === "playing");
    if (!on) return;
    $(".hn-state").textContent = n.state === "playing" ? "Now playing" : "Paused";
    $(".hn-name").textContent = n.name || "";
    $(".hn-artist").textContent = [n.artist, n.album].filter(Boolean).join(" · ");
    $(".hn-dur").textContent = fmt(n.duration);
    if (n.art && n.art !== st.art) {
      st.art = n.art;
      const img = $(".hn-art img");
      img.onload = () => { img.hidden = false; target.copy(coverColour(img)); };
      img.onerror = () => { img.hidden = true; };
      img.src = "/api/hifi/art?u=" + encodeURIComponent(n.art); // same origin, so its pixels can be read
    }
  }

  // An average that leans towards the cover's most saturated colours, brightened for light.
  const cv = document.createElement("canvas"); cv.width = cv.height = 24;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  function coverColour(img) {
    try {
      cx.drawImage(img, 0, 0, 24, 24);
      const d = cx.getImageData(0, 0, 24, 24).data;
      let r = 0, g = 0, b = 0, wsum = 0;
      for (let i = 0; i < d.length; i += 4) {
        const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255;
        const mx = Math.max(R, G, B), mn = Math.min(R, G, B), sat = mx ? (mx - mn) / mx : 0;
        const w = 0.05 + sat * sat * mx;
        r += R * w; g += G * w; b += B * w; wsum += w;
      }
      const c = new THREE.Color(r / wsum, g / wsum, b / wsum);
      const hsl = {}; c.getHSL(hsl);
      return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.25 + 0.1), 0.55);
    } catch { return new THREE.Color(0xffd9b0); }
  }

  async function press(b) {
    if (!b || st.busy) return;
    st.busy = true;
    if (b.dataset.cmd === "playpause") { st.now.state = st.now.state === "playing" ? "paused" : "playing"; show(); }
    try { await fetch("/api/hifi/" + b.dataset.cmd, { method: "POST" }); } catch {}
    st.busy = false;
    setTimeout(poll, 350);
  }
  el.addEventListener("click", (e) => press(e.target.closest("button[data-cmd]")));

  // Seen at an angle, the browser's hit test on the 3D-transformed display can miss and
  // the click lands on the canvas. Find the button by casting the ray onto the face instead.
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), FACE.x), hitP = new THREE.Vector3();
  function buttonAt(clientX, clientY, camera) {
    if (el.classList.contains("off")) return null;
    ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.direction.x <= 0 || !ray.ray.intersectPlane(plane, hitP)) return null;
    const px = ((hitP.z - FACE.z) / FACE.w + 0.5) * PX_W, py = (0.5 - (hitP.y - FACE.y) / FACE.h) * PX_H;
    if (px < 0 || py < 0 || px > PX_W || py > PX_H) return null;
    for (const b of el.querySelectorAll("button[data-cmd]")) {
      let x = 0, y = 0;
      for (let n = b; n && n !== el; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
      if (px >= x && px <= x + b.offsetWidth && py >= y && py <= y + b.offsetHeight) return b;
    }
    return null;
  }

  function update(dt, night) {
    const n = st.now, playing = n.state === "playing";
    // progress runs on between polls
    if (n.state === "playing" || n.state === "paused") {
      const pos = Math.min(n.duration || 0, (n.position || 0) + (playing ? (performance.now() - st.at) / 1000 : 0));
      $(".hn-bar span").style.width = n.duration ? ((pos / n.duration) * 100).toFixed(2) + "%" : "0";
      const t = fmt(pos); const pe = $(".hn-pos"); if (pe.textContent !== t) pe.textContent = t;
    }
    // fade the coloured light in while music plays; stronger at night, when it shows
    level += ((playing ? 1 : 0) - level) * Math.min(1, dt * 1.5);
    current.lerp(target, Math.min(1, dt * 1.2));
    light.color.copy(current);
    light.intensity = level * (0.3 + 0.85 * night);
    light.visible = level > 0.01;
  }

  poll();
  return { el, update, buttonAt, press };
}
