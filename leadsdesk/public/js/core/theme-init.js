/* Runs in <head> before first paint: applies the saved (or system) theme so there is no flash. */
(function () {
  var t = null;
  try { t = localStorage.getItem("leadsdesk-theme"); } catch (e) {}
  if (t !== "light" && t !== "dark")
    t = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
})();
