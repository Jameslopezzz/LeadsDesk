/* Shared helpers: DOM lookup, escaping, formatting, toast. */
const FIELD_TYPES = ["text", "date", "number", "url"];

const $ = (id) => document.getElementById(id),
  e = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    ),
  opt = (a, v) =>
    a.map((x) => `<option ${String(x) === String(v) ? "selected" : ""}>${e(x)}</option>`).join(""),
  now = () => (S.now ? new Date(S.now) : new Date()),
  iso = () => now().toISOString(),
  fmt = (x) => (x ? new Date(x).toLocaleString("en-PH") : "—"),
  month = (x) => {
    const d = new Date(x);
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  },
  datekey = (d) =>
    d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

let toastTimer = null;
function toast(text, isError = false) {
  const t = $("toast");
  t.textContent = text;
  t.classList.toggle("error", isError);
  t.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.style.display = "none"), isError ? 5500 : 3000);
}

/* Fills a <select> with plain values or {value,label} pairs. */
function fillSelect(sel, items, selected) {
  sel.replaceChildren(
    ...items.map((it) => {
      const o = document.createElement("option"),
        v = typeof it === "object" ? it.value : it;
      o.value = v;
      o.textContent = typeof it === "object" ? it.label : it;
      if (String(v) === String(selected)) o.selected = true;
      return o;
    }),
  );
}

function download(name, data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* A requester whose job title contains "Executive" (IT Executive, Sales Executive, ...).
   Works for a ticket or a user, both carry `position`. Staff can process these like any other request. */
const isExecutive = (x) => /executive/i.test((x && x.position) || "");
const initials = (name) =>
  String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

/* Only attachment file names are recorded (file contents are not stored). */
const attachmentNames = (input) => [...input.files].map((f) => f.name);
const attachmentSummary = (t) => t.attachments.join(", ") || "None";
