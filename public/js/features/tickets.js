/* Tickets: list, detail, status transitions, holds, revisions, triage.
   The server decides what is allowed; this file renders the result and sends the actions.
     view     owner (Requestor) or everyone (Employee / Administrator)
     manage   Employee and Administrator: validate, update, transition, triage, close
              (this includes requests from executives, e.g. an IT Executive or Sales Executive)
     reassign Administrator only
     attach   owner or staff, while the request is open
     respond  owner only, while the request is in Revision */

/* The only way to resolve the open ticket: returns it only if the user may view it. */
function selectedTicket() {
  const t = S.tickets.find((t) => t.id === selected);
  return t && canTicket("view", t) ? t : undefined;
}

/* Workflow: which statuses a ticket may move to from its current status (mirrors the server). */
function allowedNext(t) {
  /* Employees process a request and send it For Approval; only the Marketing Supervisor (or an Administrator) approves and closes it. */
  const next = (
    {
      "Pending Validation": ["In Progress"],
      "In Progress": ["On Hold", "Revision", "For Approval"],
      "On Hold": [t.beforeHold || "In Progress"],
      Revision: ["In Progress", "On Hold", "For Approval"],
      "For Approval": ["Revision", "On Hold", "Closed"],
      Closed: [],
    }[t.status] || []
  );
  return can("ticket.approve") ? next : next.filter((s) => s !== "Closed");
}
const needsTriage = (t) => (t.material.note || "").includes("triage");

/* Claiming: a new request waits in Pending Requests (unclaimed) until a Marketing employee claims it.
   After that only the claimer (or a supervisor / administrator) works on it. The server enforces this too. */
const isMine = (t) => !!t.claimedBy && t.claimedBy === currentUser()?.id;
const isUnclaimed = (t) => t.status === "Pending Validation" && !t.claimedBy;
const slaIsTbd = (t) => (t.material.days ?? null) === null && !t.target;
function canProcess(t) {
  if (!canTicket("manage", t)) return false;
  if (!t.claimedBy) return t.status !== "Pending Validation"; /* older requests that were never claimed stay open to staff */
  return isMine(t) || can("ticket.takeover");
}

/* What staff still have to do / what a requester still has to answer. */
const needsAction = (t) =>
  canProcess(t) && (t.status === "Pending Validation" || (t.status === "For Approval" && can("ticket.approve")) || (t.status === "Revision" && !!t.responded));
const needsResponse = (t) => canTicket("respond", t) && !t.responded;
const byOldest = (a, b) => new Date(a.created) - new Date(b.created);
const actionQueue = () => visibleTickets().filter(needsAction).sort(byOldest);
function ticketBadgeCount() {
  if (can("ticket.manage")) return actionQueue().length;
  return ownTickets().filter(needsResponse).length;
}

/* ---------- list ---------- */
function tickets() {
  if (!canAccessPage("Tickets")) return showDenied("Tickets");
  const open = selectedTicket();
  if (open) return mount(ticketDetail(open));

  const scopeAll = can("ticket.view.all"),
    staff = can("ticket.manage"),
    f = ticketFilter,
    page = T("tickets");
  page.getElementById("ticketsTitle").textContent = scopeAll ? "All requests" : "My requests";
  page.getElementById("ticketsSub").textContent = staff
    ? "Open a request to validate it, update its status or close it."
    : scopeAll
      ? "Everything submitted to Marketing."
      : "Follow each of your requests from submission to completion.";
  const depSel = page.getElementById("tdep");
  S.departments.forEach((d) => depSel.append(new Option(d, d)));
  page.getElementById("tdepWrap").hidden = !scopeAll;
  depSel.value = f.dep;
  page.getElementById("texecWrap").hidden = !scopeAll;
  page.getElementById("tq").value = f.q;
  page.getElementById("trush").value = f.rush ? "1" : "";
  page.getElementById("tover").value = f.overdue ? "1" : "";
  page.getElementById("texec").value = f.exec ? "1" : "";
  page.getElementById("tsort").value = f.sort || "recent";
  mount(page);
  renderTicketChips();
  renderTicketRows();
}

function ticketMatches(t, skipStatus = false) {
  const f = ticketFilter,
    q = f.q.trim().toLowerCase();
  if (!skipStatus && f.status) {
    if (f.status === "__action") {
      if (!needsAction(t)) return false;
    } else if (f.status === "__mine") {
      if (!isOwner(currentUser(), t)) return false;
    } else if (f.status === "__claimed") {
      if (!isMine(t)) return false;
    } else if (t.status !== f.status) return false;
  }
  if (f.dep && t.dep !== f.dep) return false;
  if (f.rush && !t.rush) return false;
  if (f.overdue && !isOverdue(t)) return false;
  if (f.exec && !isExecutive(t)) return false;
  if (!q) return true;
  return [t.id, t.subject, t.person, t.dep, t.position, t.material.name, t.material.category, t.status].join(" ").toLowerCase().includes(q);
}

/* Status filter: one dropdown (with live counts) instead of a row of chips. */
function renderTicketChips() {
  const sel = $("tstatus");
  if (!sel) return;
  const base = visibleTickets().filter((t) => ticketMatches(t, true)),
    count = (fn) => base.filter(fn).length,
    views = [["", `All requests (${base.length})`]];
  if (can("ticket.manage")) views.push(["__action", `Needs action (${count(needsAction)})`]);
  if (can("ticket.claim")) views.push(["__claimed", `Claimed by me (${count(isMine)})`]);
  if (can("ticket.view.all") && can("ticket.create")) views.push(["__mine", `My submissions (${count((t) => isOwner(currentUser(), t))})`]);
  const group = (label, items) => {
    const g = document.createElement("optgroup");
    g.label = label;
    items.forEach(([v, l]) => g.append(new Option(l, v)));
    return g;
  };
  sel.replaceChildren(...views.slice(0, 1).map(([v, l]) => new Option(l, v)));
  if (views.length > 1) sel.append(group("Quick views", views.slice(1)));
  sel.append(group("Status", STATUSES.map((s) => [s, `${s} (${count((t) => t.status === s)})`])));
  sel.value = ticketFilter.status || "";
  if (sel.value !== (ticketFilter.status || "")) ticketFilter.status = ""; /* a view this user cannot use */
  const f = ticketFilter,
    active = !!(f.status || f.dep || f.rush || f.overdue || f.exec || (f.q || "").trim());
  const clear = $("tclear");
  if (clear) clear.hidden = !active;
  document.querySelectorAll(".filter-row .fsel select").forEach((x) => x.classList.toggle("on", !!x.value && x.id !== "tsort"));
}

const TICKET_PAGE_SIZE = 15;
const TICKET_SORTS = {
  recent: byRecent,
  oldest: byOldest,
  title: (a, b) => a.subject.localeCompare(b.subject),
  status: (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || byRecent(a, b),
  requester: (a, b) => a.person.localeCompare(b.person) || byRecent(a, b),
};

function renderTicketRows() {
  const box = $("ticketRows");
  if (!box) return;
  const all = visibleTickets(),
    sorter = ticketFilter.status === "__action" && ticketFilter.sort === "recent" ? byOldest : TICKET_SORTS[ticketFilter.sort] || byRecent,
    list = all.filter((t) => ticketMatches(t)).sort(sorter),
    pages = Math.max(1, Math.ceil(list.length / TICKET_PAGE_SIZE));
  ticketFilter.page = Math.min(Math.max(1, ticketFilter.page || 1), pages);
  const from = (ticketFilter.page - 1) * TICKET_PAGE_SIZE;
  box.innerHTML = list.slice(from, from + TICKET_PAGE_SIZE).map((t) => reqRow(t, { person: can("ticket.view.all") })).join("");
  $("tcount").textContent = list.length === all.length ? `${all.length} request${all.length === 1 ? "" : "s"}` : `Showing ${list.length} of ${all.length}`;
  const pager = $("tpager");
  pager.hidden = pages < 2;
  pager.innerHTML = `<button type="button" class="alt sm" data-action="ticketPage" data-dir="-1" ${ticketFilter.page <= 1 ? "disabled" : ""}>Previous</button><span class="muted">Page ${ticketFilter.page} of ${pages}</span><button type="button" class="alt sm" data-action="ticketPage" data-dir="1" ${ticketFilter.page >= pages ? "disabled" : ""}>Next</button>`;
  const empty = $("tempty");
  empty.hidden = list.length > 0;
  empty.textContent = all.length ? "No requests match these filters." : can("ticket.create") ? "No requests yet. Use “New request” to create the first one." : "No requests yet.";
}

ACTIONS.ticketPage = (el) => {
  ticketFilter.page += Number(el.dataset.dir);
  renderTicketRows();
  $("ticketRows").scrollIntoView({ behavior: "smooth", block: "start" });
};

ACTIONS.ticketClear = () => {
  ticketFilter = { q: "", status: "", dep: "", rush: false, overdue: false, exec: false, sort: ticketFilter.sort || "recent", page: 1 };
  $("tq").value = "";
  ["tdep", "trush", "tover", "texec"].forEach((id) => ($(id).value = ""));
  renderTicketChips();
  renderTicketRows();
};
INPUTS.ticketFilter = CHANGES.ticketFilter = () => {
  if (!$("ticketRows")) return;
  ticketFilter = {
    q: $("tq")?.value || "",
    status: $("tstatus")?.value || "",
    dep: $("tdep")?.value || "",
    rush: !!$("trush")?.value,
    overdue: !!$("tover")?.value,
    exec: !!$("texec")?.value,
    sort: $("tsort")?.value || "recent",
    page: 1,
  };
  renderTicketChips();
  renderTicketRows();
};

ACTIONS.viewRequest = (el) => {
  const t = S.tickets.find((x) => x.id === el.dataset.id);
  if (!t || !canTicket("view", t)) return;
  selected = t.id;
  go("Tickets");
};
ACTIONS.backToList = () => {
  selected = null;
  render();
  window.scrollTo({ top: 0 });
  $("main").focus({ preventScroll: true });
};
/* Staff queue: jump to the oldest request that needs action (skipping the one that is open). */
ACTIONS.nextAction = () => {
  const next = actionQueue().find((t) => t.id !== selected);
  if (!next) return toast("Nothing else needs action. Nice work!");
  selected = next.id;
  go("Tickets");
};
/* Opens the request list with only the overdue requests (used from the dashboards). */
ACTIONS.showOverdue = () => {
  ticketFilter = { q: "", status: "", dep: "", rush: false, overdue: true, exec: false, sort: "recent", page: 1 };
  selected = null;
  go("Tickets");
};
ACTIONS.showActionList = () => {
  ticketFilter = { q: "", status: "__action", dep: "", rush: false, overdue: false, exec: false };
  selected = null;
  go("Tickets");
};

/* ---------- detail ---------- */
const NEXT_LABEL = {
  "In Progress": "In Progress — start or continue the work",
  "For Approval": "For Approval — the work is done",
  Closed: "Closed — approved and complete",
  Revision: "Revision — return to the requester (pauses the SLA clock)",
  "On Hold": "On Hold — pause the SLA clock for a set time",
};
const NEXT_ORDER = ["In Progress", "For Approval", "Closed", "Revision", "On Hold"];

function processHint(t) {
  switch (t.status) {
    case "Pending Validation":
      return "Check that the information is complete, then move it to In Progress. The SLA clock has been running since the request was submitted.";
    case "In Progress":
      return "Work is underway. Put it On Hold if you are waiting on someone, ask for a Revision, or send it For Approval when the work is done.";
    case "On Hold": {
      const h = t.holds[t.holds.length - 1];
      return h && h.until
        ? `The SLA clock is paused until ${fmt(h.until)} (${h.days} working day${h.days === 1 ? "" : "s"}). After that the SLA days continue by themselves and the request goes back to ${t.beforeHold || "In Progress"}, where you can put it on hold again. You can also resume the work earlier.`
        : "The SLA clock is paused. Resume the work when what you were waiting for is available.";
    }
    case "Revision":
      return t.responded
        ? "The requester has responded and the SLA clock is running again. Read their reply in the activity history, then continue the work."
        : "The SLA clock is paused while the requester works on the revision. If you continue the work or send it For Approval, the clock starts again.";
    case "For Approval":
      return can("ticket.approve")
        ? "Waiting for sign-off. Close it with the named approver, or send it back for a Revision."
        : "Waiting for the Marketing Supervisor or an Administrator to approve and close it. You can still send it back for a Revision or put it On Hold.";
    default:
      return "This request is closed. No further action is needed.";
  }
}

function ticketDetail(t) {
  const d = T("ticket-detail"),
    staff = canTicket("manage", t),
    manage = canProcess(t),
    claimable = can("ticket.claim") && isUnclaimed(t),
    attach = canTicket("attach", t),
    respond = canTicket("respond", t),
    user = currentUser(),
    allowed = allowedNext(t).sort((a, b) => NEXT_ORDER.indexOf(a) - NEXT_ORDER.indexOf(b)),
    editable = manage && t.status === "Pending Validation";

  fill(d, {
    id: t.id,
    subject: t.subject,
    backLabel: can("ticket.view.all") ? "all requests" : "my requests",
    materialLine: `${t.material.category} / ${t.material.name}${t.material.note ? " • " + t.material.note : ""}`,
    status: t.status,
    target: t.target ? `${t.target} working days` : t.material.days == null ? TBD_SLA : "Pending agreed target",
    claimedBy: t.claimedByName || (isUnclaimed(t) ? "Not claimed yet" : "—"),
    claimedByName: t.claimedByName || "",
    deadline: due(t),
    revisions: `${t.revision} of ${t.policy.revisions} used`,
    requester: t.person,
    requesterSub: `${t.dep}${t.position ? " · " + t.position : ""}`,
    submitted: fmt(t.created),
    attachments: attachmentSummary(t),
    processHint: processHint(t),
  });
  setHTML(
    d,
    "badges",
    statusPill(t.status) +
      (isExecutive(t) ? `<span class="tag exec" title="${e(t.position)}">Executive</span>` : "") +
      (t.rush ? '<span class="tag rush">Rush</span>' : "") +
      (isOverdue(t) ? '<span class="tag late">Overdue</span>' : "") +
      (manage && needsAction(t) ? '<span class="tag act">Needs action</span>' : ""),
  );
  setHTML(d, "reference", /^https?:\/\//i.test(t.url) ? `<a href="${e(t.url)}" target="_blank" rel="noopener noreferrer">${e(t.url)}</a>` : "None");
  show(d, "readonly", !staff);
  show(d, "claimedElsewhere", staff && !manage && !!t.claimedBy);
  show(d, "claim", claimable);
  show(d, "claimSla", claimable && slaIsTbd(t));
  show(d, "saveAnswers", editable);
  show(d, "manage", manage);
  show(d, "attach", attach);
  show(d, "respond", respond);
  show(d, "reassign", canTicket("reassign", t));
  show(d, "nextBtn", manage && actionQueue().some((x) => x.id !== t.id));

  t.material.fields.forEach((f, i) => {
    const item = T("field-input"),
      input = item.querySelector("input"),
      label = item.querySelector("label");
    input.id = "a" + i;
    input.value = t.answers[i] ?? "";
    input.disabled = !editable;
    label.htmlFor = input.id;
    label.textContent = f.label + (f.required ? " *" : "");
    d.getElementById("answerGrid").append(item);
  });
  if (!t.material.fields.length) d.getElementById("answerGrid").innerHTML = '<p class="muted">This material has no extra information fields.</p>';

  if (manage) {
    show(d, "agreedWrap", t.status === "Pending Validation" && !t.target);
    show(d, "triage", needsTriage(t) && !t.triaged && t.status === "In Progress");
    show(d, "transitionForm", allowed.length > 0);
    fillSelect(
      d.getElementById("next"),
      allowed.map((s) => ({ value: s, label: t.status === "On Hold" ? `Resume — back to ${s}` : NEXT_LABEL[s] || s })),
    );
    fillSelect(d.getElementById("reason"), S.reasons);
    d.getElementById("actor").value = user.name;
    syncTransitionExtra(d);
  }
  if (canTicket("reassign", t)) {
    const owners = [{ value: "", label: "Unassigned" }].concat(
      S.users
        .filter((u) => (u.active && u.approval === "approved") || u.id === t.ownerId)
        .map((u) => ({ value: u.id, label: `${u.name} (${ROLE_LABELS[u.role] || u.role})` })),
    );
    fillSelect(d.getElementById("owner"), owners, t.ownerId ?? "");
  }

  const hist = d.getElementById("history");
  t.history
    .slice()
    .reverse()
    .forEach((h) => {
      const item = T("history-item");
      const files = h.attachments && h.attachments.length ? h.attachments.join(", ") : "";
      fill(item, { status: h.status, when: fmt(h.at), actor: h.actor || t.person, comment: h.comment, files });
      show(item, "files", !!files);
      hist.append(item);
    });
  /* Every account that can open the request sees these once it is closed. */
  if (t.status === "Closed" && t.closed) {
    fill(d, { timeReported: militaryTime(t.created), timeResolved: militaryTime(t.closed), totalDuration: totalDuration(t.created, t.closed) });
    ["reported", "resolved", "duration"].forEach((n) => show(d, n, true));
  }
  return d;
}

/* Closed request overview: when it was reported and resolved (24-hour clock) and how long it took in total. */
const militaryTime = (x) =>
  new Date(x).toLocaleString("en-PH", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function totalDuration(from, to) {
  const min = Math.max(0, Math.floor((new Date(to) - new Date(from)) / 60000)),
    d = Math.floor(min / 1440),
    h = Math.floor((min % 1440) / 60);
  return `${d ? d + "d " : ""}${String(h).padStart(2, "0")}h ${String(min % 60).padStart(2, "0")}m`;
}
/* Shows the extra inputs that depend on the chosen next status. `root` is the page or the fragment. */
function syncTransitionExtra(root = document) {
  const n = root.getElementById("next")?.value;
  if (!root.getElementById("holdExtra")) return;
  root.getElementById("holdExtra").hidden = n !== "On Hold";
  root.getElementById("closeExtra").hidden = n !== "Closed";
  root.getElementById("approver").required = n === "Closed";
  root.getElementById("holdDays").required = n === "On Hold";
}
CHANGES.transitionExtra = () => syncTransitionExtra();

/* After the server answers: store the updated ticket and redraw. */
function applyTicket(r, message) {
  upsertTicket(r.ticket);
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (message) toast(message);
}

SUBMITS.saveAnswers = async () => {
  const t = selectedTicket();
  if (!t || !canTicket("manage", t) || t.status !== "Pending Validation") return;
  const r = await PUT(`/tickets/${t.id}/answers`, { answers: t.material.fields.map((_, i) => $("a" + i).value) });
  applyTicket(r, "Information saved");
};

SUBMITS.transition = async () => {
  const t = selectedTicket();
  if (!t || !authorize("ticket.manage")) return;
  const next = $("next").value;
  if (next === "Closed" && !confirm(`Close ${t.id}? A closed request cannot be reopened.`)) return;
  const r = await POST(`/tickets/${t.id}/transition`, {
    next,
    comment: $("comment").value.trim(),
    agreed: $("agreed")?.value || null,
    reason: $("reason")?.value,
    holdDays: next === "On Hold" ? $("holdDays")?.value : undefined,
    detail: $("reasonDetail")?.value.trim(),
    approver: $("approver")?.value.trim(),
  });
  applyTicket(r, `${t.id} is now ${next}`);
};

ACTIONS.triage = async () => {
  const t = selectedTicket();
  if (!t || !authorize("ticket.manage")) return;
  const r = await POST(`/tickets/${t.id}/triage`, {
    production: $("production").value,
    comment: $("triageComment").value.trim(),
  });
  applyTicket(r, "Triage recorded");
};

SUBMITS.addAttachments = async () => {
  const t = selectedTicket();
  if (!t || !canTicket("attach", t)) return;
  const names = attachmentNames($("addfiles"));
  if (!names.length) return toast("Select at least one file", true);
  applyTicket(await POST(`/tickets/${t.id}/attachments`, { attachments: names }), "Attachments added");
};

/* Requestor: reply to a revision request on their own ticket. Does not change the status;
   staff move the request forward after reading the response. */
SUBMITS.respond = async () => {
  const t = selectedTicket();
  if (!t || !canTicket("respond", t)) return;
  const r = await POST(`/tickets/${t.id}/respond`, {
    comment: $("revresp").value.trim(),
    attachments: attachmentNames($("revfiles")),
  });
  applyTicket(r, "Response sent");
};

SUBMITS.reassignOwner = async () => {
  const t = selectedTicket();
  if (!t || !authorize("ticket.reassign")) return;
  const r = await PUT(`/tickets/${t.id}/owner`, { ownerId: $("owner").value || null });
  applyTicket(r, "Owner reassigned");
};

/* Claim from the request page. When the catalog SLA is "TBD – Pending Marketing Confirmation" the estimate is mandatory. */
async function claimTicket(t, days) {
  const body = {};
  if (slaIsTbd(t)) {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 365) {
      toast("Enter the estimated SLA days (a whole number from 1 to 365) before claiming this request", true);
      return false;
    }
    body.days = n;
  }
  try {
    upsertTicket((await POST(`/tickets/${t.id}/claim`, body)).ticket);
  } catch (ex) {
    if (ex.status === 409) await reload(); /* someone else got it first: refresh the queue */
    throw ex;
  }
  return true;
}

SUBMITS.claimTicket = async () => {
  const t = selectedTicket();
  if (!t || !authorize("ticket.claim")) return;
  if (!(await claimTicket(t, $("claimDays")?.value))) return;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
  toast(`${t.id} is now yours. Validate it to start work. The SLA clock has been running since it was submitted.`);
};
