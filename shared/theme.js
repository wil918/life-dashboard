// Include in <head> before paint: applies the saved theme to <html>.
(function () {
  try { document.documentElement.dataset.theme = localStorage.getItem("dash.theme") || "midnight"; }
  catch (e) { document.documentElement.dataset.theme = "midnight"; }
})();
// Pages drawn on a wall of the 3D homepage (?wall=pinboard|braun) drop their own background.
(function () {
  var m = location.search.match(/[?&]wall=(\w+)/);
  if (m) document.documentElement.dataset.wall = m[1];
})();
