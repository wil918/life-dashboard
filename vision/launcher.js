// Opens the Vision page (lifestyle, reel media, goals) over the homepage, like Explore: the 3D room stops
// rendering while it is open ("dash:viewer") and the frame is removed on close. Its "Window" link or Esc
// closes it. The page can ask to play the reel ({type: "vision:play"}).
(function () {
  let box = null;
  function open(hash) {
    if (box) return;
    box = document.createElement("div");
    box.className = "vision-overlay";
    box.style.cssText = "position:fixed;inset:0;z-index:60;background:#e8e6e0";
    const f = document.createElement("iframe");
    f.src = "vision/index.html" + (hash || "");
    f.title = "Vision";
    f.style.cssText = "border:0;width:100%;height:100%;display:block";
    box.append(f);
    document.body.append(box);
    document.getElementById("home")?.setAttribute("inert", "");
    document.dispatchEvent(new CustomEvent("dash:viewer", { detail: { open: true } }));
    f.addEventListener("load", () => f.contentWindow?.focus());
  }
  function close() {
    if (!box) return;
    box.remove(); box = null;
    document.getElementById("home")?.removeAttribute("inert");
    document.dispatchEvent(new CustomEvent("dash:viewer", { detail: { open: false } }));
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[data-vision]");
    if (!a) return;
    e.preventDefault(); open(a.hash);
  });
  addEventListener("message", (e) => {
    if (!box || e.origin !== location.origin || !e.data) return;
    if (e.data.type === "dash:home") close();
    if (e.data.type === "vision:play") { close(); window.VisionReel?.play("day", { manual: true }); }
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box) close(); });
  window.VisionLauncher = { open, close };
})();
