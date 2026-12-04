/* Navigation and top-level rendering. The sidebar markup is in index.html; this file only
   decides which items show, which is active, and which page to mount. */
const NAV_TABS = ["Dashboard", "New Request", "Pending Requests", "Tickets", "Usage", "Analytics", "System Settings", "User Management", "UAT Feedback", "Account"];

/* Small inline icon for JS-built fragments (the sprite is in index.html). */
const ico = (k) => `<svg class="ico" aria-hidden="true"><use href="#i-${k}"/></svg>`;

ACTIONS.toggleNav = () => {
  const open = !document.body.classList.contains("navopen");
  document.body.classList.toggle("navopen", open);
  $("menuBtn")?.setAttribute("aria-expanded", String(open));
};
function closeNav() {
  document.body.classList.remove("navopen");
  $("menuBtn")?.setAttribute("aria-expanded", "false");
}
ACTIONS.closeNav = closeNav;
document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") closeNav();
});

function go(t) {
  if (!currentUser()) return render();
  if (!canAccessPage(t)) return toast("Access denied: your role does not permit this page.", true);
  tab = t;
  render();
  $("main").focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}
ACTIONS.go = (el) => go(el.dataset.page);
ACTIONS.setting = (el) => {
  if (!canAccessSetting(el.dataset.setting)) return;
  setting = el.dataset.setting;
  render();
};
ACTIONS.goSetting = (el) => {
  if (!canAccessSetting(el.dataset.setting)) return;
  setting = el.dataset.setting;
  go("System Settings");
};
ACTIONS.closeEditor = (el) => ($(el.dataset.target).innerHTML = "");

function renderUserBar() {
  const u = currentUser();
  $("userbar").hidden = !u;
  $("notifWrap").hidden = !u;
  closeMenus();
  if (u) {
    $("userName").textContent = u.name;
    $("userRole").textContent = ROLE_LABELS[u.role] || u.role;
    $("userAvatar").textContent = $("pmAvatar").textContent = initials(u.name);
    $("pmName").textContent = u.name;
    $("pmEmail").textContent = u.email || "";
    $("pmRole").textContent = ROLE_LABELS[u.role] || u.role;
    $("pmDep").textContent = [u.dep, u.position].filter(Boolean).join(" · ") || "—";
    $("pmTickets").textContent = can("ticket.view.all") ? "All requests" : "My requests";
    applyPerms($("profileMenu"));
  }
  renderNotifications();
}

function setBadge(id, n, title) {
  const b = $(id);
  if (!b) return;
  b.hidden = !n;
  b.textContent = n > 99 ? "99+" : String(n);
  b.title = title;
}

function renderNav(user) {
  const nav = $("nav");
  $("navRole").textContent = ROLE_LABELS[user.role] || user.role;
  $("navName").textContent = user.name;
  $("navTickets").textContent = can("ticket.view.all") ? "All Requests" : "My Requests";
  applyPerms(nav);
  setBadge("navTicketsBadge", ticketBadgeCount(), can("ticket.manage") ? "Requests that need your action" : "Requests waiting for your reply");
  setBadge("navPendingBadge", can("ticket.claim") ? pendingQueue().length : 0, "Requests waiting to be claimed");
  setBadge("navUsersBadge", can("users.manage") ? S.users.filter((u) => u.approval === "pending").length : 0, "Sign-ups waiting for approval");
  nav.querySelectorAll(".navlink").forEach((b) => {
    const on = b.dataset.page === tab;
    b.classList.toggle("active", on);
    on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  });
  nav.querySelectorAll(".nav-group").forEach((g) => {
    g.hidden = ![...g.querySelectorAll(".navlink")].some((b) => !b.hidden);
  });
}

function render() {
  renderUserBar();
  const user = currentUser();
  document.body.classList.toggle("signed-in", !!user);
  closeNav();
  if (!user) {
    document.title = "Sign in | LeadsDesk";
    loginPage();
    return;
  }
  /* A page that is no longer permitted (e.g. role changed) falls back to the first allowed one. */
  if (!canAccessPage(tab)) tab = NAV_TABS.find(canAccessPage) || "Dashboard";
  renderNav(user);
  document.title = `${tab} | LeadsDesk`;
  const views = {
    Dashboard: dashboard,
    "New Request": newRequest,
    "Pending Requests": pendingRequests,
    Tickets: tickets,
    Usage: usagePage,
    Analytics: analytics,
    "System Settings": settings,
    "User Management": userManagement,
    "UAT Feedback": feedback,
    Account: account,
  };
  views[tab]();
}
