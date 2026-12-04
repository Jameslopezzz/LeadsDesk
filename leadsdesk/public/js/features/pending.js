/* Pending Requests: every new request waits here, unclaimed, until a Marketing employee claims it.
   Visible to everyone with the ticket.claim permission (Employees, Supervisors, Administrators). */
const pendingQueue = () => visibleTickets().filter(isUnclaimed).sort(byOldest);

function pendingRequests() {
  if (!canAccessPage("Pending Requests")) return showDenied("Pending Requests");
  const page = T("pending"),
    sel = page.getElementById("pdep");
  [...new Set([...S.departments, ...pendingQueue().map((t) => t.dep)])].forEach((d) => sel.append(new Option(d, d)));
  mount(page);
  renderPendingRows();
}

function renderPendingRows() {
  const box = $("pendingRows");
  if (!box) return;
  const q = ($("pq")?.value || "").trim().toLowerCase(),
    dep = $("pdep")?.value || "",
    overdueOnly = !!$("pover")?.checked,
    all = pendingQueue(),
    list = all.filter(
      (t) =>
        (!dep || t.dep === dep) &&
        (!overdueOnly || isOverdue(t)) &&
        (!q || [t.id, t.subject, t.person, t.dep, t.position, t.material.name, t.material.category].join(" ").toLowerCase().includes(q)),
    );
  box.innerHTML = list
    .map((t) => {
      const sla = t.target ? `SLA: ${t.target} working days` : slaIsTbd(t) ? `SLA: ${TBD_SLA}` : "SLA: to be agreed at validation";
      return `<div class="pend">${reqRow(t, { person: true })}<div class="pend-act"><span class="muted small">${e(sla)} · Submitted ${e(shortDate(t.created))}</span><button type="button" data-action="claimRequest" data-id="${e(t.id)}">${slaIsTbd(t) ? "Claim…" : "Claim"}</button></div></div>`;
    })
    .join("");
  $("pcount").textContent = list.length === all.length ? `${all.length} waiting to be claimed` : `Showing ${list.length} of ${all.length}`;
  $("pempty").hidden = list.length > 0;
  $("pempty").textContent = all.length ? "No pending requests match these filters." : "No requests are waiting to be claimed. New submissions will appear here automatically.";
}
INPUTS.pendingFilter = CHANGES.pendingFilter = renderPendingRows;

ACTIONS.claimRequest = async (el) => {
  if (!authorize("ticket.claim")) return;
  const t = S.tickets.find((x) => x.id === el.dataset.id);
  if (!t) return;
  if (slaIsTbd(t)) {
    /* The SLA estimate is required, so open the request where it can be entered. */
    selected = t.id;
    go("Tickets");
    $("claimDays")?.focus();
    return toast("Enter the estimated SLA days to claim this request");
  }
  if (!(await claimTicket(t))) return;
  render();
  toast(`${t.id} claimed. Open it under Requests to validate and start work.`);
};
