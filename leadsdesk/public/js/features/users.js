/* User Management: list and edit users, activate / deactivate, reset passwords; show the role/permission matrix
   and the access log. Requires users.manage (Administrator). A Supervisor only has users.view: a read-only list of
   the accounts in their own department. Creating accounts needs users.create (Administrator only), and
   the role is picked from a dropdown (Requestor, Employee, Supervisor, Administrator). Changing a role needs
   users.roles and deleting an account needs users.delete (both Administrator only). */
const MARKETING_DEP = "Marketing";
const roleForDep = (dep) => (dep === MARKETING_DEP ? "employee" : "requestor");
const userPill = (u) => {
  const [label, cls] = u.approval === "pending" ? ["Pending approval", "pending"] : u.approval === "rejected" ? ["Rejected", "revision"] : u.active ? ["Active", "progress"] : ["Inactive", "hold"];
  return `<span class="status st-${cls}">${label}</span>`;
};
const roleOptions = (selected) =>
  Object.keys(ROLE_LABELS)
    .map((r) => `<option value="${e(r)}"${r === selected ? " selected" : ""}>${e(ROLE_LABELS[r])}</option>`)
    .join("");
/* Supervisor and Administrator accounts can only be edited by an administrator (or by the person themselves). */
const canEditUser = (u) => can("users.manage") && (!["supervisor", "admin"].includes(u.role) || can("users.roles") || u.id === currentUser().id);
const pendingUsers = () => S.users.filter((u) => u.approval === "pending");

function applicantCard(u) {
  const role = roleForDep(u.dep);
  return `<div class="applicant"><div class="app-info"><b>${e(u.name)}</b> <span class="muted">${e(u.email)}</span>${isExecutive(u) ? ' <span class="tag exec">Executive</span>' : ""}<div class="app-meta muted">${e(u.dep)}${u.position ? " · " + e(u.position) : ""} · Role on approval: ${e(ROLE_LABELS[role] || role)} · Requested ${e(shortDate(u.created))}</div></div><div class="app-actions"><button type="button" data-action="approveUser" data-id="${e(u.id)}">Approve</button><button type="button" class="danger-outline" data-action="rejectUser" data-id="${e(u.id)}">Reject</button></div></div>`;
}

function userManagement() {
  if (!canAccessPage("User Management")) return showDenied("User Management");
  const page = T("users"),
    pend = pendingUsers();
  show(page, "pending", can("users.manage") && pend.length > 0);
  if (!can("users.manage")) page.getElementById("usersSub").textContent = `Accounts in the ${currentUser().dep} department (view only).`;
  fill(page, { pendingCount: String(pend.length) });
  setHTML(page, "applicants", pend.map(applicantCard).join(""));
  fillSelect(page.getElementById("ufRole"), [{ value: "", label: "All roles" }, ...Object.keys(ROLE_LABELS).map((r) => ({ value: r, label: ROLE_LABELS[r] }))]);
  fillSelect(page.getElementById("ufStatus"), [
    { value: "", label: "All statuses" },
    { value: "active", label: "Active" },
    { value: "pending", label: "Pending approval" },
    { value: "inactive", label: "Inactive" },
    { value: "rejected", label: "Rejected" },
  ]);

  const roles = Object.keys(S.roleMatrix),
    head = page.getElementById("matrixHead");
  roles.forEach((r) => {
    const th = document.createElement("th");
    th.textContent = ROLE_LABELS[r] || r;
    head.append(th);
  });
  const rows = page.getElementById("matrixRows");
  Object.entries(S.registry).forEach(([perm, desc]) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${e(desc)}<br><small class="muted">${e(perm)}</small></td>${roles.map((r) => `<td>${S.roleMatrix[r].includes(perm) ? "✓" : "—"}</td>`).join("")}`;
    rows.append(tr);
  });

  const log = S.audit.slice(-50).reverse(),
    auditBody = page.getElementById("auditRows");
  auditBody.innerHTML =
    log.map((l) => `<tr><td>${e(fmt(l.at))}</td><td>${e(l.by)}</td><td>${e(l.action)}</td><td>${e(l.detail)}</td></tr>`).join("") ||
    '<tr><td colspan="4" class="muted">No events yet</td></tr>';
  mount(page);
  renderUserRows();
}

function userStatusKey(u) {
  return u.approval !== "approved" ? u.approval : u.active ? "active" : "inactive";
}

function renderUserRows() {
  const body = $("userRows");
  if (!body) return;
  const me = currentUser(),
    q = ($("uq")?.value || "").trim().toLowerCase(),
    role = $("ufRole")?.value || "",
    st = $("ufStatus")?.value || "",
    list = S.users.filter(
      (u) =>
        (!role || u.role === role) &&
        (!st || userStatusKey(u) === st) &&
        (!q || [u.name, u.email, u.position, u.dep].join(" ").toLowerCase().includes(q)),
    );
  body.innerHTML =
    list
      .map(
        (u) =>
          `<tr><td><b>${e(u.name)}</b>${u.id === me.id ? ' <span class="muted">(you)</span>' : ""}<div class="muted small">${e(u.email)}</div></td><td>${e(u.position || "—")}${isExecutive(u) ? ' <span class="tag exec">Executive</span>' : ""}</td><td>${e(ROLE_LABELS[u.role] || u.role)}</td><td>${e(u.dep)}</td><td>${userPill(u)}</td><td class="row-actions">${u.approval === "rejected" && can("users.manage") ? `<button class="sm" data-action="approveUser" data-id="${e(u.id)}">Approve</button>` : ""}${canEditUser(u) ? `<button class="alt sm" data-action="editUser" data-id="${e(u.id)}">Edit</button>` : ""}${can("users.delete") && u.id !== me.id ? `<button class="danger-outline sm" data-action="deleteUser" data-id="${e(u.id)}">Delete</button>` : ""}</td></tr>`,
      )
      .join("") || '<tr><td colspan="6" class="muted">No users match these filters.</td></tr>';
  $("ucount").textContent = list.length === S.users.length ? `${S.users.length} users` : `Showing ${list.length} of ${S.users.length}`;
}
INPUTS.userFilter = CHANGES.userFilter = renderUserRows;

ACTIONS.approveUser = async (el) => {
  if (!authorize("users.manage")) return;
  const u = S.users.find((x) => x.id === el.dataset.id);
  if (!u) return;
  await POST(`/users/${u.id}/approve`, {});
  await reload();
  const role = roleForDep(u.dep);
  toast(`${u.name} approved as ${ROLE_LABELS[role] || role}. They can sign in now.`);
};

ACTIONS.rejectUser = async (el) => {
  if (!authorize("users.manage")) return;
  const u = S.users.find((x) => x.id === el.dataset.id);
  if (!u || !confirm(`Reject the sign-up from ${u.name}? They will not be able to sign in.`)) return;
  await POST(`/users/${u.id}/reject`, {});
  await reload();
  toast(`${u.name}'s sign-up was rejected`);
};

ACTIONS.editUser = (el) => {
  const id = el.dataset.id || "",
    u = S.users.find((x) => x.id === id),
    isNew = !u;
  if (!authorize(isNew ? "users.create" : "users.manage")) return;
  if (u && !canEditUser(u)) return authorize("users.roles");
  const self = !!u && u.id === currentUser().id,
    m = u || { name: "", email: "", role: "requestor", dep: S.departments[0], position: "", active: true },
    f = T("user-editor");
  fill(f, { title: isNew ? "Add user" : `Edit ${m.name}` });
  f.getElementById("un").value = m.name;
  const uu = f.getElementById("uu");
  uu.value = m.email;
  uu.readOnly = !isNew;
  f.getElementById("up").value = m.position || "";
  fillSelect(f.getElementById("ud"), S.departments, m.dep);
  /* Role dropdown: Requestor / Employee / Supervisor / Administrator. Only users with users.roles can change it,
     and nobody can change their own role. */
  const roleEdit = can("users.roles") && !self;
  fillSelect(
    f.getElementById("ur"),
    Object.keys(ROLE_LABELS).map((r) => ({ value: r, label: ROLE_LABELS[r] })),
    m.role,
  );
  f.getElementById("ur").disabled = !roleEdit;
  show(f, "roleNote", !isNew && !can("users.roles") && !self);
  show(f, "deleteBtn", !isNew && can("users.delete") && !self);
  f.querySelector("[data-block=deleteBtn]").dataset.id = id;
  f.getElementById("us").value = m.active ? "1" : "0";
  f.getElementById("us").disabled = self;
  f.getElementById("upw").required = isNew;
  f.getElementById("upwLabel").textContent = isNew ? "Password *" : "New password (optional)";
  show(f, "selfNote", self);
  show(f, "pwNote", !isNew);
  f.querySelector("form").dataset.id = id;
  $("userEditor").replaceChildren(f);
  $("userEditor").scrollIntoView({ behavior: "smooth" });
  $("un").focus({ preventScroll: true });
};

ACTIONS.deleteUser = async (el) => {
  if (!authorize("users.delete")) return;
  const u = S.users.find((x) => x.id === el.dataset.id);
  if (!u) return;
  if (u.id === currentUser().id) return toast("You cannot delete your own account.", true);
  if (!confirm(`Delete the account of ${u.name} (${u.email})? This cannot be undone. Their requests are kept.`)) return;
  await api("DELETE", "/users/" + u.id);
  $("userEditor").innerHTML = "";
  await reload();
  toast(`${u.name}'s account was deleted`);
};

SUBMITS.saveUser = (form) => {
  const id = form.dataset.id,
    self = id && id === currentUser().id,
    body = {
      name: $("un").value.trim(),
      email: $("uu").value.trim().toLowerCase(),
      position: $("up").value.trim(),
      dep: $("ud").value,
      active: $("us").value === "1",
      password: $("upw").value,
    };
  if (!authorize(id ? "users.manage" : "users.create")) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return toast("Enter a valid email address (e.g. name@company.com)", true);
  /* The role comes from the dropdown. It is left out for yourself and when the dropdown is disabled (the server
     keeps the current role and rejects changes from anyone without users.roles). */
  if (!$("ur").disabled) body.role = $("ur").value;
  if (self) delete body.active; /* the server also ignores role/status changes to yourself */
  return saved(id ? PUT("/users/" + id, body) : POST("/users", body), "User saved");
};
