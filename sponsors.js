// Sponsors: outreach CRM for companies (sponsorships, in-kind and shop tours), ported from ClubCRM.
// Companies move through a pipeline board; each has contacts (as a reporting tree), an activity feed,
// a next step with a due date, capability tags, and cold-email drafts from templates the team edits.
// Runs on localStorage like the rest of the app. Loaded after design.js.
Object.assign(KEYS, { sponsors: "motorsport-erp-sponsors", contacts: "motorsport-erp-contacts", outreach: "motorsport-erp-outreach", emailTemplates: "motorsport-erp-email-templates" });
nouns.sponsors = "company"; nouns.contacts = "contact"; nouns.outreach = "activity";

// Stage and the chance it closes, for the weighted pipeline.
const SPONSOR_STAGES = [["Prospect", 0.05], ["Contacted", 0.15], ["Meeting", 0.35], ["Proposal", 0.6], ["Committed", 0.9], ["Received", 1], ["Lost", 0]];
const STAGE_NAMES = SPONSOR_STAGES.map(([s]) => s);
const stageProb = (s) => (SPONSOR_STAGES.find(([n]) => n === s) || [0, 0])[1];
const DEAL_KINDS = ["Sponsorship", "In-kind", "Shop tour", "Event", "Other"];
const SPONSOR_TIERS = ["", "Title", "Gold", "Silver", "Bronze", "Supporter"];
const CONTACT_ROLES = ["", "Decision maker", "Champion", "Influencer", "Gatekeeper", "Alumni"];
const ACTIVITY_TYPES = ["Email", "Call", "Meeting", "Tour", "Note"];
const CAPABILITIES = ["Machining", "Composites", "Electronics", "Software", "Materials", "Fasteners", "Tires", "Logistics", "Funding", "Manufacturing", "Testing"];

const sponsors = () => read("sponsors");
const sponsorById = (cid) => sponsors().find((c) => c.id === cid);
const sponsorName = (cid) => sponsorById(cid)?.name || "—";
// Business team, leads and above edit the CRM; anyone can log an activity.
const canEditSponsors = (u = me()) => !!u.id && (isLeadPlus(u) || (u.subteams || []).includes("Business") || u.title === "Business Lead");

EXT.can.push((action, key, row, u) => {
  if (!["sponsors", "contacts", "outreach", "emailTemplates"].includes(key)) return undefined;
  if (key === "outreach") return action === "create" || own(row, u) || canEditSponsors(u);
  if (key === "sponsors" && action === "delete") return isLeader(u) || has("Admin", u);
  return canEditSponsors(u) || (action !== "create" && own(row, u));
});

const SPONSOR_FIELDS = () => [["name", "Company", "text"], ["website", "Website", "text"], ["industry", "Industry", "text"], ["city", "City / state", "text"],
  ["stage", "Stage", "select", STAGE_NAMES], ["kind", "Ask", "select", DEAL_KINDS], ["tier", "Tier", "select", SPONSOR_TIERS], ["amount", "Amount ($, cash or in-kind value)", "number"],
  ["closeDate", "Expected close", "date"], ["ownerId", "Owner", "member"], ["nextStep", "Next step", "text"], ["nextDate", "Next step due", "date"],
  ["capabilities", "Capabilities (comma separated)", "text"], ["notes", "Notes", "textarea"]];
const CONTACT_FIELDS = (companyId, cid) => [["name", "Name", "text"], ["title", "Job title", "text"], ["email", "Email", "text"], ["phone", "Phone", "text"],
  ["companyId", "Company", "select", [["", "— None —"], ...[...sponsors()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => [c.id, c.name])]],
  ["reportsTo", "Reports to", "select", [["", "— Nobody —"], ...read("contacts").filter((x) => x.companyId === companyId && x.id !== cid).map((x) => [x.id, x.name])]],
  ["role", "Deal role", "select", CONTACT_ROLES], ["notes", "Notes", "textarea"]];

const tagsOf = (c) => String(c.capabilities || "").split(",").map((t) => t.trim()).filter(Boolean);
const siteUrl = (w) => { const s = String(w || "").trim(); if (!s) return ""; return safeUrl(s) || (/^[\w.-]+\.[a-z]{2,}/i.test(s) ? `https://${s}` : ""); };
const isOpen = (c) => !["Received", "Lost"].includes(c.stage);
const overdue = (c) => isOpen(c) && c.nextDate && c.nextDate <= todayISO();
const lastTouch = (cid) => read("outreach").filter((a) => a.companyId === cid).map((a) => a.date).sort().pop() || "";

function saveSponsor(values, existing) {
  const name = String(values.name ?? existing?.name ?? "").trim(); if (!name) { flash("A company needs a name."); return null; }
  const clash = sponsors().find((c) => c.name.toLowerCase() === name.toLowerCase() && c.id !== existing?.id); if (clash) { flash(`${clash.name} is already in the list.`); return null; }
  const list = sponsors();
  if (existing) {
    const row = list.find((c) => c.id === existing.id); const was = row.stage; Object.assign(row, values, { name, updatedAt: new Date().toISOString() }); write("sponsors", list);
    if (was !== row.stage) addActivity(row.id, { type: "Note", note: `Stage: ${was} → ${row.stage}`, auto: true });
    logEvent(`edited sponsor "${name}"`); return row;
  }
  const row = { id: id(), stage: "Prospect", kind: "Sponsorship", ...values, name, createdBy: me().id, createdAt: new Date().toISOString() };
  write("sponsors", [...list, row]); logEvent(`added sponsor "${name}"`); return row;
}
function addActivity(companyId, a) {
  write("outreach", [...read("outreach"), { id: id(), companyId, contactId: "", type: "Note", date: todayISO(), note: "", ...a, createdBy: me().id, createdAt: new Date().toISOString() }]);
}
function setStage(cid, stage) {
  const c = sponsorById(cid); if (!c || c.stage === stage) return;
  if (!can("edit", "sponsors", c)) return flash("Only the business team and leads can move companies.");
  saveSponsor({ stage }, c);
  if (stage === "Received") notify(read("team").filter((m) => isLeadPlus(m)).map((m) => m.id), `Sponsor money received: ${c.name}${c.amount ? ` · ${money(c.amount)}` : ""}. Record it on the Budget page.`);
  renderAll();
}

// ----- Page -----
const SPONSOR_VIEWS = [["pipeline", "Pipeline"], ["companies", "Companies"], ["contacts", "Contacts"], ["followups", "Follow-ups"], ["activity", "Activity"], ["templates", "Email templates"]];
const sponsorView = () => { const v = new URLSearchParams(location.search).get("view"); return SPONSOR_VIEWS.some(([k]) => k === v) ? v : "pipeline"; };
const openCompany = () => new URLSearchParams(location.search).get("company") || "";
const goSponsors = (params) => { const q = new URLSearchParams(location.search); Object.entries(params).forEach(([k, v]) => (v ? q.set(k, v) : q.delete(k))); history.pushState(null, "", `?${q}`); renderSponsors(); };
window.addEventListener("popstate", () => { if (onPage("#sponsors-root")) renderSponsors(); });
let sponsorQuery = ""; let sponsorStageFilter = ""; let sponsorTag = "";

function renderSponsors() {
  const root = $("#sponsors-root"); const all = sponsors(); const view = sponsorView(); const edit = canEditSponsors();
  const open = all.filter(isOpen); const weighted = open.reduce((t, c) => t + Number(c.amount || 0) * stageProb(c.stage), 0);
  const received = all.filter((c) => c.stage === "Received").reduce((t, c) => t + Number(c.amount || 0), 0);
  $("#sponsor-stats").innerHTML = [["Open deals", open.length], ["Pipeline (weighted)", money(weighted)], ["Received this season", money(received)], ["Follow-ups due", all.filter(overdue).length]]
    .map(([l, v]) => `<div class="mini-stat"><span>${l}</span><strong>${v}</strong></div>`).join("");
  $("#sponsor-tabs").innerHTML = SPONSOR_VIEWS.map(([k, l]) => `<button class="${k === view && !openCompany() ? "active" : ""}" data-op="sponsor-view" data-view="${k}">${l}${k === "followups" && all.filter(overdue).length ? ` <span class="pill warn">${all.filter(overdue).length}</span>` : ""}</button>`).join("");
  $("#sponsor-add").style.display = edit ? "" : "none";
  const cid = openCompany(); if (cid && sponsorById(cid)) { root.innerHTML = companyPage(sponsorById(cid)); return; }
  root.innerHTML = { pipeline: pipelineBoard, companies: companyTable, contacts: contactTable, followups: followups, activity: activityAll, templates: templatesView }[view]();
}

function pipelineBoard() {
  const all = sponsors(); const edit = canEditSponsors();
  return `<p class="hint">${edit ? "Drag a card to another column to move it." : "Only the business team and leads can move cards."} The weighted total multiplies each deal by its stage's chance of closing.</p>
  <div class="pipeline">${SPONSOR_STAGES.map(([stage, p]) => { const cards = all.filter((c) => c.stage === stage); const tot = cards.reduce((t, c) => t + Number(c.amount || 0), 0);
    return `<section class="pipe-col" data-stage="${stage}"><header><strong>${stage}</strong><span class="hint">${cards.length} · ${money(tot)}${p && p < 1 ? ` · ${Math.round(p * 100)}%` : ""}</span></header>
      ${cards.map((c) => `<article class="pipe-card${overdue(c) ? " due" : ""}" draggable="${edit}" data-id="${c.id}"><button class="link" data-op="sponsor-open" data-id="${c.id}"><strong>${esc(c.name)}</strong></button>
        <div class="hint">${esc(c.kind || "")}${c.amount ? ` · ${money(c.amount)}` : ""}${c.tier ? ` · ${esc(c.tier)}` : ""}</div>
        ${c.nextStep ? `<div class="pipe-next">${overdue(c) ? "⚠ " : ""}${esc(c.nextStep)}${c.nextDate ? ` <span class="hint">${esc(c.nextDate)}</span>` : ""}</div>` : ""}
        ${c.ownerId ? `<div class="hint">${esc(memberName(c.ownerId))}</div>` : ""}</article>`).join("") || '<p class="hint empty-col">—</p>'}</section>`; }).join("")}</div>`;
}

function companyTable() {
  const tags = [...new Set(sponsors().flatMap(tagsOf))].sort();
  const list = [...sponsors()].sort((a, b) => a.name.localeCompare(b.name)).filter((c) => (!sponsorStageFilter || c.stage === sponsorStageFilter) && (!sponsorTag || tagsOf(c).includes(sponsorTag)) && (!sponsorQuery || [c.name, c.industry, c.city, c.notes, c.capabilities].join(" ").toLowerCase().includes(sponsorQuery)));
  return `<div class="filters crm-filters"><input id="sponsor-search" type="search" placeholder="Search companies" value="${esc(sponsorQuery)}" /><select id="sponsor-stage"><option value="">All stages</option>${STAGE_NAMES.map((s) => `<option ${s === sponsorStageFilter ? "selected" : ""}>${s}</option>`).join("")}</select><select id="sponsor-tag"><option value="">All capabilities</option>${tags.map((t) => `<option ${t === sponsorTag ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
    ${canEditSponsors() ? `<button class="secondary" data-op="sponsor-import">Import CSV</button>` : ""}<button class="secondary" data-op="sponsor-export">Export CSV</button></div>
  <div class="table-wrap"><table><thead><tr><th>Company</th><th>Stage</th><th>Ask</th><th>Amount</th><th>Next step</th><th>Last touch</th><th>Owner</th></tr></thead><tbody>
  ${list.map((c) => `<tr class="${overdue(c) ? "row-warn" : ""}"><td><button class="link" data-op="sponsor-open" data-id="${c.id}"><strong>${esc(c.name)}</strong></button>${tagsOf(c).length ? `<div>${tagsOf(c).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}</td>
    <td><span class="status">${esc(c.stage)}</span></td><td>${esc(c.kind || "")}${c.tier ? ` · ${esc(c.tier)}` : ""}</td><td class="mono">${c.amount ? money(c.amount) : "—"}</td>
    <td>${esc(c.nextStep || "")}${c.nextDate ? `<div class="hint">${overdue(c) ? "⚠ " : ""}${esc(c.nextDate)}</div>` : ""}</td><td>${esc(lastTouch(c.id) || "—")}</td><td>${c.ownerId ? esc(memberName(c.ownerId)) : "—"}</td></tr>`).join("")}
  </tbody></table></div>${list.length ? "" : '<p class="empty" style="display:block">No companies match.</p>'}`;
}

function contactTable() {
  const cs = [...read("contacts")].sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Company</th><th>Title</th><th>Role</th><th>Email / phone</th><th></th></tr></thead><tbody>
  ${cs.map((x) => `<tr><td><strong>${esc(x.name)}</strong></td><td>${x.companyId ? `<button class="link" data-op="sponsor-open" data-id="${x.companyId}">${esc(sponsorName(x.companyId))}</button>` : "—"}</td><td>${esc(x.title || "")}</td><td>${esc(x.role || "")}</td>
    <td>${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ""}${x.phone ? `<div>${esc(x.phone)}</div>` : ""}</td><td>${can("edit", "contacts", x) ? `<button class="link" data-op="contact-edit" data-id="${x.id}">Edit</button>` : ""}</td></tr>`).join("")}
  </tbody></table></div>${cs.length ? "" : '<p class="empty" style="display:block">No contacts yet. Open a company to add people.</p>'}`;
}

function followups() {
  const list = sponsors().filter((c) => isOpen(c) && c.nextDate).sort((a, b) => a.nextDate.localeCompare(b.nextDate));
  const none = sponsors().filter((c) => isOpen(c) && !c.nextDate);
  return `<h3>Scheduled</h3><ul class="crm-list">${list.map((c) => `<li class="${overdue(c) ? "due" : ""}"><span class="mono">${esc(c.nextDate)}</span><button class="link" data-op="sponsor-open" data-id="${c.id}">${esc(c.name)}</button><span>${esc(c.nextStep || "Follow up")}</span><span class="hint">${c.ownerId ? esc(memberName(c.ownerId)) : "No owner"}</span></li>`).join("") || '<li class="hint">Nothing scheduled.</li>'}</ul>
    ${none.length ? `<h3>Open deals with no next step</h3><ul class="crm-list">${none.map((c) => `<li><span class="status">${esc(c.stage)}</span><button class="link" data-op="sponsor-open" data-id="${c.id}">${esc(c.name)}</button></li>`).join("")}</ul>` : ""}`;
}

const activityRow = (a, showCompany) => `<li class="act act-${a.type.toLowerCase()}"><span class="act-type">${esc(a.type)}</span><div><div>${showCompany ? `<button class="link" data-op="sponsor-open" data-id="${a.companyId}">${esc(sponsorName(a.companyId))}</button> · ` : ""}${a.contactId ? `with ${esc(read("contacts").find((x) => x.id === a.contactId)?.name || "—")} · ` : ""}<span class="hint">${esc(a.date)} · ${esc(memberName(a.createdBy))}</span></div><div class="act-note">${esc(a.note)}</div></div>${can("delete", "outreach", a) && !a.auto ? `<button class="link danger" data-op="activity-del" data-id="${a.id}" aria-label="Delete activity">✕</button>` : ""}</li>`;
function activityAll() { const acts = [...read("outreach")].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, 100); return `<ul class="act-feed">${acts.map((a) => activityRow(a, true)).join("") || '<li class="hint">No activity yet.</li>'}</ul>`; }

function contactTree(cid) {
  const cs = read("contacts").filter((x) => x.companyId === cid);
  const node = (x) => { const kids = cs.filter((k) => k.reportsTo === x.id); return `<li><div class="contact-node"><strong>${esc(x.name)}</strong>${x.title ? ` · ${esc(x.title)}` : ""}${x.role ? ` <span class="tag">${esc(x.role)}</span>` : ""}
    <div class="hint">${x.email ? `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>` : ""}${x.phone ? ` · ${esc(x.phone)}` : ""}</div>${can("edit", "contacts", x) ? `<button class="link" data-op="contact-edit" data-id="${x.id}">Edit</button>` : ""}</div>${kids.length ? `<ul>${kids.map(node).join("")}</ul>` : ""}</li>`; };
  const roots = cs.filter((x) => !x.reportsTo || !cs.some((k) => k.id === x.reportsTo));
  return roots.length ? `<ul class="contact-tree">${roots.map(node).join("")}</ul>` : '<p class="hint">No contacts yet.</p>';
}

function companyPage(c) {
  const edit = can("edit", "sponsors", c); const url = siteUrl(c.website); const cs = read("contacts").filter((x) => x.companyId === c.id);
  const acts = read("outreach").filter((a) => a.companyId === c.id).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  return `<button class="crumb-up" data-op="sponsor-view" data-view="${sponsorView()}">← Back</button>
  <div class="company-head"><div><h2>${esc(c.name)}</h2><p class="hint">${[c.industry, c.city].filter(Boolean).map(esc).join(" · ")}${url ? ` · <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(String(c.website).replace(/^https?:\/\//, ""))}</a>` : ""}</p>
    <div>${tagsOf(c).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div></div>
    <div class="company-actions">${edit ? `<select data-op-change="sponsor-stage" data-id="${c.id}" aria-label="Stage">${STAGE_NAMES.map((s) => `<option ${s === c.stage ? "selected" : ""}>${s}</option>`).join("")}</select><button class="secondary" data-op="sponsor-edit" data-id="${c.id}">Edit</button>` : `<span class="status">${esc(c.stage)}</span>`}
    ${can("delete", "sponsors", c) ? `<button class="ghost danger-text" data-op="sponsor-del" data-id="${c.id}">Delete</button>` : ""}</div></div>
  <div class="mini-stats">${[["Ask", `${esc(c.kind || "—")}${c.tier ? ` · ${esc(c.tier)}` : ""}`], ["Amount", c.amount ? money(c.amount) : "—"], ["Expected close", esc(c.closeDate || "—")], ["Owner", c.ownerId ? esc(memberName(c.ownerId)) : "—"]].map(([l, v]) => `<div class="mini-stat"><span>${l}</span><strong>${v}</strong></div>`).join("")}</div>
  ${c.nextStep || c.nextDate ? `<p class="next-step${overdue(c) ? " due" : ""}"><b>Next step:</b> ${esc(c.nextStep || "Follow up")}${c.nextDate ? ` · due ${esc(c.nextDate)}` : ""}</p>` : ""}
  ${c.notes ? `<p class="company-notes">${esc(c.notes)}</p>` : ""}
  <div class="company-grid">
    <section><div class="list-header"><h3>People</h3>${edit ? `<button class="secondary" data-op="contact-add" data-id="${c.id}">+ Add contact</button>` : ""}</div>${contactTree(c.id)}
      <h3>Cold email</h3><div class="cold-email"><select id="tpl-pick">${read("emailTemplates").map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select><select id="tpl-contact">${cs.filter((x) => x.email).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("") || "<option value=''>No contact with an email</option>"}</select><button class="secondary" data-op="email-draft" data-id="${c.id}">Draft email</button></div>
      <p class="hint">Fills in the template and opens your mail app. Sending logs an Email activity.</p></section>
    <section><h3>Activity</h3>
      <form id="activity-form" class="activity-composer" data-company="${c.id}"><select name="type">${ACTIVITY_TYPES.map((t) => `<option>${t}</option>`).join("")}</select><select name="contactId"><option value="">— Contact —</option>${cs.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select><input name="date" type="date" value="${todayISO()}" /><textarea name="note" rows="2" maxlength="2000" placeholder="What happened? What did they say?" required></textarea><button>Log activity</button></form>
      <ul class="act-feed">${acts.map((a) => activityRow(a, false)).join("") || '<li class="hint">Nothing logged yet.</li>'}</ul></section>
  </div>`;
}

function templatesView() {
  const edit = canEditSponsors();
  return `<p class="hint">Placeholders: <code>{first}</code> <code>{name}</code> <code>{company}</code> <code>{me}</code> <code>{team}</code>.</p>
  ${edit ? `<button class="secondary" data-op="tpl-add">+ New template</button>` : ""}
  <div class="tpl-list">${read("emailTemplates").map((t) => `<article class="card tpl"><div class="list-header"><h3>${esc(t.name)}</h3>${edit ? `<div><button class="link" data-op="tpl-edit" data-id="${t.id}">Edit</button> <button class="link danger" data-op="tpl-del" data-id="${t.id}">Delete</button></div>` : ""}</div><p><b>Subject:</b> ${esc(t.subject)}</p><pre class="tpl-body">${esc(t.body)}</pre></article>`).join("") || '<p class="hint">No templates yet.</p>'}</div>`;
}

// ----- Actions -----
OPS["sponsor-view"] = (b) => goSponsors({ view: b.dataset.view, company: "" });
OPS["sponsor-open"] = (b) => { if (!onPage("#sponsors-root")) { location.href = `sponsors.html?company=${b.dataset.id}`; return; } goSponsors({ company: b.dataset.id }); };
OPS["sponsor-add"] = () => openForm("Add a company", SPONSOR_FIELDS(), { stage: "Prospect", kind: "Sponsorship", ownerId: me().id }, (v) => { const r = saveSponsor(v); if (r) goSponsors({ company: r.id }); });
OPS["sponsor-edit"] = (b) => { const c = sponsorById(b.dataset.id); openForm(`Edit ${c.name}`, SPONSOR_FIELDS(), c, (v) => { if (saveSponsor(v, c)) renderAll(); }); };
OPS["sponsor-del"] = (b) => { const c = sponsorById(b.dataset.id); if (!confirm(`Delete ${c.name}, its contacts and activity? This can't be undone.`)) return;
  write("sponsors", sponsors().filter((x) => x.id !== c.id)); write("contacts", read("contacts").filter((x) => x.companyId !== c.id)); write("outreach", read("outreach").filter((x) => x.companyId !== c.id));
  logEvent(`deleted sponsor "${c.name}"`); goSponsors({ company: "" }); };
OPS["contact-add"] = (b) => openForm("Add a contact", CONTACT_FIELDS(b.dataset.id), { companyId: b.dataset.id }, (v) => { if (!v.name.trim()) return flash("A contact needs a name.");
  write("contacts", [...read("contacts"), { id: id(), ...v, createdBy: me().id, createdAt: new Date().toISOString() }]); renderAll(); });
OPS["contact-edit"] = (b) => { const x = read("contacts").find((k) => k.id === b.dataset.id);
  openForm(`Edit ${x.name}`, [...CONTACT_FIELDS(x.companyId, x.id), ["remove", "Remove this contact", "checkbox"]], x, (v) => { const list = read("contacts");
    if (v.remove) { write("contacts", list.filter((k) => k.id !== x.id).map((k) => (k.reportsTo === x.id ? { ...k, reportsTo: x.reportsTo || "" } : k))); }
    else { delete v.remove; Object.assign(list.find((k) => k.id === x.id), v); write("contacts", list); } renderAll(); }); };
OPS["activity-del"] = (b) => { write("outreach", read("outreach").filter((a) => a.id !== b.dataset.id)); renderAll(); };
OPS["tpl-add"] = () => openForm("New email template", [["name", "Name", "text"], ["subject", "Subject", "text"], ["body", "Body", "textarea"]], {}, (v) => { write("emailTemplates", [...read("emailTemplates"), { id: id(), ...v }]); renderAll(); });
OPS["tpl-edit"] = (b) => { const t = read("emailTemplates").find((x) => x.id === b.dataset.id); openForm("Edit template", [["name", "Name", "text"], ["subject", "Subject", "text"], ["body", "Body", "textarea"]], t, (v) => { const l = read("emailTemplates"); Object.assign(l.find((x) => x.id === t.id), v); write("emailTemplates", l); renderAll(); }); };
OPS["tpl-del"] = (b) => { if (confirm("Delete this template?")) { write("emailTemplates", read("emailTemplates").filter((x) => x.id !== b.dataset.id)); renderAll(); } };
OPS["email-draft"] = (b) => {
  const c = sponsorById(b.dataset.id); const t = read("emailTemplates").find((x) => x.id === $("#tpl-pick").value); const x = read("contacts").find((k) => k.id === $("#tpl-contact").value);
  if (!t) return flash("Add an email template first."); if (!x?.email) return flash("Add a contact with an email first.");
  const fill = (s) => String(s || "").replace(/\{first\}/g, x.name.split(" ")[0]).replace(/\{name\}/g, x.name).replace(/\{company\}/g, c.name).replace(/\{me\}/g, me().name).replace(/\{team\}/g, "our Formula SAE team");
  location.href = `mailto:${encodeURIComponent(x.email)}?subject=${encodeURIComponent(fill(t.subject))}&body=${encodeURIComponent(fill(t.body))}`;
  addActivity(c.id, { type: "Email", contactId: x.id, note: `Sent "${fill(t.subject)}"` });
  if (c.stage === "Prospect" && can("edit", "sponsors", c)) saveSponsor({ stage: "Contacted" }, c);
  renderAll();
};
OPS["sponsor-export"] = () => { const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`; const cols = ["name", "stage", "kind", "tier", "amount", "closeDate", "website", "industry", "city", "capabilities", "nextStep", "nextDate", "notes"];
  const csv = [cols.join(","), ...sponsors().map((c) => cols.map((k) => q(c[k])).join(","))].join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = "sponsors.csv"; a.click(); };
OPS["sponsor-import"] = () => { const inp = document.createElement("input"); inp.type = "file"; inp.accept = ".csv,text/csv"; inp.onchange = async () => {
  const text = await inp.files[0].text(); const rows = parseCSV(text); if (rows.length < 2) return flash("That CSV has no rows.");
  const head = rows[0].map((h) => h.trim().toLowerCase()); const col = (r, ...names) => { const i = head.findIndex((h) => names.includes(h)); return i < 0 ? "" : (r[i] || "").trim(); };
  let added = 0; const list = sponsors(); const known = new Set(list.map((c) => c.name.toLowerCase()));
  rows.slice(1).forEach((r) => { const name = col(r, "name", "company", "company name"); if (!name || known.has(name.toLowerCase())) return; known.add(name.toLowerCase());
    const stage = col(r, "stage"); list.push({ id: id(), name, stage: STAGE_NAMES.includes(stage) ? stage : "Prospect", kind: col(r, "kind", "ask") || "Sponsorship", tier: col(r, "tier"), amount: col(r, "amount"), website: col(r, "website", "url"), industry: col(r, "industry"), city: col(r, "city", "location"), capabilities: col(r, "capabilities", "tags"), notes: col(r, "notes"), createdBy: me().id, createdAt: new Date().toISOString() }); added++; });
  write("sponsors", list); flash(`Imported ${added} compan${added === 1 ? "y" : "ies"}.`); renderAll(); }; inp.click(); };
function parseCSV(text) { const out = []; let row = [], cell = "", q = false; for (let i = 0; i < text.length; i++) { const ch = text[i];
  if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
  else if (ch === '"') q = true; else if (ch === ",") { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; } else cell += ch; }
  if (cell || row.length) { row.push(cell); out.push(row); } return out.filter((r) => r.some((c) => c.trim())); }

document.addEventListener("change", (e) => {
  if (e.target.matches?.('[data-op-change="sponsor-stage"]')) setStage(e.target.dataset.id, e.target.value);
  if (e.target.id === "sponsor-stage") { sponsorStageFilter = e.target.value; renderSponsors(); }
  if (e.target.id === "sponsor-tag") { sponsorTag = e.target.value; renderSponsors(); }
});
document.addEventListener("input", (e) => { if (e.target.id === "sponsor-search") { sponsorQuery = e.target.value.toLowerCase(); renderSponsors(); const s = $("#sponsor-search"); s.focus(); s.setSelectionRange(s.value.length, s.value.length); } });
document.addEventListener("submit", (e) => {
  if (e.target.id !== "activity-form") return; e.preventDefault(); const f = e.target; const note = f.elements.note.value.trim(); if (!note) return;
  addActivity(f.dataset.company, { type: f.elements.type.value, contactId: f.elements.contactId.value, date: f.elements.date.value || todayISO(), note }); renderAll();
});
// Drag cards between pipeline columns.
document.addEventListener("dragstart", (e) => { const c = e.target.closest?.(".pipe-card"); if (c) { e.dataTransfer.setData("text/plain", c.dataset.id); c.classList.add("dragging"); } });
document.addEventListener("dragend", (e) => e.target.closest?.(".pipe-card")?.classList.remove("dragging"));
document.addEventListener("dragover", (e) => { const col = e.target.closest?.(".pipe-col"); if (col) { e.preventDefault(); document.querySelectorAll(".pipe-col.over").forEach((x) => x !== col && x.classList.remove("over")); col.classList.add("over"); } });
document.addEventListener("drop", (e) => { const col = e.target.closest?.(".pipe-col"); if (!col) return; e.preventDefault(); col.classList.remove("over"); setStage(e.dataTransfer.getData("text/plain"), col.dataset.stage); });

EXT.renders.push(["#sponsors-root", renderSponsors]);
EXT.inbox.push((u) => sponsors().filter((c) => overdue(c) && (c.ownerId === u.id || (!c.ownerId && canEditSponsors(u)))).map((c) => `Sponsors: ${c.nextStep || "follow up with"} ${c.name} (due ${c.nextDate})`));

const DEFAULT_TEMPLATES = [
  { name: "Sponsorship intro", subject: "{team} sponsorship: {company}", body: "Hi {first},\n\nI'm {me} from {team}. We design, build and race a formula-style car each year against universities worldwide.\n\nWe'd love to talk about a partnership with {company}, whether that's funding, parts or services. Sponsors get their logo on the car, recognition at competition and access to students graduating into engineering roles.\n\nWould you have 15 minutes for a call next week?\n\nThanks,\n{me}" },
  { name: "Shop tour invite", subject: "Visit our shop: {team}", body: "Hi {first},\n\nWould you and your team like to tour our shop and see this season's car? We can work around your schedule.\n\nBest,\n{me}" },
  { name: "Thank you", subject: "Thank you from {team}", body: "Hi {first},\n\nThank you for supporting us this season. We'll send photos from competition and a sponsor report at the end of the year.\n\nBest,\n{me}" }
];
EXT.seeds.push((team) => {
  const owner = (team.find((m) => m.title === "Business Lead") || team[0] || {}).id || "";
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
  const cos = [
    ["Apex Composites", "Committed", "In-kind", "Gold", 6000, "Composites, Materials", "Carbon prepreg for the monocoque", "Send logo files", 3],
    ["Northgate Machining", "Proposal", "In-kind", "Silver", 3500, "Machining", "Uprights and hubs machined at cost", "Follow up on the proposal", -2],
    ["Voltline Electronics", "Meeting", "Sponsorship", "", 2500, "Electronics", "Met at the career fair", "Prepare deck for the call", 5],
    ["Ridgeway Fasteners", "Contacted", "In-kind", "Bronze", 800, "Fasteners", "", "Call the sales rep", 0],
    ["Summit Logistics", "Prospect", "Sponsorship", "", 1500, "Logistics", "Could cover trailer transport to competition", "", 0],
    ["Brightfield Tires", "Received", "Sponsorship", "Title", 10000, "Tires, Funding", "Paid in full", "", 0],
    ["Cobalt Software", "Lost", "Sponsorship", "", 2000, "Software", "No budget this year; try again in spring", "", 0],
    ["Harbor Test Labs", "Prospect", "Shop tour", "", 0, "Testing", "Offered a dyno day", "Email the lab manager", 7]
  ].map(([name, stage, kind, tier, amount, capabilities, notes, nextStep, due]) => ({ id: id(), name, stage, kind, tier, amount, capabilities, notes, nextStep, nextDate: nextStep ? day(due) : "", closeDate: isOpenStage(stage) ? day(30) : "", website: `${name.split(" ")[0].toLowerCase()}.example`, industry: capabilities.split(",")[0], city: "", ownerId: owner, createdBy: owner, createdAt: new Date().toISOString() }));
  const contacts = []; const acts = [];
  cos.forEach((c, i) => {
    const boss = { id: id(), name: ["Casey Morrow", "Jamie Fairbanks", "Robin Ashdown", "Sasha Whitlock", "Parker Ellsworth", "Avery Lindqvist", "Morgan Hale", "Reagan Sutter"][i], title: "Director of Engineering", email: `director@${c.website}`, phone: "", companyId: c.id, reportsTo: "", role: "Decision maker" };
    const champ = { id: id(), name: ["Toby Reyes", "Lena Park", "Iris Kowal", "Owen Brandt", "Nia Coleman", "Felix Moreau", "Zara Quinn", "Theo Marsh"][i], title: "Engineer (alum)", email: `alum@${c.website}`, phone: "", companyId: c.id, reportsTo: boss.id, role: "Champion" };
    contacts.push(boss, champ);
    if (c.stage !== "Prospect") acts.push({ id: id(), companyId: c.id, contactId: champ.id, type: "Email", date: day(-14), note: "Sent the sponsorship intro.", createdBy: owner, createdAt: new Date().toISOString() });
    if (["Meeting", "Proposal", "Committed", "Received"].includes(c.stage)) acts.push({ id: id(), companyId: c.id, contactId: boss.id, type: "Meeting", date: day(-7), note: "Walked through the car and sponsor tiers.", createdBy: owner, createdAt: new Date().toISOString() });
  });
  write("sponsors", cos); write("contacts", contacts); write("outreach", acts); write("emailTemplates", DEFAULT_TEMPLATES.map((t) => ({ id: id(), ...t })));
});
function isOpenStage(s) { return !["Received", "Lost"].includes(s); }
// Templates exist even before demo data is loaded.
if (!read("emailTemplates").length) write("emailTemplates", DEFAULT_TEMPLATES.map((t) => ({ id: id(), ...t })));
