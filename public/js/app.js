/* Entry point: loads data from the PHP API, handles sign-in / sign-out, and starts rendering. */
ACTIONS.toggleTheme = () => toggleTheme();

async function loadBootstrap() {
  applyBootstrap(await GET("/bootstrap"));
}

/* Reload everything from the server and redraw (used after saves). */
async function reload() {
  await loadBootstrap();
  render();
}

function sessionExpired() {
  if (!S.user) return;
  S = blankState();
  selected = null;
  dashView = null;
  tab = "Dashboard";
  render();
  toast("Your session expired. Please sign in again.", true);
}

SUBMITS.login = async () => {
  const err = $("lg-error");
  err.hidden = true;
  $("lg-notice").hidden = true;
  try {
    applyBootstrap(await POST("/auth/login", { email: $("lg-user").value.trim(), password: $("lg-pass").value }));
  } catch (ex) {
    /* 403 = account exists but is waiting for approval / was rejected: show it as information, not as an error. */
    authError(err, ex.message, ex.status === 403);
    $("lg-pass").value = "";
    return;
  }
  selected = null;
  dashView = null;
  tab = "Dashboard";
  render();
};

ACTIONS.logout = async () => {
  try {
    await POST("/auth/logout", {});
  } catch {}
  S = blankState();
  selected = null;
  dashView = null;
  tab = "Dashboard";
  render();
};

/* Quietly refresh the data (when the tab regains focus, and every minute while it is open) so new
   sign-ups and requests show up in the sidebar badges. The page is redrawn only if the user's own
   access changed (role or status), so half-typed forms are never wiped. */
async function refreshQuietly() {
  if (document.hidden || !S.user) return;
  const before = JSON.stringify([S.user.role, S.perms]);
  try {
    await loadBootstrap();
    if (JSON.stringify([S.user.role, S.perms]) !== before) render();
    else {
      renderNav(S.user);
      renderNotifications();
      if (tab === "Pending Requests") renderPendingRows(); /* new requests appear without a reload */
    }
  } catch {}
}
document.addEventListener("visibilitychange", refreshQuietly);
setInterval(refreshQuietly, 60000);

(async function init() {
  mount(T("loading"));
  try {
    await loadBootstrap();
  } catch (ex) {
    S = blankState();
    if (ex.status !== 401) toast(ex.message, true);
  }
  render();
})();
