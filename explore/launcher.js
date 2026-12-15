// Opens Explore over the homepage, like Forge: the 3D room stops rendering while it is open
// (the "dash:viewer" event) and the frame is removed on close. Explore's "Window" link, Esc
// inside it, or Esc here closes it.
(function () {
  let box = null;
  function open(hash) {
    if (box) return;
    box = document.createElement("div");
    box.className = "explore-overlay";
    box.style.cssText = "position:fixed;inset:0;z-index:60;background:#ecebe6";
    const f = document.createElement("iframe");
    f.src = "explore/index.html" + (hash || "");
    f.title = "Explore";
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
    const a = e.target.closest && e.target.closest("a[data-explore]");
    if (!a) return;
    e.preventDefault(); open(a.hash);
  });
  addEventListener("message", (e) => { if (box && e.origin === location.origin && e.data && e.data.type === "dash:home") close(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && box) close(); });
  window.ExploreLauncher = { open, close };
})();
