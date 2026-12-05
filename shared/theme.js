// Include in <head> before paint: applies the saved theme to <html>.
(function () {
  try { document.documentElement.dataset.theme = localStorage.getItem("dash.theme") || "midnight"; }
  catch (e) { document.documentElement.dataset.theme = "midnight"; }
})();
