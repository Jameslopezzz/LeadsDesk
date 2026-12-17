/* Client state. All business data lives in MySQL and is served by the PHP API; `S` is only a
   read cache of what the server returned for the signed-in user, refreshed after every change. */
const ROLE_LABELS = {}; /* filled from the server: { requestor: "Requestor", ... } */

const blankState = () => ({
  user: null,
  csrf: "",
  perms: [],
  categories: [],
  departments: [],
  reasons: [],
  days: [1, 2, 3, 4, 5],
  holidays: [],
  rush: 2,
  revisions: 2,
  now: null,
  catalog: [],
  tickets: [],
  users: [],
  audit: [],
  activity: null,
  feedback: [],
  feedbackHistory: [],
  slaStaff: [],
  roleMatrix: {},
  registry: {},
});
let S = blankState();

/* View state (which page is open, filters). Not persisted. */
let tab = "Dashboard",
  selected = null,
  setting = "Policies",
  dashView = null,
  ticketFilter = { q: "", status: "", dep: "", rush: false, overdue: false, exec: false, sort: "recent", page: 1 };

function applyBootstrap(d) {
  S = { ...blankState(), ...d };
  Object.assign(ROLE_LABELS, d.roleLabels || {});
}

/* Replace or add one ticket returned by the server. */
function upsertTicket(t) {
  const i = S.tickets.findIndex((x) => x.id === t.id);
  if (i >= 0) S.tickets[i] = t;
  else S.tickets.unshift(t);
}
