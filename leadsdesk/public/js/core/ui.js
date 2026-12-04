/* UI helpers: HTML <template> cloning, data binding and event delegation.
   Markup lives in index.html; behaviour is wired with data-* attributes:
     data-action="name"   click      -> ACTIONS[name](element, event)
     data-submit="name"   form submit-> SUBMITS[name](form, event)
     data-change="name"   change     -> CHANGES[name](element, event)
     data-input="name"    input      -> INPUTS[name](element, event)
     data-text="key"      text slot filled by fill()
     data-block="key"     part shown/hidden by show()
     data-perm="a b"      shown only if the user holds one of the permissions */
const ACTIONS = {},
  SUBMITS = {},
  CHANGES = {},
  INPUTS = {};

/* Clones <template id="tpl-NAME">. */
const T = (name) => document.getElementById("tpl-" + name).content.cloneNode(true);

/* Sets text for every [data-text=key] in root. */
function fill(root, map) {
  for (const [k, v] of Object.entries(map))
    root.querySelectorAll(`[data-text="${k}"]`).forEach((el) => (el.textContent = v ?? ""));
  return root;
}
const slot = (root, name) => root.querySelector(`[data-slot="${name}"]`);
const block = (root, name) => root.querySelector(`[data-block="${name}"]`);
function show(root, name, on) {
  const el = block(root, name);
  if (el) el.hidden = !on;
}
/* HTML-string fragments (charts, rows) go into slots. Callers escape values with e(). */
function setHTML(root, name, html) {
  const el = slot(root, name);
  if (el) el.innerHTML = html;
}

/* Hides every [data-perm] element the current user may not use; hides emptied nav groups. */
function applyPerms(root) {
  root.querySelectorAll("[data-perm]").forEach((el) => {
    el.hidden = !canAny(el.dataset.perm.split(/\s+/));
  });
}

function mount(frag) {
  const main = $("main");
  main.replaceChildren(frag);
  applyPerms(main);
}

function showDenied(what) {
  const f = T("denied");
  const u = currentUser();
  fill(f, {
    message: `${u ? (ROLE_LABELS[u.role] || u.role) + " accounts do not" : "You do not"} have permission to open ${what || "this page"}. Contact an administrator if you need access.`,
  });
  mount(f);
}

/* Runs an async handler: shows errors as toasts, blocks double submits and shows a spinner on the
   button that was pressed. `scope` is the form (its submit button) or the clicked button. */
async function run(fn, scope) {
  const btn = !scope ? null : scope.matches("button") ? scope : scope.querySelector("button:not([type=button])");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("is-loading");
  }
  try {
    await fn();
  } catch (err) {
    if (err && err.status === 401) return; /* sessionExpired() already handled it */
    toast((err && err.message) || "Something went wrong", true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("is-loading");
    }
  }
}

document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) run(() => fn(el, ev), el.matches("button") ? el : null);
});
document.addEventListener("submit", (ev) => {
  const f = ev.target.closest("form[data-submit]");
  if (!f) return;
  ev.preventDefault();
  const fn = SUBMITS[f.dataset.submit];
  if (fn) run(() => fn(f, ev), f);
});
document.addEventListener("change", (ev) => {
  const el = ev.target.closest("[data-change]");
  if (el && CHANGES[el.dataset.change]) run(() => CHANGES[el.dataset.change](el, ev));
});
document.addEventListener("input", (ev) => {
  const el = ev.target.closest("[data-input]");
  if (el && INPUTS[el.dataset.input]) run(() => INPUTS[el.dataset.input](el, ev));
});
