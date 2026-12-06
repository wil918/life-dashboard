// Opens the Forge game over the homepage. The 3D room stops rendering while it is
// open (the same "dash:viewer" event a full-screen site uses), and the game's frame
// is removed on close, so nothing of it keeps running in the background.
(function () {
  let box = null;
  function open() {
    if (box) return;
    box = document.createElement("div");
    box.className = "forge-overlay";
    box.style.cssText = "position:fixed;inset:0;z-index:60;background:#e8e6e0";
    const f = document.createElement("iframe");
    f.src = "forge/index.html";
    f.title = "Forge";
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
    const a = e.target.closest && e.target.closest("a[data-forge]");
    if (!a) return;
    e.preventDefault(); open();
  });
  addEventListener("message", (e) => { if (e.origin === location.origin && e.data && e.data.type === "dash:home") close(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box) close(); });
  window.ForgeLauncher = { open, close };
})();
