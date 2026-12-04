/* Theme: light / dark toggle. Initial value is set by the inline script in index.html. */
function currentTheme() {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  const btn = document.getElementById("themeBtn");
  if (btn) {
    btn.setAttribute("aria-label", t === "dark" ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", t === "dark" ? "#0a1f14" : "#006b32");
}
function toggleTheme() {
  const t = currentTheme() === "dark" ? "light" : "dark";
  applyTheme(t);
  try { localStorage.setItem("leadsdesk-theme", t); } catch (e) {}
}
document.addEventListener("DOMContentLoaded", () => applyTheme(currentTheme()));
// Follow the system setting until the user picks a theme manually
if (window.matchMedia) {
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (ev) => {
    let saved = null;
    try { saved = localStorage.getItem("leadsdesk-theme"); } catch (e) {}
    if (!saved) applyTheme(ev.matches ? "dark" : "light");
  });
}
