/* System Settings: policies, business calendar and master lists. Every save goes to the API,
   then the cache is reloaded from the server. */
const lines = (id) => $(id).value.split("\n").map((x) => x.trim()).filter(Boolean);

function settings() {
  const tabs = Object.keys(SETTING_ACCESS).filter(canAccessSetting);
  if (!tabs.length) return showDenied("System Settings");
  if (!tabs.includes(setting)) setting = tabs[0];
  const page = T("settings");
  page.querySelectorAll("#settingTabs button").forEach((b) => {
    b.classList.toggle("alt", b.dataset.setting !== setting);
    b.setAttribute("aria-pressed", String(b.dataset.setting === setting));
  });
  const body = {
    Policies: settingsPolicies,
    Catalog: settingsCatalog,
    Calendar: settingsCalendar,
    "Master Lists": settingsLists,
  }[setting](page.getElementById("settingBody"));
  mount(page);
  if (setting === "Catalog") catalogRows();
}

function settingsPolicies(host) {
  const f = T("set-policies");
  f.getElementById("limit").value = S.rush;
  f.getElementById("revs").value = S.revisions;
  host.append(f);
}
function settingsCalendar(host) {
  const f = T("set-calendar");
  for (let i = 0; i < 7; i++) f.getElementById("day" + i).checked = S.days.includes(i);
  f.getElementById("holidays").value = S.holidays.join("\n");
  host.append(f);
}
function settingsLists(host) {
  const f = T("set-lists");
  f.getElementById("categories").value = S.categories.join("\n");
  f.getElementById("departments").value = S.departments.join("\n");
  f.getElementById("reasons").value = S.reasons.join("\n");
  host.append(f);
}

/* Saves, refreshes data from the server and redraws. */
async function saved(promise, message) {
  await promise;
  await reload();
  toast(message);
}

SUBMITS.savePolicies = () => {
  if (!authorize("settings.policies")) return;
  return saved(PUT("/settings/policies", { rush: Number($("limit").value), revisions: Number($("revs").value) }), "Policies saved");
};
SUBMITS.saveCalendar = () => {
  if (!authorize("settings.calendar")) return;
  const days = [0, 1, 2, 3, 4, 5, 6].filter((i) => $("day" + i).checked);
  return saved(PUT("/settings/calendar", { days, holidays: lines("holidays") }), "Calendar saved");
};
SUBMITS.saveLists = () => {
  if (!authorize("settings.lists")) return;
  return saved(
    PUT("/settings/lists", { categories: lines("categories"), departments: lines("departments"), reasons: lines("reasons") }),
    "Lists saved",
  );
};
