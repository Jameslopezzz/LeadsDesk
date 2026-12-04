/* New Request form: material selection, dynamic fields, submission. */
function newRequest() {
  if (!can("ticket.create")) return showDenied("New Request");
  const u = currentUser(),
    behalf = can("ticket.create.behalf");
  mount(T("new-request"));
  /* Requestors are bound to their own name and department; staff may file on behalf of others. */
  $("person").value = u.name;
  $("person").readOnly = !behalf;
  fillSelect($("dep"), behalf ? S.departments : [u.dep], u.dep);
  $("dep").disabled = !behalf;
  /* Position (e.g. "IT Executive"): staff filing on behalf can type it; others see their own profile value. */
  $("position").value = behalf ? "" : u.position || "";
  $("position").readOnly = !behalf;
  $("posWrap").hidden = !behalf && !u.position;
  fillSelect($("cat"), S.categories);
  CHANGES.materials();
}

CHANGES.materials = () => {
  const items = S.catalog.filter((m) => m.category === $("cat").value).map((m) => ({ value: m.id, label: m.name }));
  fillSelect($("mat"), items);
  CHANGES.fields();
};

const selectedMaterial = () => S.catalog.find((m) => String(m.id) === $("mat").value);

CHANGES.fields = () => {
  const m = selectedMaterial(),
    grid = $("fieldGrid");
  $("matInfo").hidden = $("matHint").hidden = !m;
  grid.replaceChildren();
  if (!m) return;
  $("matLead").textContent = m.days ? `Lead time: ${m.days} working days` : `Lead time: ${TBD_SLA}`;
  $("matNote").textContent = m.note;
  $("matBrief").textContent = m.brief;
  m.fields.forEach((f, i) => {
    const item = T("field-input"),
      input = item.querySelector("input"),
      label = item.querySelector("label");
    input.id = "f" + i;
    input.type = FIELD_TYPES.includes(f.type) ? f.type : "text";
    label.htmlFor = input.id;
    label.textContent = f.label + (f.required ? " *" : "");
    grid.append(item);
  });
};

SUBMITS.createTicket = async () => {
  if (!authorize("ticket.create")) return;
  const m = selectedMaterial();
  if (!m) return toast("Select a material", true);
  const r = await POST("/tickets", {
    materialId: m.id,
    person: $("person").value.trim(),
    dep: $("dep").value,
    position: $("position").value.trim(),
    subject: $("subject").value.trim(),
    url: $("url").value.trim(),
    attachments: attachmentNames($("files")),
    answers: m.fields.map((_, i) => $("f" + i).value),
    rush: $("rush").checked,
  });
  upsertTicket(r.ticket);
  selected = r.ticket.id;
  go("Tickets");
  toast("Request submitted");
};
