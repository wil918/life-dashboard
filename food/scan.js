// The barcode scanner: camera over the whole screen, resolves with the number or null.
// Safari has no BarcodeDetector (off by default up to iOS 27), so the reading is
// done by zxing-wasm (vendor/zxing-wasm), which the phone page keeps offline.
import { readBarcodes, prepareZXingModule } from "../vendor/zxing-wasm/es/reader/index.js";
import { barcode } from "./products.js";

const WASM = new URL("../vendor/zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
const ready = () => prepareZXingModule({ overrides: { locateFile: () => WASM }, fireImmediately: true });
const FORMATS = ["EAN13", "EAN8", "UPCA"];

/** The first shop barcode in a picture, or "". */
async function read(image) {
  for (const b of await readBarcodes(image, { formats: FORMATS, tryHarder: true, maxNumberOfSymbols: 2 })) { const c = barcode(b.text); if (c) return c; }
  return "";
}

const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
/** Part of a video or picture as pixels, no wider than `max`. */
function pixels(src, x, y, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  g.drawImage(src, x, y, w, h, 0, 0, canvas.width, canvas.height);
  return g.getImageData(0, 0, canvas.width, canvas.height);
}

export function scan() {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "scan";
    el.innerHTML = `<video playsinline muted autoplay></video><div class="scan-frame"></div>
      <div class="scan-top"><b>Scan a barcode</b><button type="button" data-k="close">Cancel</button></div>
      <div class="scan-foot"><p role="status">Starting the camera…</p>
        <form><input inputmode="numeric" autocomplete="off" placeholder="Or type the number" aria-label="Barcode number"><button>Look up</button></form>
        <label class="scan-photo">Use a photo<input type="file" accept="image/*"></label></div>`;
    document.body.append(el);
    const video = el.querySelector("video"), say = (t) => { el.querySelector("p").textContent = t; };
    let stream = null, done = false, last = "";
    const stop = () => stream && stream.getTracks().forEach((t) => t.stop());
    const finish = (code) => { if (done) return; done = true; stop(); document.removeEventListener("visibilitychange", away); el.remove(); resolve(code); };
    const away = () => { if (document.hidden) finish(null); }; // iOS stops the camera when the app is left
    document.addEventListener("visibilitychange", away);

    el.addEventListener("click", (e) => { if (e.target.closest("[data-k=close]")) finish(null); });
    el.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const c = barcode(e.target.querySelector("input").value);
      if (c) finish(c); else say("That isn't a full barcode number. Check the digits under the bars.");
    });
    el.querySelector("[type=file]").addEventListener("change", async (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      if (!f) return;
      say("Reading the photo…");
      try {
        const im = await createImageBitmap(f), c = await read(pixels(im, 0, 0, im.width, im.height, 2000));
        if (c) finish(c); else say("No barcode found in that photo.");
      } catch { say("That photo couldn't be read."); }
    });

    async function look() {
      if (done) return;
      const w = video.videoWidth, h = video.videoHeight;
      if (w && !video.paused) {
        try {
          const c = await read(pixels(video, w * 0.05, h * 0.25, w * 0.9, h * 0.5, 1400));
          // the same number twice in a row: one blurred frame can pass the check digit
          if (c && c === last) { finish(c); return; }
          last = c;
        } catch { say("The scanner couldn't start. Type the number instead."); return; }
      }
      setTimeout(look, last ? 30 : 120);
    }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
        if (done) { stop(); return; }
        video.srcObject = stream;
        await video.play().catch(() => {});
        say("Hold the pack about 20 cm away, with the barcode in the frame.");
        await ready();
        look();
      } catch (e) {
        if (done) return;
        say(e && e.name === "NotAllowedError" ? "The camera isn't allowed for this app. Type the number or use a photo." : "The camera couldn't start. Type the number or use a photo.");
      }
    })();
  });
}
