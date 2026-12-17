/* SLA display math: working-day remaining time and due date (the server enforces the rules;
   this only renders them). */
function isWorkingDay(policy, d) {
  return policy.days.includes(d.getDay()) && !policy.holidays.includes(datekey(d));
}
function rushCount(dep, m = month(now())) {
  return S.tickets.filter((t) => t.dep === dep && t.rush && month(t.created) === m).length;
}
function eligible(a, b, p) {
  let sum = 0,
    d = new Date(a);
  const end = new Date(b);
  while (d < end) {
    const next = new Date(d);
    next.setHours(24, 0, 0, 0);
    const stop = new Date(Math.min(+next, +end));
    if (isWorkingDay(p, d)) sum += stop - d;
    d = stop;
  }
  return sum;
}
function remaining(t) {
  if (!t.start || !t.target) return null;
  const end = t.closed || iso();
  let used = eligible(t.start, end, t.policy);
  for (const h of t.holds) {
    /* a hold has a fixed length: after h.until the SLA clock runs again even if nobody has touched the request */
    const a = new Date(Math.max(+new Date(h.start), +new Date(t.start))),
      b = new Date(Math.min(+new Date(h.end || end), h.until ? +new Date(h.until) : Infinity, +new Date(end)));
    if (b > a) used -= eligible(a, b, t.policy);
  }
  return t.target * 86400000 - used;
}
/* The clock is stopped: On Hold, or waiting for the requester to send a revision back. */
function slaPaused(t) {
  return t.status === "On Hold" || (t.status === "Revision" && t.holds.some((h) => h.type === "revision" && !h.end));
}
function due(t) {
  let r = remaining(t);
  if (r === null) return "Not started";
  if (slaPaused(t)) return "Paused";
  if (r < 0) return "Overdue by " + (-r / 86400000).toFixed(2) + " working days";
  let d = new Date(t.closed || iso());
  while (r > 0) {
    const n = new Date(d);
    n.setHours(24, 0, 0, 0);
    if (isWorkingDay(t.policy, d)) {
      const z = Math.min(r, n - d);
      d = new Date(+d + z);
      r -= z;
    } else d = n;
  }
  return fmt(d);
}

/* Catalog value shown when a material has no SLA days yet. The employee who claims the request enters the estimate. */
const TBD_SLA = "TBD – Pending Marketing Confirmation";
