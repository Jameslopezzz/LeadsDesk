/* Individual SLA ratings. An employee sees their own; a supervisor or administrator sees every Marketing
   employee; only the Marketing Supervisor can adjust a rating (the server enforces all of this). */
function staffRating(s) {
  const done = S.tickets.filter((t) => t.status === "Closed" && t.claimedBy === s.id && remaining(t) !== null),
    met = done.filter((t) => remaining(t) >= 0).length,
    calculated = done.length ? pct(met, done.length) : null,
    adj = s.adjustment || null;
  return { met, measured: done.length, calculated, adj, rating: adj ? adj.rate : calculated };
}
const rateText = (n) => (n === null ? "—" : n + "%");

function ratingNote(r) {
  if (!r.adj) return "";
  const newer = r.measured - r.adj.measured;
  return `<div class="muted small">Adjusted by ${e(r.adj.by)} on ${e(shortDate(r.adj.at))}: ${e(r.adj.reason)}${newer > 0 ? `<br><b>${newer} request${newer === 1 ? "" : "s"} closed since this edit.</b>` : ""}</div>`;
}

function slaRatingsSection() {
  const staff = S.slaStaff || [],
    all = can("sla.ratings.view"),
    edit = can("sla.ratings.edit");
  if (!all && !staff.length) return "";
  const rows = staff
    .map((s) => {
      const r = staffRating(s);
      return `<tr><td>${e(s.name)}${s.active ? "" : '<div class="muted small">Inactive</div>'}</td><td><b>${rateText(r.rating)}</b>${r.adj ? ' <span class="tag act">Adjusted</span>' : ""}${ratingNote(r)}</td><td>${rateText(r.calculated)}<div class="muted small">${r.met} of ${r.measured} met SLA</div></td>${edit ? `<td><button type="button" class="alt sm" data-action="editRating" data-id="${e(s.id)}">Edit</button></td>` : ""}</tr>`;
    })
    .join("");
  const table = staff.length
    ? `<div class="table"><table><thead><tr><th>Staff</th><th>SLA rating</th><th>Calculated</th>${edit ? "<th></th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>`
    : emptyState("No Marketing employees yet.");
  return `<section><div class="sec-head"><h2>${all ? "Staff SLA ratings" : "My SLA rating"}</h2></div><p class="muted sec-sub">Share of the closed requests each person claimed that met their SLA.</p>${table}<div id="ratingEditor"></div></section>`;
}

ACTIONS.editRating = (el) => {
  const s = (S.slaStaff || []).find((x) => x.id === el.dataset.id);
  if (!s || !authorize("sla.ratings.edit")) return;
  const r = staffRating(s);
  $("ratingEditor").innerHTML = `<form data-submit="saveRating"><h3>Edit SLA rating: ${e(s.name)}</h3><input type="hidden" id="ratingUser" value="${e(s.id)}">
    <label for="ratingValue">SLA rating (%) *</label><input id="ratingValue" type="number" min="0" max="100" step="1" required value="${r.rating ?? ""}">
    <label for="ratingReason">Reason *</label><textarea id="ratingReason" maxlength="500" required placeholder="What happened while processing the request? The employee can read this.">${e(r.adj?.reason || "")}</textarea>
    <div class="actions"><button>Save rating</button>${r.adj ? '<button type="button" class="alt" data-action="resetRating">Use calculated rating</button>' : ""}<button type="button" class="alt" data-action="closeEditor" data-target="ratingEditor">Cancel</button></div></form>`;
  $("ratingValue").focus();
};

async function sendRating(body, message) {
  const r = await PUT(`/staff/${$("ratingUser").value}/sla-rating`, body);
  S.slaStaff = r.slaStaff;
  render();
  toast(message);
}
SUBMITS.saveRating = () => sendRating({ rate: $("ratingValue").value, reason: $("ratingReason").value.trim() }, "SLA rating saved");
ACTIONS.resetRating = () => sendRating({ reset: true }, "Calculated rating restored");
