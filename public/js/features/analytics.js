/* Analytics: rush usage per department and requester activity. */
function analytics() {
  if (!canAccessPage("Analytics")) return showDenied("Analytics");
  const page = T("analytics");
  const tbody = page.getElementById("activityRows");
  S.tickets.forEach((t) => {
    const row = T("activity-row");
    fill(row, { person: t.person, dep: t.dep, material: t.material.name, status: t.status, rush: t.rush ? "Yes" : "No" });
    tbody.append(row);
  });
  page.getElementById("reportMonth").value = month(now());
  mount(page);
  renderReport();
}
function renderReport() {
  const m = $("reportMonth").value || month(now()),
    tbody = $("reportRows");
  tbody.replaceChildren();
  S.departments.forEach((d) => {
    const row = T("report-row"),
      used = rushCount(d, m);
    fill(row, { dep: d, used: `${used} / ${S.rush}`, left: Math.max(0, S.rush - used) });
    tbody.append(row);
  });
}
CHANGES.report = () => authorize("analytics.view") && renderReport();
