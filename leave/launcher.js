// Opens the Leaving page over the homepage, like Vision: the 3D room stops rendering while it is
// open ("dash:viewer") and the frame is removed on close. Its "Window" link or Esc closes it.
(function () {
  let box = null;
  function open() {
    if (box) return;
    box = document.createElement("div");
    box.className = "leave-overlay";
    box.style.cssText = "position:fixed;inset:0;z-index:60;background:#e8e6e0";
    const f = document.createElement("iframe");
    f.src = "leave/index.html";
    f.title = "Leaving";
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
    const a = e.target.closest && e.target.closest("a[data-leave]");
    if (!a) return;
    e.preventDefault(); open();
  });
  addEventListener("message", (e) => {
    if (box && e.origin === location.origin && e.data && e.data.type === "dash:home") close();
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box) close(); });
  window.LeaveLauncher = { open, close };
})();
