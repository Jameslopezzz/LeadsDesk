/* Login page. Accounts are created by an administrator (User Management), so there is no sign-up here:
   people sign in with the email address and password they were given. */
function loginPage() {
  mount(T("login"));
  $("lg-user")?.focus();
}

ACTIONS.togglePw = (el) => {
  const input = el.parentElement.querySelector("input"),
    show = input.type === "password";
  input.type = show ? "text" : "password";
  el.classList.toggle("on", show);
  el.setAttribute("aria-label", show ? "Hide password" : "Show password");
};

function authError(box, text, warn = false) {
  box.textContent = text;
  box.className = "form-error" + (warn ? " warn" : "");
  box.hidden = false;
}
