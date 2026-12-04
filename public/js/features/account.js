/* Account page: change own password. */
function account() {
  const u = currentUser(),
    f = T("account");
  fill(f, { name: u.name, email: u.email, role: ROLE_LABELS[u.role] || u.role, dep: u.dep, position: u.position || "—" });
  mount(f);
}
SUBMITS.changePassword = async (form) => {
  const next = $("pw-new").value;
  if (next !== $("pw-confirm").value) return toast("The new passwords do not match.", true);
  await POST("/auth/password", { current: $("pw-current").value, password: next });
  form.reset();
  toast("Password updated");
};
