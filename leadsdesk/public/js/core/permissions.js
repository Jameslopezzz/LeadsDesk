/* Client-side view of access control.
   The server (backend/src/Permissions.php) is the single source of truth and enforces every
   request. The permission list it sends after sign-in is used here ONLY to hide controls and
   give instant feedback; hiding a button is never the security boundary. */
const currentUser = () => S.user;
const can = (perm) => S.perms.includes(perm);
const canAny = (perms) => perms.some(can);

const isOwner = (u, t) => !!u && t.ownerId != null && t.ownerId === u.id;
const TICKET_RULES = {
  view: (u, t) => can("ticket.view.all") || (can("ticket.view.own") && isOwner(u, t)),
  attach: (u, t) =>
    t.status !== "Closed" && (can("ticket.attach.any") || (can("ticket.attach.own") && isOwner(u, t))),
  respond: (u, t) => t.status === "Revision" && can("ticket.respond.own") && isOwner(u, t),
  manage: () => can("ticket.manage"),
  reassign: () => can("ticket.reassign"),
};
function canTicket(action, t) {
  const rule = TICKET_RULES[action],
    u = currentUser();
  return !!(rule && u && t && rule(u, t));
}
const visibleTickets = () => S.tickets.filter((t) => canTicket("view", t));
const ownTickets = () => S.tickets.filter((t) => isOwner(currentUser(), t));

/* Which permissions open a page / settings sub-page (any listed permission opens it). */
const PAGE_ACCESS = {
  Dashboard: ["dashboard.requestor", "dashboard.employee", "dashboard.admin"],
  "New Request": ["ticket.create"],
  "Pending Requests": ["ticket.claim"],
  Tickets: ["ticket.view.own", "ticket.view.all"],
  Usage: ["usage.view"],
  Analytics: ["analytics.view"],
  "System Settings": ["settings.policies", "settings.catalog", "settings.calendar", "settings.lists"],
  "User Management": ["users.manage", "users.view"],
  "UAT Feedback": ["feedback.submit"],
  Account: null /* every signed-in user */,
};
const SETTING_ACCESS = {
  Policies: "settings.policies",
  Catalog: "settings.catalog",
  Calendar: "settings.calendar",
  "Master Lists": "settings.lists",
};
const canAccessPage = (p) => (p in PAGE_ACCESS ? PAGE_ACCESS[p] === null || canAny(PAGE_ACCESS[p]) : false);
const canAccessSetting = (s) => can(SETTING_ACCESS[s] || "");

/* Early UX check; the server answers 403 regardless. */
function authorize(perm) {
  if (can(perm)) return true;
  toast("Access denied: your role does not permit this action.", true);
  return false;
}
