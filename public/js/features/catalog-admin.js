/* System Settings > Catalog: material list, add/edit material and SLA. */
function settingsCatalog(host) {
  const f = T("set-catalog");
  const sel = f.getElementById("filterCat");
  S.categories.forEach((c) => sel.append(new Option(c, c)));
  host.append(f);
}

function catalogRows() {
  if (!authorize("settings.catalog") || !$("catalogBody")) return;
  const cat = $("filterCat").value,
    q = $("search").value.toLowerCase(),
    list = S.catalog.filter((m) => (!cat || m.category === cat) && (m.name + " " + m.brief).toLowerCase().includes(q)),
    body = $("catalogBody");
  $("catalogCount").textContent = `${list.length} materials`;
  body.replaceChildren();
  list.forEach((m) => {
    const row = T("catalog-row");
    fill(row, {
      name: m.name,
      category: m.category,
      days: `${m.days ?? "TBD"} ${m.note || ""}`.trim(),
      brief: m.brief,
      edit: "Edit",
    });
    row.querySelector("button").dataset.id = m.id;
    body.append(row);
  });
}
CHANGES.catalogRows = INPUTS.catalogRows = catalogRows;

ACTIONS.editMaterial = (el) => {
  if (!authorize("settings.catalog")) return;
  const id = Number(el.dataset.id) || 0,
    m = S.catalog.find((x) => x.id === id) || { category: S.categories[0], name: "", days: null, note: "", fields: [] },
    f = T("material-editor");
  fill(f, { title: `${id ? "Edit" : "Add"} material` });
  fillSelect(f.getElementById("ec"), S.categories, m.category);
  f.getElementById("en").value = m.name;
  f.getElementById("ed").value = m.days ?? "";
  f.getElementById("note").value = m.note;
  f.getElementById("ef").value = m.fields.map((x) => `${x.label} | ${x.required ? "required" : "optional"} | ${x.type}`).join("\n");
  f.querySelector("form").dataset.id = id;
  f.getElementById("delMat").hidden = !id;
  $("editor").replaceChildren(f);
  $("editor").scrollIntoView({ behavior: "smooth" });
};

SUBMITS.saveMaterial = (form) => {
  if (!authorize("settings.catalog")) return;
  const id = Number(form.dataset.id) || 0,
    fields = $("ef")
      .value.split("\n")
      .filter((x) => x.trim())
      .map((x) => {
        const [label, r, type] = x.split("|").map((s) => s.trim());
        return { label, required: r !== "optional", type: FIELD_TYPES.includes(type) ? type : "text" };
      });
  if (fields.some((x) => !x.label)) return toast("Field labels required", true);
  const body = {
    category: $("ec").value,
    name: $("en").value.trim(),
    days: $("ed").value ? Number($("ed").value) : null,
    note: $("note").value,
    fields,
  };
  return saved(id ? PUT("/materials/" + id, body) : POST("/materials", body), "Material saved");
};

/* Delete a material from the catalog. Existing requests keep their own snapshot, so their history is not affected. */
ACTIONS.deleteMaterial = async (el) => {
  if (!authorize("settings.catalog")) return;
  const id = Number(el.closest("form").dataset.id) || 0,
    m = S.catalog.find((x) => x.id === id);
  if (!m || !confirm(`Delete "${m.name}" from the catalog? Existing requests keep their own copy.`)) return;
  await saved(api("DELETE", "/materials/" + id), "Material deleted");
};
