/* Dashboards: one per role, each gated by its own permission (and re-checked by the server,
   which only sends each role the requests it may see). Page layout is in index.html
   (<template id="tpl-dash-*">); this file computes the numbers and fills the slots with
   data-driven fragments (stat cards, request rows, SVG charts). */
const DASH_VIEWS = [
  { key: "admin", perm: "dashboard.admin", label: "Administrator" },
  { key: "employee", perm: "dashboard.employee", label: "Employee" },
  { key: "requestor", perm: "dashboard.requestor", label: "My requests" },
];
const STATUSES = [
  "Pending Validation",
  "In Progress",
  "On Hold",
  "Revision",
  "For Approval",
  "Closed",
];

/* How the workflow statuses roll up into the headline numbers.
   Pending = waiting for validation; In progress = being worked on or waiting on someone
   (including holds, revisions and approval); Completed = closed. */
const STATUS_GROUPS = {
  pending: ["Pending Validation"],
  progress: ["In Progress", "Revision", "For Approval", "On Hold"],
  done: ["Closed"],
};
const STATUS_CLS = {
  "Pending Validation": "pending",
  "In Progress": "progress",
  "On Hold": "hold",
  Revision: "revision",
  "For Approval": "approval",
  Closed: "closed",
};
const DASH_RECENT = 10; /* rows shown in the employee request list before "Show all" */
const AT_RISK_SHARE = 0.25; /* active request with <= 25% of its SLA time left is "at risk" */

/* ---------- shared helpers ---------- */
const inGroup = (t, g) => STATUS_GROUPS[g].includes(t.status);
const groupCount = (list, g) => list.filter((t) => inGroup(t, g)).length;
const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
const byRecent = (a, b) => new Date(b.created) - new Date(a.created);
const shortDate = (x) =>
  x
    ? new Date(x).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" })
    : "—";
const statusPill = (s) =>
  `<span class="status st-${STATUS_CLS[s] || "progress"}">${e(s)}</span>`;

function isOverdue(t) {
  const r = remaining(t);
  return r !== null && r < 0 && t.status !== "Closed" && t.status !== "On Hold";
}

/* SLA health of a set of requests. */
function slaSummary(list) {
  const active = list.filter((t) => t.status !== "Closed"),
    seg = { onTrack: 0, atRisk: 0, overdue: 0, paused: 0, notStarted: 0 },
    attention = [];
  active.forEach((t) => {
    const r = remaining(t);
    if (t.status === "On Hold") seg.paused++;
    else if (r === null) seg.notStarted++;
    else if (r < 0) {
      seg.overdue++;
      attention.push({ t, r });
    } else if (r <= t.target * 86400000 * AT_RISK_SHARE) {
      seg.atRisk++;
      attention.push({ t, r });
    } else seg.onTrack++;
  });
  attention.sort((a, b) => a.r - b.r);
  const closed = list.filter((t) => t.status === "Closed" && remaining(t) !== null),
    met = closed.filter((t) => remaining(t) >= 0).length,
    done = list.filter((t) => t.status === "Closed" && t.closed),
    avgDays = done.length
      ? done.reduce((s, t) => s + (new Date(t.closed) - new Date(t.created)), 0) /
        done.length /
        86400000
      : null,
    waiting = list.filter((t) => t.status === "Pending Validation"),
    oldest = waiting.length
      ? Math.max(...waiting.map((t) => (now() - new Date(t.created)) / 86400000))
      : null;
  return {
    active: active.length,
    seg,
    attention,
    measured: closed.length,
    met,
    rate: closed.length ? pct(met, closed.length) : null,
    avgDays,
    waiting: waiting.length,
    oldest,
  };
}

const statCards = (items, cls = "") =>
  `<div class="stats ${cls}">${items
    .map(
      ([label, value, note, tone]) =>
        `<div class="stat${tone ? " " + tone : ""}"><div class="stat-label">${e(label)}</div><div class="stat-value">${value}</div>${note ? `<div class="stat-note">${e(note)}</div>` : ""}</div>`,
    )
    .join("")}</div>`;

const emptyState = (text) => `<p class="empty">${e(text)}</p>`;

/* One request as a responsive row (stacks on small screens). The whole row opens the request. */
function reqRow(t, { person = false } = {}) {
  const od = isOverdue(t),
    staff = can("ticket.manage"),
    cue = staff ? needsAction(t) : needsResponse(t),
    who = person ? ` · ${e(t.person)} / ${e(t.dep)}${t.position ? " · " + e(t.position) : ""}` : "";
  return `<div class="rq" data-action="viewRequest" data-id="${e(t.id)}" data-status="${e(t.status)}" data-cat="${e(t.material.category)}" data-dep="${e(t.dep)}" data-overdue="${od ? 1 : 0}"><div class="rq-main"><div><button class="idlink" data-action="viewRequest" data-id="${e(t.id)}">${e(t.id)}</button> <span class="rq-subject">${e(t.subject)}</span></div><div class="rq-meta">${e(t.material.category)} · ${e(t.material.name)}${who}</div></div><div class="rq-status">${statusPill(t.status)}${isExecutive(t) && person ? '<span class="tag exec">Executive</span>' : ""}${t.rush ? '<span class="tag rush">Rush</span>' : ""}${od ? '<span class="tag late">Overdue</span>' : ""}${cue ? `<span class="tag act">${staff ? "Needs action" : "Reply needed"}</span>` : ""}</div><div class="rq-due">${t.status === "Closed" ? `Completed ${e(shortDate(t.closed))}` : `<span class="rq-due-label">SLA due</span> ${e(due(t))}`}</div></div>`;
}

/* Donut chart of requests by status. `clickable` turns the legend into dashboard filters. */
function statusChart(list, clickable) {
  const total = list.length,
    rows = STATUSES.map((s) => ({ s, n: list.filter((t) => t.status === s).length }));
  let off = 0;
  const arcs = rows
    .filter((r) => r.n)
    .map((r) => {
      const len = (r.n / total) * 100,
        a = `<circle class="arc st-${STATUS_CLS[r.s]}" cx="21" cy="21" r="15.915" fill="none" stroke-width="6" stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${25 - off}"></circle>`;
      off += len;
      return a;
    })
    .join("");
  const label = rows.map((r) => `${r.s} ${r.n}`).join(", ");
  return `<div class="donut-wrap"><svg class="donut" viewBox="0 0 42 42" role="img" aria-label="Requests by status: ${e(label)}"><circle cx="21" cy="21" r="15.915" fill="none" class="donut-bg" stroke-width="6"></circle>${arcs}<text x="21" y="20.5" class="dn-total">${total}</text><text x="21" y="26" class="dn-sub">requests</text></svg><ul class="legend">${rows
    .map((r) => {
      const inner = `<i class="dot st-${STATUS_CLS[r.s]}"></i><span class="lg-name">${e(r.s)}</span><b>${r.n}</b><span class="muted">${pct(r.n, total)}%</span>`;
      return `<li>${clickable ? `<button type="button" class="legend-btn" data-fkey="status" data-fval="${e(r.s)}" aria-pressed="false" data-action="dashFilterBy">${inner}</button>` : `<div class="legend-btn static">${inner}</div>`}</li>`;
    })
    .join("")}</ul></div>`;
}

/* Horizontal bars. items: [{label, value, val?}]; with clickKey a bar becomes a dashboard filter. */
function hbars(items, clickKey) {
  const max = Math.max(1, ...items.map((i) => i.value));
  if (!items.length) return emptyState("No requests yet");
  return `<div class="hbars">${items
    .map((i) => {
      const inner = `<span class="hb-label">${e(i.label)}</span><span class="hb-track"><span class="hb-fill" style="width:${(i.value / max) * 100}%"></span></span><b class="hb-val">${i.value}</b>`;
      return clickKey && i.val != null
        ? `<button type="button" class="hbar" data-fkey="${clickKey}" data-fval="${e(i.val)}" aria-pressed="false" data-action="dashFilterBy">${inner}</button>`
        : `<div class="hbar">${inner}</div>`;
    })
    .join("")}</div>`;
}

/* Requests per category (largest first, capped). Only categories that have requests. */
function categoryBars(list, clickable, cap = 8) {
  const counts = {};
  list.forEach((t) => (counts[t.material.category] = (counts[t.material.category] || 0) + 1));
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    shown = rows.slice(0, cap).map(([c, n]) => ({ label: c, value: n, val: c })),
    rest = rows.slice(cap);
  if (rest.length)
    shown.push({ label: `${rest.length} other categories`, value: rest.reduce((s, r) => s + r[1], 0) });
  return hbars(shown, clickable ? "cat" : "");
}

function departmentBars(list, clickable) {
  const rows = [...new Set(list.map((t) => t.dep))]
    .map((d) => ({ label: d, value: list.filter((t) => t.dep === d).length, val: d }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return hbars(rows, clickable ? "dep" : "");
}

/* Submitted vs completed per month for the last `n` months. */
function lastMonths(n) {
  const d = now(),
    out = [];
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push({ key: month(x), label: x.toLocaleString("en-PH", { month: "short" }), year: x.getFullYear() });
  }
  return out;
}
function trendChart(list, n = 6) {
  const rows = lastMonths(n).map((m) => ({
    ...m,
    sub: list.filter((t) => month(t.created) === m.key).length,
    done: list.filter((t) => t.closed && month(t.closed) === m.key).length,
  }));
  const max = Math.max(1, ...rows.flatMap((r) => [r.sub, r.done])),
    h = (v) => (v ? Math.max(4, (v / max) * 100) : 0);
  const summary = rows.map((r) => `${r.label} ${r.year}: ${r.sub} submitted, ${r.done} completed`).join("; ");
  return `<div class="trend" role="img" aria-label="${e(summary)}">${rows
    .map(
      (r) =>
        `<div class="tcol"><div class="tbars"><span class="tbar sub" style="height:${h(r.sub)}%"><em>${r.sub}</em></span><span class="tbar done" style="height:${h(r.done)}%"><em>${r.done}</em></span></div><div class="tlabel">${e(r.label)}</div></div>`,
    )
    .join("")}</div><div class="legend-inline"><span><i class="dot sub"></i>Submitted</span><span><i class="dot done"></i>Completed</span></div>`;
}


/* ---------- dashboard switching ---------- */
ACTIONS.setDash = (el) => {
  const v = DASH_VIEWS.find((x) => x.key === el.dataset.view);
  if (!v || !authorize(v.perm)) return;
  dashView = v.key;
  render();
};

/* ================= REQUESTOR ================= */
const TRACK_STEPS = ["Submitted", "In progress", "For approval", "Completed"];
const trackStage = (t) =>
  ({ "Pending Validation": 0, "In Progress": 1, "On Hold": 1, Revision: 1, "For Approval": 2, Closed: 3 })[t.status] ?? 0;

function trackNote(t) {
  switch (t.status) {
    case "Pending Validation":
      return ["", "Waiting for Marketing to validate your request."];
    case "Revision":
      return ["warn", "Marketing asked for a revision. Open the request to respond."];
    case "On Hold":
      return ["", "On hold. The SLA clock is paused until it resumes."];
    case "For Approval":
      return ["", "Work is done and waiting for final approval."];
    case "Closed":
      return ["", `Completed ${shortDate(t.closed)}.`];
    default:
      return ["", `SLA due: ${due(t)}`];
  }
}

function trackerCard(t) {
  const stage = trackStage(t),
    closed = t.status === "Closed",
    [tone, note] = trackNote(t);
  return `<div class="trk"><div class="trk-top"><div class="trk-title"><button class="idlink" data-action="viewRequest" data-id="${e(t.id)}">${e(t.id)}</button> <b>${e(t.subject)}</b><div class="rq-meta">${e(t.material.name)} · Submitted ${e(shortDate(t.created))}</div></div><div class="rq-status">${statusPill(t.status)}${t.rush ? '<span class="tag rush">Rush</span>' : ""}</div></div><ol class="track" aria-label="Progress: step ${stage + 1} of ${TRACK_STEPS.length}, ${TRACK_STEPS[stage]}">${TRACK_STEPS.map(
    (l, i) =>
      `<li class="${closed || i < stage ? "done" : i === stage ? "now" + (tone ? " attn" : "") : ""}"><span class="tr-dot"></span><span class="tr-label">${l}</span></li>`,
  ).join("")}</ol><p class="trk-note ${tone}">${e(note)}</p></div>`;
}

function requestorDashboard() {
  if (!can("dashboard.requestor")) return showDenied("the personal dashboard"), null;
  const u = currentUser(),
    list = ownTickets().slice().sort(byRecent),
    attention = list.filter((t) => t.status === "Revision"),
    open = list.filter((t) => t.status !== "Closed"),
    first = String(u.name || "").split(" ")[0],
    d = T("dash-requestor");

  fill(d, {
    first: first ? ", " + first : "",
    attentionText: ` · ${attention.length} request${attention.length > 1 ? "s are" : " is"} waiting for your reply`,
    openCount: open.length ? `${Math.min(open.length, 5)} of ${open.length} open` : "Nothing open right now",
  });
  show(d, "attention", attention.length > 0);
  setHTML(d, "attentionLinks", attention.map((t) => `<button class="alt" data-action="viewRequest" data-id="${e(t.id)}">${e(t.id)} · ${e(t.subject)}</button>`).join(""));
  setHTML(d, "stats", statCards([
    ["Total submitted", list.length, "", ""],
    ["Pending", groupCount(list, "pending"), "Waiting for validation", "pending"],
    ["In progress", groupCount(list, "progress"), `${list.filter((t) => t.status === "On Hold").length} on hold`, "progress"],
    ["Completed", groupCount(list, "done"), "", "done"],
  ]));
  setHTML(d, "tracking", open.length
    ? open.slice(0, 5).map(trackerCard).join("")
    : emptyState(list.length ? "All of your requests are completed." : "Your request progress will appear here once you submit a request."));
  setHTML(d, "recent", list.length
    ? `<div class="rqlist">${list.slice(0, 6).map((t) => reqRow(t)).join("")}</div>`
    : emptyState("You have not submitted any requests yet."));
  show(d, "firstRequest", !list.length);
  return d;
}

/* ================= EMPLOYEE ================= */
const freshDashFilter = () => ({ q: "", status: "", cat: "", dep: "", overdue: false });
let dashFilter = freshDashFilter(),
  dashShowAll = false,
  dashFilterFor = null;

function kpiStrip(list) {
  const s = slaSummary(list),
    m = month(now()),
    done = groupCount(list, "done");
  return statCards(
    [
      ["Completion rate", list.length ? pct(done, list.length) + "%" : "—", `${done} of ${list.length} closed`, ""],
      ["Average time to complete", s.avgDays === null ? "—" : s.avgDays.toFixed(1) + " days", "Calendar days, closed requests", ""],
      ["Closed within SLA", s.rate === null ? "—" : s.rate + "%", s.measured ? `${s.met} of ${s.measured} measured` : "No measured requests yet", ""],
      ["Submitted this month", list.filter((t) => month(t.created) === m).length, "", ""],
      ["Rush this month", list.filter((t) => t.rush && month(t.created) === m).length, "", ""],
    ],
    "kpis",
  );
}

function employeeDashboard() {
  if (!can("dashboard.employee")) return showDenied("the Employee Dashboard"), null;
  const u = currentUser(),
    list = visibleTickets().slice().sort(byRecent);
  if (dashFilterFor !== u.id) {
    dashFilter = freshDashFilter();
    dashShowAll = false;
    dashFilterFor = u.id;
  }
  const f = dashFilter,
    g = (k) => groupCount(list, k),
    overdue = list.filter(isOverdue).length,
    deps = [...new Set([...S.departments, ...list.map((t) => t.dep)])],
    cats = [...new Set([...S.categories, ...list.map((t) => t.material.category)])],
    d = T("dash-employee");

  const queue = list.filter(needsAction).sort(byOldest);
  show(d, "todo", can("ticket.manage"));
  const waitingClaim = pendingQueue().length;
  show(d, "pendingClaim", can("ticket.claim") && waitingClaim > 0);
  fill(d, { pendingClaimText: ` · ${waitingClaim === 1 ? "1 request is" : waitingClaim + " requests are"} waiting to be claimed` });
  show(d, "todoActions", queue.length > 0);
  fill(d, { todoCount: queue.length ? `${queue.length} waiting · oldest first` : "" });
  setHTML(d, "todoList", queue.length
    ? `<div class="rqlist">${queue.slice(0, 5).map((t) => reqRow(t, { person: true })).join("")}</div>${queue.length > 5 ? `<p class="muted small">Showing 5 of ${queue.length}.</p>` : ""}`
    : emptyState("All caught up. No request needs your action right now."));
  setHTML(d, "stats", statCards([
    ["Total requests", list.length, "", ""],
    ["Pending", g("pending"), "Waiting for validation", "pending"],
    ["In progress", g("progress"), `${list.filter((t) => t.status === "On Hold").length} on hold`, "progress"],
    ["Completed", g("done"), "", "done"],
    ["Overdue", overdue, overdue ? "Past SLA target" : "Nothing past SLA", overdue ? "danger" : ""],
  ]));
  setHTML(d, "kpis", kpiStrip(list));
  setHTML(d, "statusChart", statusChart(list, true));
  setHTML(d, "categoryBars", categoryBars(list, true));
  setHTML(d, "trend", trendChart(list));
  setHTML(d, "departmentBars", departmentBars(list, true));

  STATUSES.forEach((s) => d.getElementById("dstatus").append(new Option(s, s)));
  cats.forEach((c) => d.getElementById("dcat").append(new Option(c, c)));
  deps.forEach((x) => d.getElementById("ddep").append(new Option(x, x)));
  d.getElementById("dq").value = f.q;
  d.getElementById("dstatus").value = f.status;
  d.getElementById("dcat").value = f.cat;
  d.getElementById("ddep").value = f.dep;
  d.getElementById("dover").checked = f.overdue;
  d.getElementById("dashRows").innerHTML = list.map((t) => reqRow(t, { person: true })).join("");
  return d;
}

INPUTS.dashFilter = CHANGES.dashFilter = () => {
  if (!$("dashRows")) return;
  dashFilter = {
    q: $("dq")?.value || "",
    status: $("dstatus")?.value || "",
    cat: $("dcat")?.value || "",
    dep: $("ddep")?.value || "",
    overdue: !!$("dover")?.checked,
  };
  applyDashFilter();
};
ACTIONS.clearDashFilter = () => {
  dashFilter = freshDashFilter();
  dashShowAll = false;
  syncDashInputs();
  applyDashFilter();
};
ACTIONS.toggleDashAll = () => {
  dashShowAll = !dashShowAll;
  applyDashFilter();
};
function syncDashInputs() {
  const f = dashFilter;
  if ($("dq")) $("dq").value = f.q;
  if ($("dstatus")) $("dstatus").value = f.status;
  if ($("dcat")) $("dcat").value = f.cat;
  if ($("ddep")) $("ddep").value = f.dep;
  if ($("dover")) $("dover").checked = f.overdue;
}
/* Charts double as filters: clicking a status / category / department narrows the list below. */
ACTIONS.dashFilterBy = (el) => {
  const key = el.dataset.fkey,
    val = el.dataset.fval;
  if (!$("dashRows") || !["status", "cat", "dep"].includes(key)) return;
  dashFilter[key] = dashFilter[key] === val ? "" : val;
  syncDashInputs();
  applyDashFilter();
  $("dashExplorer").scrollIntoView({ behavior: "smooth", block: "start" });
};
function applyDashFilter() {
  const box = $("dashRows");
  if (!box) return;
  const f = dashFilter,
    q = f.q.trim().toLowerCase(),
    filtering = !!(q || f.status || f.cat || f.dep || f.overdue),
    rows = [...box.querySelectorAll(".rq")];
  let matched = 0,
    shown = 0;
  rows.forEach((r) => {
    const ok =
      r.textContent.toLowerCase().includes(q) &&
      (!f.status || r.dataset.status === f.status) &&
      (!f.cat || r.dataset.cat === f.cat) &&
      (!f.dep || r.dataset.dep === f.dep) &&
      (!f.overdue || r.dataset.overdue === "1");
    if (ok) matched++;
    const visible = ok && (filtering || dashShowAll || matched <= DASH_RECENT);
    r.hidden = !visible;
    if (visible) shown++;
  });
  const total = rows.length;
  $("dcount").textContent = !total
    ? "No requests yet."
    : filtering
      ? `Showing ${shown} of ${total} requests`
      : shown < total
        ? `Showing the ${shown} most recent of ${total} requests`
        : `Showing all ${total} requests`;
  $("dempty").hidden = !(filtering && !matched);
  const btn = $("dshowall");
  btn.hidden = filtering || total <= DASH_RECENT;
  btn.textContent = dashShowAll ? "Show recent only" : `Show all ${total} requests`;
  document.querySelectorAll("[data-fkey]").forEach((b) => {
    const on = dashFilter[b.dataset.fkey] === b.dataset.fval;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
}

/* ================= ADMINISTRATOR ================= */
function userActivity() {
  const act = S.activity || { signIns: 0, denied: 0, lastIn: {} },
    rows = S.users
      .filter((u) => u.approval === "approved")
      .map((u) => {
        const mine = S.tickets.filter((t) => t.ownerId === u.id);
        return { u, total: mine.length, open: mine.filter((t) => t.status !== "Closed").length, last: act.lastIn[u.email] || null };
      })
      .sort((a, b) => b.total - a.total || a.u.name.localeCompare(b.u.name));
  return { rows, signIns: act.signIns, denied: act.denied };
}

function categoryRows(list) {
  const cats = [...new Set([...S.categories, ...list.map((t) => t.material.category)])]
    .map((c) => {
      const mine = list.filter((t) => t.material.category === c);
      return { c, total: mine.length, active: mine.filter((t) => t.status !== "Closed").length, done: groupCount(mine, "done"), late: mine.filter(isOverdue).length };
    })
    .sort((a, b) => b.total - a.total || a.c.localeCompare(b.c));
  const max = Math.max(1, ...cats.map((r) => r.total));
  return (
    cats
      .map(
        (r) =>
          `<tr class="${r.total ? "" : "zero"}"><td>${e(r.c)}</td><td>${r.total}</td><td>${r.active}</td><td>${r.done}</td><td>${r.late ? `<b class="late-text">${r.late}</b>` : 0}</td><td><span class="share"><span class="share-fill" style="width:${(r.total / max) * 100}%"></span></span> <span class="muted">${pct(r.total, list.length)}%</span></td></tr>`,
      )
      .join("") || `<tr><td colspan="6" class="muted">No categories yet</td></tr>`
  );
}

function fillSla(d, list) {
  const s = slaSummary(list),
    seg = [
      ["onTrack", "On track", "ok"],
      ["atRisk", "At risk", "risk"],
      ["overdue", "Overdue", "late"],
      ["paused", "Paused (on hold)", "hold"],
      ["notStarted", "SLA not started", "idle"],
    ];
  fill(d, {
    atRiskNote: `At risk = ${Math.round(AT_RISK_SHARE * 100)}% or less of the target time left`,
    slaRate: s.rate === null ? "—" : s.rate + "%",
    slaRateNote: s.measured ? `of closed requests met their SLA (${s.met} of ${s.measured})` : "No closed requests to measure yet",
    slaAvg: s.avgDays === null ? "—" : s.avgDays.toFixed(1) + " days",
    slaWaiting: s.waiting,
    slaWaitingNote: `Awaiting validation${s.oldest !== null ? ` (oldest ${s.oldest.toFixed(1)} days)` : ""}`,
    slaActive: s.active,
  });
  const stack = slot(d, "slaStack");
  stack.setAttribute("aria-label", "Active requests by SLA health: " + seg.map(([k, l]) => `${l} ${s.seg[k]}`).join(", "));
  stack.innerHTML = s.active
    ? seg.map(([k, , c]) => (s.seg[k] ? `<span class="stack-seg ${c}" style="flex:${s.seg[k]}" title="${s.seg[k]}"></span>` : "")).join("")
    : `<span class="stack-seg idle" style="flex:1"></span>`;
  setHTML(d, "slaLegend", seg.map(([k, l, c]) => `<li><i class="dot ${c}"></i>${l} <b>${s.seg[k]}</b></li>`).join(""));
  setHTML(d, "slaAttention", s.attention.length
    ? `<div class="rqlist">${s.attention.slice(0, 6).map((x) => reqRow(x.t, { person: true })).join("")}</div>`
    : emptyState("No active request is overdue or at risk."));
  show(d, "slaMore", s.attention.length > 6);
  fill(d, { slaMoreText: `${s.attention.length - 6} more overdue or at risk.` });
}

function fillUsers(d) {
  const a = userActivity(),
    active = S.users.filter((u) => u.active && u.approval === "approved"),
    byRole = Object.keys(ROLE_LABELS).map((r) => `${active.filter((u) => u.role === r).length} ${ROLE_LABELS[r].toLowerCase()}`).join(" · ");
  fill(d, { roleCounts: `${byRole} (active)`, signIns: a.signIns, denied: a.denied, userMore: a.rows.length > 8 ? `Showing 8 of ${a.rows.length} users.` : "" });
  setHTML(d, "userRows", a.rows
    .slice(0, 8)
    .map((r) => `<tr class="${r.u.active ? "" : "zero"}"><td>${e(r.u.name)}<div class="muted small">${e(r.u.dep)}${r.u.active ? "" : " · Inactive"}</div></td><td>${e(ROLE_LABELS[r.u.role] || r.u.role)}</td><td>${r.total}<div class="muted small">${r.open} open</div></td><td>${r.last ? e(fmt(r.last)) : '<span class="muted">No sign-in recorded</span>'}</td></tr>`)
    .join(""));
}

function adminDashboard() {
  if (!can("dashboard.admin")) return showDenied("the Administrator Dashboard"), null;
  const list = visibleTickets().slice().sort(byRecent),
    g = (k) => groupCount(list, k),
    overdue = list.filter(isOverdue).length,
    people = S.users.filter((u) => u.approval === "approved"),
    waiting = can("users.manage") ? pendingUsers().length : 0,
    d = T("dash-admin");
  show(d, "pendingUsers", waiting > 0);
  fill(d, { pendingText: ` · ${waiting === 1 ? "1 person is" : waiting + " people are"} waiting for access` });
  setHTML(d, "stats", statCards([
    ["Total requests", list.length, `${list.filter((t) => t.status !== "Closed").length} active`, ""],
    ["Total users", people.length, `${people.filter((u) => u.active).length} active`, ""],
    ["Pending", g("pending"), "Waiting for validation", "pending"],
    ["In progress", g("progress"), `${list.filter((t) => t.status === "On Hold").length} on hold`, "progress"],
    ["Completed", g("done"), "", "done"],
    ["Overdue", overdue, overdue ? "Past SLA target" : "Nothing past SLA", overdue ? "danger" : ""],
  ]));
  setHTML(d, "statusChart", statusChart(list, false));
  setHTML(d, "trend", trendChart(list));
  fillSla(d, list);
  setHTML(d, "categoryRows", categoryRows(list));
  fillUsers(d);
  return d;
}

/* ================= entry point ================= */
function dashboard() {
  const allowed = DASH_VIEWS.filter((v) => can(v.perm));
  if (!allowed.length) return showDenied("the dashboard");
  if (!allowed.some((v) => v.key === dashView)) dashView = allowed[0].key;
  const view = { admin: adminDashboard, employee: employeeDashboard, requestor: requestorDashboard }[dashView]();
  if (!view) return;
  const page = T("dashboard"),
    sw = page.getElementById("dashSwitch");
  sw.hidden = allowed.length < 2;
  sw.querySelectorAll("button").forEach((b) => {
    const on = b.dataset.view === dashView;
    b.classList.toggle("alt", !on);
    b.setAttribute("aria-pressed", String(on));
  });
  page.getElementById("dashBody").append(view);
  mount(page);
  if (dashView === "employee") applyDashFilter();
}
