/* Header menus: notification bell and profile dropdown.
   Notifications are derived from the data the server already sends for the signed-in user (requests
   waiting to be claimed, needing action, overdue, awaiting a reply, recent updates, sign-ups to approve).
   Only the "read" marks are remembered, per user, in this browser. */

/* ---------- dropdown open / close ---------- */
const MENUS = { notif: ["bellBtn", "notifMenu"], profile: ["profileBtn", "profileMenu"] };

function closeMenus(except) {
  for (const [k, [btn, menu]] of Object.entries(MENUS)) {
    if (k === except) continue;
    $(menu)?.setAttribute("hidden", "");
    $(btn)?.setAttribute("aria-expanded", "false");
  }
}
ACTIONS.toggleMenu = (el) => {
  const key = el.dataset.menu,
    [btn, menu] = MENUS[key],
    open = $(menu).hidden;
  closeMenus(open ? key : undefined);
  $(menu).hidden = !open;
  $(btn).setAttribute("aria-expanded", String(open));
  if (open) {
    if (key === "notif") renderNotifications();
    $(menu).querySelector("button:not([hidden]):not([disabled])")?.focus({ preventScroll: true });
  }
};
document.addEventListener("click", (ev) => {
  if (!ev.target.closest(".menu-wrap")) closeMenus();
  else if (ev.target.closest(".dropmenu .dm-item")) closeMenus();
});
document.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  const openKey = Object.keys(MENUS).find((k) => !$(MENUS[k][1])?.hidden);
  if (!openKey) return;
  closeMenus();
  $(MENUS[openKey][0])?.focus();
});

/* ---------- profile ---------- */
ACTIONS.changePasswordLink = () => {
  go("Account");
  $("pw-current")?.focus();
};

/* ---------- notifications ---------- */
const NOTIF_MAX = 30,
  NOTIF_RECENT_DAYS = 7;
const notifStoreKey = () => "leadsdesk-notif-read-" + (currentUser()?.id ?? "");
function readSet() {
  try {
    return new Set(JSON.parse(localStorage.getItem(notifStoreKey()) || "[]"));
  } catch {
    return new Set();
  }
}
function saveReadSet(set) {
  try {
    /* keep the list from growing forever: only the newest keys matter */
    localStorage.setItem(notifStoreKey(), JSON.stringify([...set].slice(-400)));
  } catch {}
}

const lastAt = (t) => ((t.history || []).slice(-1)[0] || {}).at || t.created;

function buildNotifications() {
  const u = currentUser(),
    items = [],
    cutoff = +now() - NOTIF_RECENT_DAYS * 86400000,
    seenTicket = new Set();
  if (!u) return items;
  const add = (n) => {
    items.push(n);
  };
  const mine = visibleTickets();

  if (can("ticket.claim"))
    pendingQueue().forEach((t) =>
      add({ key: `claim:${t.id}`, ico: "clock", tone: "info", title: `New request waiting: ${t.id}`, text: `${t.subject} · ${t.person}, ${t.dep}`, at: t.created, ticket: t.id }),
    );
  if (can("ticket.manage"))
    actionQueue()
      .filter((t) => !isUnclaimed(t))
      .forEach((t) =>
        add({
          key: `action:${t.id}:${t.status}:${t.responded || ""}`,
          ico: "check",
          tone: "warn",
          title: t.status === "For Approval" ? `Ready for approval: ${t.id}` : `Requester replied: ${t.id}`,
          text: t.subject,
          at: lastAt(t),
          ticket: t.id,
        }),
      );
  if (can("ticket.manage"))
    mine
      .filter((t) => isOverdue(t) && t.status !== "Closed")
      .forEach((t) => add({ key: `late:${t.id}`, ico: "clock", tone: "danger", title: `Overdue: ${t.id}`, text: `${t.subject} · ${due(t)}`, at: t.created, ticket: t.id }));
  /* Requesters: a reply is needed. */
  ownTickets()
    .filter(needsResponse)
    .forEach((t) => add({ key: `reply:${t.id}:${t.status}`, ico: "send", tone: "warn", title: `Reply needed: ${t.id}`, text: `Marketing asked for changes on “${t.subject}”.`, at: lastAt(t), ticket: t.id }));
  /* Requesters: what happened to my requests recently (status changes made by someone else). */
  ownTickets().forEach((t) => {
    const h = (t.history || []).filter((x) => x.actorId !== u.id && +new Date(x.at) >= cutoff).pop();
    if (!h || seenTicket.has(t.id) || needsResponse(t)) return;
    seenTicket.add(t.id);
    add({ key: `upd:${t.id}:${h.at}`, ico: "ok", tone: "ok", title: `${t.id} is now ${h.status}`, text: h.comment || t.subject, at: h.at, ticket: t.id });
  });
  if (can("users.manage")) {
    const n = S.users.filter((x) => x.approval === "pending").length;
    if (n) add({ key: `signups:${n}`, ico: "user-plus", tone: "info", title: `${n} sign-up${n === 1 ? "" : "s"} waiting for approval`, text: "Review them in User Management.", at: iso(), page: "User Management" });
  }
  return items.sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, NOTIF_MAX);
}

function timeAgo(x) {
  const m = Math.max(0, Math.round((+now() - +new Date(x)) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} day${d === 1 ? "" : "s"} ago` : shortDate(x);
}

let notifItems = [];
function renderNotifications() {
  const list = $("notifList");
  if (!list) return;
  notifItems = buildNotifications();
  const read = readSet(),
    unread = notifItems.filter((n) => !read.has(n.key)).length;
  setBadge("bellBadge", unread, `${unread} unread notification${unread === 1 ? "" : "s"}`);
  $("bellBtn").setAttribute("aria-label", unread ? `Notifications, ${unread} unread` : "Notifications");
  $("notifReadAll").hidden = !unread;
  list.innerHTML = notifItems.length
    ? notifItems
        .map(
          (n, i) =>
            `<button type="button" role="menuitem" class="notif ${read.has(n.key) ? "" : "unread"}" data-action="openNotif" data-i="${i}"><span class="notif-ico ${e(n.tone)}">${ico(n.ico)}</span><span class="notif-body"><b>${e(n.title)}</b><span>${e(n.text)}</span><small>${e(timeAgo(n.at))}</small></span>${read.has(n.key) ? "" : '<i class="dot" aria-hidden="true"></i>'}</button>`,
        )
        .join("")
    : '<p class="notif-empty">You are all caught up.<br /><small>New activity will show up here.</small></p>';
}

ACTIONS.openNotif = (el) => {
  const n = notifItems[Number(el.dataset.i)];
  if (!n) return;
  const read = readSet();
  read.add(n.key);
  saveReadSet(read);
  closeMenus();
  if (n.ticket) {
    selected = n.ticket;
    go("Tickets");
  } else if (n.page) go(n.page);
  renderNotifications();
};
ACTIONS.notifReadAll = () => {
  const read = readSet();
  notifItems.forEach((n) => read.add(n.key));
  saveReadSet(read);
  renderNotifications();
};
