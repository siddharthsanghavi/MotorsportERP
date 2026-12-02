// Manufacturing (machine-shop.html): anyone can request a part to be machined; each job runs through the
// shop checklist; tooling and consumables have order links (main + alternate) and ping the manufacturing
// lead when they run low. Loaded after vehicles.js.

const mfgLeads = () => read("team").filter((m) => (m.leads || []).includes("Manufacturing"));
const isMfgLead = (u = me()) => !!u.id && ((u.leads || []).includes("Manufacturing") || has("Admin", u));
const isShopBoss = (u = me()) => isMfgLead(u) || has("Shop Lead", u);
const partLeadIds = (job) => {
  const p = read("parts").find((x) => x.id === job.partId); if (!p) return [];
  return read("team").filter((m) => (m.leads || []).some((t) => SUBTEAMS[t]?.subsystem === p.subsystem)).map((m) => m.id);
};

// Three shops, each with its own checklist. Steps are [text, who can tick: "lead" = manufacturing lead only,
// "shop" = the assigned worker or the lead]. Status follows the checklist: `at` maps a step index to the status
// reached once it's ticked; `approve` is the lead sign-off step that unlocks the work.
const MFG_PROCESSES = {
  Machining: { worker: "Machinist", machines: ["Manual mill", "Manual lathe", "CNC mill", "Waterjet", "3D printer", "Bandsaw / hand tools"], approve: 2, at: { 3: "In Progress", 4: "Quality Check", 6: "Complete" }, steps: [
    ["[Manufacturing lead will fill this out]", "lead"],
    ["Add part to Fusion Hub in its own folder (or add to existing part folder)", "shop"],
    ["CAM part and get approval after CAMing from the manufacturing lead (in dev parts folder)", "lead"],
    ["Run jobs on associated machine", "shop"],
    ["Deburr & make sure each is in tolerance", "shop"],
    ["Put in labeled baggy & put in middle red cabinet", "shop"],
    ["Tell the responsible lead/engineer and the manufacturing lead in \"part-update\" that it's done", "shop"]] },
  Composites: { worker: "Laminator", machines: ["Composites layup", "Cure oven", "Vacuum pump & bagging", "Bandsaw / hand tools"], approve: 1, at: { 3: "In Progress", 6: "Quality Check", 8: "Complete" }, steps: [
    ["[Manufacturing lead will fill this out]", "lead"],
    ["Ply book / layup schedule (plies, orientations, core) approved by the manufacturing lead", "lead"],
    ["Prep the mold: clean, seal and apply release agent", "shop"],
    ["Cut plies and core to the ply book", "shop"],
    ["Lay up, bag and check the vacuum holds", "shop"],
    ["Cure on the set cycle and log temperature and time", "shop"],
    ["Demold, trim and inspect (voids, dry spots, thickness)", "shop"],
    ["Label it and put it in the middle red cabinet", "shop"],
    ["Tell the responsible lead/engineer and the manufacturing lead in \"part-update\" that it's done", "shop"]] },
  Welding: { worker: "Welder", machines: ["TIG welder", "MIG welder", "Tube notcher", "Bandsaw / hand tools"], approve: 2, at: { 3: "In Progress", 4: "Quality Check", 6: "Complete" }, steps: [
    ["[Manufacturing lead will fill this out]", "lead"],
    ["Cut, notch and clean the tubes / joints; build or check the jig", "shop"],
    ["Fit-up checked and the weld procedure approved by the manufacturing lead", "lead"],
    ["Tack, check alignment, then fully weld", "shop"],
    ["Inspect welds (visual, dye penetrant if needed) and check dimensions against the drawing", "shop"],
    ["Label it and put it in the middle red cabinet", "shop"],
    ["Tell the responsible lead/engineer and the manufacturing lead in \"part-update\" that it's done", "shop"]] }
};
const MFG_NAMES = Object.keys(MFG_PROCESSES);
const procOf = (job) => MFG_PROCESSES[job.process] || MFG_PROCESSES.Machining;
const stepsOf = (job) => procOf(job).steps;
const JOB_STEPS = MFG_PROCESSES.Machining.steps; // older code paths
const statusFor = (job, last) => Object.entries(procOf(job).at).reduce((s, [i, st]) => (last >= Number(i) ? st : s), "Queued");

const jobDone = (job) => (job.checklist || []).filter(Boolean).length;
function canTick(job, k, u = me()) {
  if (!u.id) return false;
  if (stepsOf(job)[k][1] === "lead") return isShopBoss(u);
  return job.ownerId === u.id || isShopBoss(u);
}
function jobChecklistCell(job) {
  const done = jobDone(job); const nextK = (job.checklist || []).findIndex((x) => !x); const cur = nextK < 0 ? (job.checklist || []).length : nextK;
  const items = stepsOf(job).map(([text, who], k) => {
    const s = (job.checklist || [])[k]; const mine = !s && k === cur && canTick(job, k);
    return `<li class="${s ? "done" : ""}${k === cur ? " current" : ""}"><button class="tick" ${mine || (s && canTick(job, k) && k === cur - 1) ? "" : "disabled"} data-op="job-step" data-id="${job.id}" data-step="${k}" aria-label="${s ? "Undo" : "Mark done"}">${s ? "✓" : ""}</button><span>${esc(text)}${who === "lead" ? ' <span class="pill">lead</span>' : ""}${s ? `<small>${esc(memberName(s.by))} · ${esc(s.at.slice(0, 10))}</small>` : ""}</span></li>`;
  }).join("");
  return `<details class="job-check"><summary><span class="progress"><i style="width:${done / stepsOf(job).length * 100}%"></i></span>${done}/${stepsOf(job).length}</summary><ol>${items}</ol></details>`;
}
OPS["job-step"] = (b) => {
  const jobs = read("jobs"); const job = jobs.find((j) => j.id === b.dataset.id); const k = Number(b.dataset.step); if (!job) return;
  const P = procOf(job); const S = P.steps; const startAt = Number(Object.keys(P.at)[0]);
  job.checklist = S.map((_, i) => (job.checklist || [])[i] || null);
  if (!canTick(job, k)) return flash(S[k][1] === "lead" ? "Only the manufacturing lead can sign off this step." : `Only the ${P.worker.toLowerCase()} or the manufacturing lead can tick this.`);
  if (job.checklist[k]) { job.checklist[k] = null; logEvent(`unticked "${S[k][0]}" on ${job.name}`); }
  else {
    if (k > 0 && !job.checklist[k - 1]) return flash("Do the steps in order.");
    if (k === 0 && !job.ownerId) return flash(`Assign a ${P.worker.toLowerCase()} first (Edit the job).`);
    if (k === startAt) { const err = EXT.before.map((f) => f("advance", "jobs", { ...job, status: "Queued" })).find(Boolean); if (err) return flash(err); }
    job.checklist[k] = { by: me().id, at: new Date().toISOString() }; logEvent(`ticked "${S[k][0]}" on ${job.name}`);
    if (k === 0 && job.ownerId) notify(job.ownerId, `${job.process || "Machining"} job for you: ${job.name}`);
    if (k === P.approve) notify(job.ownerId, `Approved: ${job.name}. Go ahead.`);
    if (k === S.length - 1) notify([job.createdBy, ...partLeadIds(job), ...mfgLeads().map((m) => m.id)], `part-update: ${job.name} is done and in the middle red cabinet`);
  }
  const last = job.checklist.reduce((m, s, i) => (s ? i : m), -1);
  job.status = statusFor(job, last);
  write("jobs", jobs); renderAll();
};

// New requests go to the manufacturing lead.
function notifyNewRequests() {
  const jobs = read("jobs"); const fresh = jobs.filter((j) => !j.leadNotified); if (!fresh.length) return;
  fresh.forEach((j) => { j.leadNotified = true; if (j.createdBy) notify(mfgLeads().map((m) => m.id), `${j.process || "Machining"} request: ${j.name} from ${memberName(j.createdBy)}${j.dueDate ? `, needed by ${j.dueDate}` : ""}`); });
  write("jobs", jobs);
}
EXT.inbox.push((u) => [
  ...(isMfgLead(u) ? read("jobs").filter((j) => j.status !== "Complete" && !(j.checklist || [])[0]).map((j) => `Manufacturing: fill out the request for ${j.name}`) : []),
  ...(isMfgLead(u) ? read("jobs").filter((j) => { const a = procOf(j).approve; return (j.checklist || [])[a - 1] && !(j.checklist || [])[a]; }).map((j) => `${j.process || "Machining"}: approve ${j.name} (${stepsOf(j)[procOf(j).approve][0].split(" ").slice(0, 4).join(" ")}…)`) : []),
  ...read("jobs").filter((j) => j.ownerId === u.id && j.status !== "Complete" && (j.checklist || [])[0]).map((j) => `${j.process || "Machining"}: ${j.name} is at step ${jobDone(j) + 1} of ${stepsOf(j).length}`),
  ...(isMfgLead(u) ? lowItems().filter((i) => !i.reorderPurchaseId).map((i) => `Low stock: ${i.name} (${i.qty} left, min ${i.minQty})`) : [])
]);
// Leaders can edit jobs too (to assign the machinist and machine).
const _canEdit = canEdit;
canEdit = (key, row) => (key === "jobs" && row && isShopBoss()) || _canEdit(key, row);
// Status follows the checklist, so there is no separate Advance button on jobs.
EXT.can.push((action, key) => (key === "jobs" && action === "advance") ? false : undefined);

// ---------------------------------------------------------------------
// Tooling & consumables.
// ---------------------------------------------------------------------
const COUNTED = (i) => !["Tool", "Safety gear"].includes(i.kind);
const lowItems = () => read("stock").filter((i) => COUNTED(i) && Number(i.minQty) && Number(i.qty) <= Number(i.minQty));
const link = (url, text) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text);
function renderMfgStock() {
  const items = read("stock").filter((i) => ["Tooling", "Consumable"].includes(i.kind)).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  $("#mfg-stock-body").innerHTML = items.map((i) => {
    const low = Number(i.minQty) && Number(i.qty) <= Number(i.minQty);
    const order = [i.vendor || i.orderUrl ? link(i.orderUrl, i.vendor || "Order") : "", i.altVendor || i.altUrl ? `<span class="hint">alt: ${link(i.altUrl, i.altVendor || "link")}</span>` : ""].filter(Boolean).join("<br>") || '<span class="hint">—</span>';
    const acts = [`<button class="link" data-op="use" data-id="${i.id}">Use</button>`, low && !i.reorderPurchaseId ? `<button class="link" data-op="reorder" data-id="${i.id}">Reorder</button>` : "", canEdit("stock", i) ? `<button class="link" data-op="edit" data-key="stock" data-id="${i.id}">Edit</button>` : ""].join("");
    return `<tr><td><strong>${esc(i.name)}</strong></td><td>${esc(i.kind)}</td><td>${esc(i.location || "—")}</td><td class="mono ${low ? "overdue-text" : ""}">${esc(i.qty)}${i.minQty ? ` <span class="hint">/ min ${esc(i.minQty)}</span>` : ""}${i.reorderPurchaseId ? `<div class="hint">reorder requested</div>` : ""}</td><td>${order}</td><td>${acts}</td></tr>`;
  }).join("");
  $("#mfg-stock-empty").style.display = items.length ? "none" : "block";
  $("#mfg-stock-form").classList.toggle("hidden", !can("create", "stock"));
}
// Ping the manufacturing lead once when an item drops to its minimum; reset when it's back above.
function checkLowStock() {
  const list = read("stock"); let changed = false;
  list.forEach((i) => {
    const low = COUNTED(i) && Number(i.minQty) && Number(i.qty) <= Number(i.minQty);
    if (low && !i.lowPinged) { i.lowPinged = true; changed = true; notify(mfgLeads().map((m) => m.id), `Low stock: ${i.name} is down to ${i.qty} (min ${i.minQty}). Reorder from ${i.vendor || "the usual vendor"}${i.altVendor ? ` or ${i.altVendor}` : ""}.`); }
    if (!low && i.lowPinged) { i.lowPinged = false; changed = true; }
  });
  if (changed) write("stock", list);
}
$("#mfg-stock-form").addEventListener("submit", (e) => {
  e.preventDefault(); if (!can("create", "stock")) return;
  const v = Object.fromEntries(new FormData(e.target));
  write("stock", [...read("stock"), { ...v, id: id(), checkouts: [], training: "", createdBy: me().id, createdAt: new Date().toISOString() }]);
  logEvent(`added ${v.name} to ${v.kind.toLowerCase()}`); e.target.reset(); renderAll();
});
const _jobFields = EDIT_FIELDS.jobs;
EDIT_FIELDS.jobs = (row) => { const P = procOf(row); return _jobFields(row).map((f) => f[0] === "ownerId" ? ["ownerId", P.worker, "member"] : f[0] === "machine" ? ["machine", row.process === "Machining" || !row.process ? "Machine" : "Equipment", "select", ["", ...P.machines]] : f).concat([["process", "Shop", "select", MFG_NAMES]]); };
const _stockFields = EDIT_FIELDS.stock;
EDIT_FIELDS.stock = (row) => _stockFields(row).map((f) => f[0] === "kind" ? ["kind", "Kind", "select", ["Tool", "Tooling", "Consumable", "Spare part", "Safety gear"]] : f).concat([["orderUrl", "Order link", "url"], ["altVendor", "Alternate vendor", "text"], ["altUrl", "Alternate order link", "url"]]);

// Demo: order links on the shop consumables, some tooling, and the checklist part-way through on the demo jobs.
EXT.seeds.push((team) => {
  const stock = read("stock"); const by = mfgLeads()[0]?.id || team[0].id;
  const extra = { "M6×20 12.9 bolts": ["Fastenal", "McMaster-Carr"], "Safety wire 0.032\"": ["McMaster-Carr", "Aircraft supply shop"], "Nitrile gloves (box)": ["", "Hardware store"] };
  stock.forEach((i) => { const x = extra[i.name]; if (x) { i.altVendor = x[1]; } });
  stock.push(...[["6 mm 3-flute carbide end mill", "4", "3", "Tooling drawer T1"], ["10 mm 3-flute carbide end mill", "2", "2", "Tooling drawer T1"], ["CCMT 06 turning inserts (10)", "5", "2", "Lathe drawer"], ["M5 nyloc nuts", "120", "50", "Bin F-04"]].map(([name, qty, minQty, location], k) => ({ id: id(), name, kind: k < 3 ? "Tooling" : "Consumable", qty, minQty, location, unitCost: k < 3 ? "24" : "0.08", vendor: k < 3 ? "Tooling supplier" : "Fastenal", altVendor: k < 3 ? "Industrial supply" : "McMaster-Carr", training: "", checkouts: [], createdBy: by, createdAt: new Date().toISOString() })));
  write("stock", stock);
  const jobs = read("jobs"); const at = (d) => ({ by, at: new Date(Date.now() - d * 864e5).toISOString() });
  const shop = (sub) => team.find((m) => (m.subteams || []).includes(sub))?.id || by;
  jobs.forEach((j) => { j.process = /weld/i.test(j.machine || "") || /TIG/.test(j.machine || "") ? "Welding" : /composite/i.test(j.machine || "") ? "Composites" : "Machining"; });
  jobs.push({ id: id(), name: "Front wing endplates", process: "Composites", qty: "2", material: "Carbon pre-preg, 3 plies 0/90", machine: "Composites layup", ownerId: shop("Composites"), dueDate: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10), priority: "Normal", notes: "Use the aluminium tool from last season.", status: "Queued", createdBy: shop("Aerodynamics"), createdAt: new Date().toISOString() },
    { id: id(), name: "Rear roll hoop bracing", process: "Welding", qty: "1", material: "4130 tube 25.4 × 1.65", machine: "TIG welder", ownerId: shop("Frame"), dueDate: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), priority: "High", notes: "Jig is on the frame table.", status: "Queued", createdBy: shop("Frame"), createdAt: new Date().toISOString() });
  const progress = { Machining: [4, 0, 5], Composites: [5], Welding: [3] }; const seen = {};
  jobs.forEach((j) => { const n = seen[j.process] = (seen[j.process] ?? -1) + 1; const steps = progress[j.process][n] ?? 0; j.checklist = stepsOf(j).map((_, k) => (k < steps ? at(8 - k) : null)); j.leadNotified = true; j.status = statusFor(j, steps - 1); });
  write("jobs", jobs);
});

// The queue: one card per job with its checklist open, like the shop's planner board.
let mfgTab = MFG_NAMES.includes(new URLSearchParams(location.search).get("process")) ? new URLSearchParams(location.search).get("process") : "Machining";
function renderMfgTabs() {
  const all = read("jobs"); const open = (p) => all.filter((j) => (j.process || "Machining") === p && j.status !== "Complete").length;
  $("#mfg-tabs").innerHTML = MFG_NAMES.map((p) => `<button type="button" role="tab" aria-selected="${p === mfgTab}" class="${p === mfgTab ? "active" : ""}" data-mfg-tab="${p}">${p} <span class="count">${open(p)}</span></button>`).join("");
  const P = MFG_PROCESSES[mfgTab];
  $("#job-form-title").textContent = `Request a part: ${mfgTab.toLowerCase()}`;
  $("#job-form-hint").textContent = `Anyone can ask. The manufacturing lead assigns the ${P.worker.toLowerCase()} and ${mfgTab === "Machining" ? "machine" : "equipment"}, and the job then follows the ${mfgTab.toLowerCase()} checklist (${P.steps.length} steps).`;
  const proc = $("#job-process"); if (proc.id) proc.value = mfgTab;
  $("#jobs-title").textContent = `${mfgTab} queue`; $("#jobs-empty").textContent = `No ${mfgTab.toLowerCase()} requests yet.`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mfg-tab]"); if (!b) return; mfgTab = b.dataset.mfgTab;
  history.replaceState(null, "", location.pathname + (mfgTab === "Machining" ? "" : `?process=${mfgTab}`)); renderAll();
});
renderJobs = function () {
  renderMfgTabs();
  const jobs = read("jobs").filter((j) => (j.process || "Machining") === mfgTab).sort((a, b) => (a.status === "Complete") - (b.status === "Complete") || String(a.dueDate).localeCompare(String(b.dueDate))); const today = todayISO();
  $("#jobs-body").innerHTML = jobs.map((job) => {
    const S = stepsOf(job); const P = procOf(job); const done = jobDone(job); const cur = S.findIndex((_, k) => !(job.checklist || [])[k]);
    const steps = S.map(([text, who], k) => {
      const s = (job.checklist || [])[k]; const canDo = !s && k === cur && canTick(job, k); const canUndo = s && k === (cur < 0 ? S.length : cur) - 1 && canTick(job, k);
      return `<li class="${s ? "done" : ""}${k === cur ? " current" : ""}"><button class="tick" ${canDo || canUndo ? "" : "disabled"} data-op="job-step" data-id="${job.id}" data-step="${k}" aria-label="${s ? "Undo" : "Mark done"}: ${esc(text)}">${s ? "✓" : ""}</button><span>${esc(text)}${who === "lead" ? ' <span class="pill">lead</span>' : ""}${s ? `<small>${esc(memberName(s.by))} · ${esc(s.at.slice(0, 10))}</small>` : ""}</span></li>`;
    }).join("");
    return `<article class="job-card ${job.status === "Complete" ? "complete" : ""}"><header><div><h3>${esc(job.name)}${Number(job.qty) > 1 ? ` <span class="hint">×${esc(job.qty)}</span>` : ""}</h3>
      <div class="hint">${linkLine(job)}${job.createdBy ? ` requested by ${esc(memberName(job.createdBy))}` : ""}${job.cadUrl ? ` · <a href="${esc(job.cadUrl)}" target="_blank" rel="noopener">CAD</a>` : ""}</div>
      <div class="job-meta"><span>${P.worker}: <b>${esc(job.ownerId ? memberName(job.ownerId) : "not assigned")}</b></span><span>${job.process === "Machining" || !job.process ? "Machine" : "Equipment"}: <b>${esc(job.machine || "—")}</b></span>${job.material ? `<span>Material: <b>${esc(job.material)}</b></span>` : ""}<span class="${job.dueDate && job.dueDate < today && job.status !== "Complete" ? "overdue-text" : ""}">Due ${esc(job.dueDate || "—")}</span><span class="priority ${esc(String(job.priority).toLowerCase())}">${esc(job.priority || "")}</span><span class="status">${esc(job.status)}</span></div>
      ${job.notes ? `<p class="hint">${esc(job.notes)}</p>` : ""}</div><div class="row-actions">${actions("jobs", job)}</div></header>
      <div class="checklist"><div class="checklist-head"><strong>Checklist (${done} of ${S.length} items done)</strong><span class="progress"><i style="width:${done / S.length * 100}%"></i></span></div><ol>${steps}</ol></div></article>`;
  }).join("");
  $("#jobs-empty").style.display = jobs.length ? "none" : "block";
};
EXT.renders.push(() => { notifyNewRequests(); checkLowStock(); }, ["#mfg-stock-body", renderMfgStock]);
