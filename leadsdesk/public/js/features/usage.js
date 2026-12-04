/* Rush & revision usage: every account sees how many rush requests and revisions its department has used,
   and which requests used them. Data comes from GET /usage (the server limits it to the user's own department;
   staff who can see all requests may switch department). */
let usageFilter = { all: false, month: "", dep: "" },
  usageToken = 0;

const usageIdCell = (t) => {
  const open = S.tickets.some((x) => x.id === t.id && canTicket("view", x)); /* a requestor may not open a colleague's request */
  return `${open ? `<button type="button" class="idlink" data-action="viewRequest" data-id="${e(t.id)}">${e(t.id)}</button>` : `<b>${e(t.id)}</b>`} <span class="rq-subject">${e(t.subject)}</span><div class="muted small">${e(t.category)} · ${e(t.material)}</div>`;
};

function usageTable(rows, extraHead, extraCell) {
  if (!rows.length) return "";
  return `<div class="table"><table><thead><tr><th>Request</th><th>Requested by</th><th>Status</th><th>Submitted</th><th>${e(extraHead)}</th></tr></thead><tbody>${rows
    .map(
      (t) =>
        `<tr><td>${usageIdCell(t)}</td><td>${e(t.person)}${t.position ? `<div class="muted small">${e(t.position)}</div>` : ""}</td><td>${statusPill(t.status)}</td><td>${e(shortDate(t.created))}</td><td>${extraCell(t)}</td></tr>`,
    )
    .join("")}</tbody></table></div>`;
}

function usagePage() {
  if (!canAccessPage("Usage")) return showDenied("Rush & Revisions");
  const page = T("usage"),
    wide = can("ticket.view.all");
  usageFilter = { all: false, month: month(now()), dep: currentUser().dep };
  page.getElementById("usageMonth").value = usageFilter.month;
  const sel = page.getElementById("usageDep");
  sel.hidden = !wide;
  if (wide) fillSelect(sel, [...new Set([currentUser().dep, ...S.departments])], usageFilter.dep);
  mount(page);
  loadUsage();
}

async function loadUsage() {
  const token = ++usageToken,
    f = usageFilter;
  const q = new URLSearchParams({ month: f.all ? "all" : f.month || month(now()) });
  if (can("ticket.view.all") && f.dep) q.set("dep", f.dep);
  let d;
  try {
    d = await GET("/usage?" + q);
  } catch (ex) {
    if (token === usageToken && ex.status !== 401) toast(ex.message, true);
    return;
  }
  if (token !== usageToken || !$("usageStats")) return; /* a newer request or another page took over */
  renderUsage(d);
}

function renderUsage(d) {
  const all = d.month === "all",
    when = all ? "all time" : new Date(d.month + "-01T12:00:00").toLocaleString("en-PH", { month: "long", year: "numeric" }),
    rush = d.items.filter((t) => t.rush),
    rev = d.items.filter((t) => t.revision > 0),
    left = Math.max(0, d.rushLimit - d.rushUsed);
  $("usageSub").textContent = `${d.dep} department · ${when}. See how many rush requests and revisions your department has used, and which requests used them.`;
  $("usageStats").innerHTML = statCards(
    [
      ["Rush requests used", all ? String(d.rushUsed) : `${d.rushUsed} / ${d.rushLimit}`, all ? "Across all months" : `${left} left this month`, !all && left === 0 ? "bad" : ""],
      ["Requests with revisions", String(d.revisionTickets), `Each request includes up to ${d.revisionLimit} revisions`],
      ["Revisions used", String(d.revisionTotal), "Total across those requests"],
    ],
    "",
  );
  $("usageRushNote").textContent = all ? "" : `The monthly rush limit is ${d.rushLimit} per department, counted by the month the request was submitted.`;
  $("usageRush").innerHTML = rush.length
    ? usageTable(rush, "Rush", () => '<span class="tag rush">Rush</span>')
    : emptyState(`No rush requests used for ${when}.`);
  $("usageRevNote").textContent = "";
  $("usageRev").innerHTML = rev.length
    ? usageTable(rev, "Revisions used", (t) => `${t.revision} of ${t.revisionLimit}`)
    : emptyState(`No revisions used for ${when}.`);
}

CHANGES.usageFilter = () => {
  if (!$("usageStats")) return;
  usageFilter = {
    all: !!$("usageAll").checked,
    month: $("usageMonth").value || month(now()),
    dep: $("usageDep").hidden ? currentUser().dep : $("usageDep").value,
  };
  $("usageMonth").disabled = usageFilter.all;
  loadUsage();
};
