/* UAT feedback checklist, results export, test clock and demo reset. */
const tests = [
  "Project type and dependent materials",
  "Required information and completeness validation",
  "Material-specific SLA and due date",
  "Weekend and holiday exclusion",
  "Hold reason and SLA pause / resume",
  "Mandatory status comments",
  "Two revision rounds",
  "Named approver before closure",
  "Monthly rush quota per department",
  "Requester and department analytics",
  "Reference URL and attachment selection",
  "Change material SLA / fields without coding",
  "Special cases: triage, 20+ days, external dependencies",
];

function feedback() {
  if (!canAccessPage("UAT Feedback")) return showDenied("UAT Feedback");
  const last = S.feedback.at(-1),
    page = T("feedback"),
    host = page.getElementById("testRows");
  page.getElementById("tester").value = last?.tester || currentUser().name;
  tests.forEach((label, i) => {
    const row = T("test-row"),
      sel = row.querySelector('[data-role="result"]'),
      rem = row.querySelector('[data-role="remark"]');
    sel.id = "result" + i;
    rem.id = "remark" + i;
    row.querySelector('[data-for="result"]').htmlFor = sel.id;
    row.querySelector('[data-for="remark"]').htmlFor = rem.id;
    fill(row, { label: `${i + 1}. ${label}` });
    fillSelect(sel, ["Not tested", "Pass", "Fail", "Change requested"], last?.results[i]?.result);
    rem.value = last?.results[i]?.remarks || "";
    host.append(row);
  });
  const clock = page.getElementById("clock");
  if (clock) clock.value = S.now || "";
  const count = (r, k) => (r.results || []).filter((x) => x.result === k).length;
  page.getElementById("fbHistory").innerHTML =
    (S.feedbackHistory || [])
      .map(
        (r) =>
          `<tr><td>${e(fmt(r.at))}</td><td>${e(r.tester)}</td><td>${e(r.by || "—")}</td><td>${count(r, "Pass")}</td><td>${count(r, "Fail")}</td><td>${count(r, "Change requested")}</td><td>${count(r, "Not tested")}</td></tr>`,
      )
      .join("") || '<tr><td colspan="7" class="muted">No feedback saved yet</td></tr>';
  mount(page);
}

SUBMITS.saveFeedback = async () => {
  if (!authorize("feedback.submit")) return;
  await POST("/feedback", {
    tester: $("tester").value,
    results: tests.map((test, i) => ({ test, result: $("result" + i).value, remarks: $("remark" + i).value })),
  });
  await loadBootstrap(); /* refresh history from the database */
  S.feedback = [
    {
      tester: $("tester").value,
      at: new Date().toISOString(),
      results: tests.map((test, i) => ({ test, result: $("result" + i).value, remarks: $("remark" + i).value })),
    },
  ];
  feedback();
  toast("Feedback saved");
};

ACTIONS.exportData = async () => {
  if (!authorize("data.export")) return;
  download("Marketing-UAT-results.json", await GET("/export"));
};
ACTIONS.setClock = () => {
  if (!authorize("system.manage")) return;
  if (!$("clock").value) return toast("Select date and time", true);
  return saved(PUT("/system/clock", { now: $("clock").value }), "Test clock set");
};
ACTIONS.useRealTime = () => authorize("system.manage") && saved(PUT("/system/clock", { now: null }), "Using real time");

/* Erases tickets and feedback and restores policies, calendar and clock. Users, the catalog,
   master lists and the access log are kept. */
ACTIONS.resetDemo = async () => {
  if (!authorize("system.manage")) return;
  if (!confirm("Erase ALL tickets and feedback and restore default policies, calendar and clock? Users, the catalog and master lists are kept.")) return;
  await POST("/system/reset", {});
  selected = null;
  tab = "Dashboard";
  await reload();
  toast("Demo reset");
};
