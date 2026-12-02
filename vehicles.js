// Vehicles: Car → FSAE cost system → Assembly → Part drill-down on the Parts page, FSAE cost-report part numbers
// (10100-AA, suffix = version), per-part BOMs, the FSAE cost-event CSV export, and the Assembly graph. Loaded after vendors.js.
Object.assign(KEYS, { vehicles: "motorsport-erp-vehicles", assemblies: "motorsport-erp-assemblies" });
nouns.vehicles = "car"; nouns.assemblies = "assembly";

// The official FSAE cost-report systems, with a 2-letter code for part numbers and the subteam area that owns them.
const FSAE_SYSTEMS = [
  ["Brake System", "BR", "Brakes"],
  ["Drivetrain", "DT", "Powertrain"],
  ["Frame & Body", "FR", "Chassis"],
  ["Instruments, Wiring & Accessories", "EL", "Electronics"],
  ["Miscellaneous, Safety, Finish and Assembly", "MS", "Chassis"],
  ["Steering System", "ST", "Suspension"],
  ["Suspension & Shocks", "SU", "Suspension"],
  ["Wheels, Wheel Bearings & Tires", "WT", "Suspension"]
].map(([name, code, subsystem]) => ({ name, code, subsystem }));
const SYSTEM_NAMES = FSAE_SYSTEMS.map((s) => s.name);
const systemOf = (name) => FSAE_SYSTEMS.find((s) => s.name === name) || FSAE_SYSTEMS[4];
const SUBSYSTEM_TO_SYSTEM = { Powertrain: "Drivetrain", Suspension: "Suspension & Shocks", Brakes: "Brake System", Electronics: "Instruments, Wiring & Accessories", Chassis: "Frame & Body", Aero: "Frame & Body", Other: "Miscellaneous, Safety, Finish and Assembly" };
const DEFAULT_VEHICLES = [{ name: "KS10", platform: "ICE" }, { name: "KS10E", platform: "EV" }];

const vehicles = () => { const v = read("vehicles"); return v.length ? v : DEFAULT_VEHICLES; };
const vehicleNames = () => vehicles().map((v) => v.name);
const partVehicles = (p) => (Array.isArray(p.vehicles) && p.vehicles.length ? p.vehicles : vehicles().filter((v) => p.platform === "Both" || !p.platform || v.platform === p.platform).map((v) => v.name));
const onVehicle = (p, car) => partVehicles(p).includes(car);

// Keep the older fields (subsystem, platform) in step so permissions, testing and the Venn keep working.
function syncPart(p) {
  if (!SYSTEM_NAMES.includes(p.system)) p.system = SUBSYSTEM_TO_SYSTEM[p.subsystem] || SYSTEM_NAMES[4];
  if (!Array.isArray(p.vehicles) || !p.vehicles.length) p.vehicles = partVehicles(p);
  p.subsystem = systemOf(p.system).subsystem;
  const plats = new Set(vehicles().filter((v) => p.vehicles.includes(v.name)).map((v) => v.platform));
  p.platform = plats.size === 1 ? [...plats][0] : "Both";
  if (!p.assembly) p.assembly = "General";
  return p;
}
// FSAE cost-report numbering: a 5-digit base (10100, 10200… per car and system) and a 2-letter suffix that is the
// version (AA, AB, AC…). Shown as 10100-AA; the system code sits next to it, not inside it.
const PN_START = 10100, PN_STEP = 100;
const partBase = (p) => String(p.partBase || String(p.partNumber || "").split("-")[0] || "");
const partSuffix = (p) => p.partSuffix || "AA";
const pnOf = (base, suffix = "AA") => `${base}-${suffix}`;
function nextPartBase(car, system, parts = read("parts")) {
  const used = parts.filter((p) => onVehicle(p, car) && p.system === system).map((p) => parseInt(partBase(p), 10)).filter((n) => n >= PN_START);
  return String(used.length ? Math.max(...used) + PN_STEP : PN_START);
}
const nextPartNumber = (car, system, parts) => pnOf(nextPartBase(car, system, parts));
// AA → AB … AZ → BA … ZZ.
const nextSuffix = (s) => { const [a, b] = [s.charCodeAt(0) - 65, s.charCodeAt(1) - 65]; const n = Math.min(675, a * 26 + b + 1); return String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26)); };
function setPartNumber(p, base, suffix) { p.partBase = String(base); p.partSuffix = suffix || "AA"; p.partNumber = pnOf(p.partBase, p.partSuffix); return p; }
// Older numbers (KS10-BR-003 or free text) become cost-report numbers once.
function renumberLegacy(parts) {
  let changed = false; const done = [];
  parts.forEach((p) => {
    if (/^\d{5}-[A-Z]{2}$/.test(String(p.partNumber || "")) && p.partBase) { done.push(p); return; }
    const m = String(p.partNumber || "").match(/^\d{5}-([A-Z]{2})$/);
    setPartNumber(p, m ? p.partNumber.slice(0, 5) : nextPartBase(p.vehicles?.[0] || "", p.system, done), m ? m[1] : "AA"); done.push(p); changed = true;
  });
  return changed;
}

// Older data: system from the subsystem, cars from "Used on", assembly from the nearest ancestor in the same system.
// Each part belongs to exactly one car. A part listed on several cars becomes one copy per car.
function splitShared(parts, renumber = true) {
  const out = [];
  parts.forEach((p) => {
    const cars = partVehicles(p);
    cars.forEach((car, i) => {
      const q = i === 0 ? p : { ...p, id: id(), partNumber: "" };
      q.vehicles = [car]; syncPart(q);
      if (renumber && i > 0) setPartNumber(q, nextPartBase(car, q.system, [...out, ...parts]), "AA");
      out.push(q);
    });
  });
  return out;
}
function migrateParts() {
  if (!read("vehicles").length) write("vehicles", DEFAULT_VEHICLES.map((v) => ({ ...v, id: id() })));
  const parts = read("parts"); if (!parts.some((p) => !p.system || !p.assembly || !Array.isArray(p.vehicles) || p.vehicles.length !== 1)) { if (renumberLegacy(parts)) write("parts", parts); return ensureAssemblies(); }
  const byName = Object.fromEntries(parts.map((p) => [p.name, p]));
  parts.forEach((p) => {
    if (p.system && p.assembly && Array.isArray(p.vehicles)) return;
    const sys = SUBSYSTEM_TO_SYSTEM[p.subsystem] || SYSTEM_NAMES[4];
    let a = p; const chain = []; const seen = new Set();
    while (a && !seen.has(a.name)) { seen.add(a.name); chain.push(a); a = a.parent ? byName[a.parent] : null; }
    const pick = chain.slice(1).reverse().find((x) => (SUBSYSTEM_TO_SYSTEM[x.subsystem] || "") === sys && x.parent);
    p.system = p.system || sys; p.assembly = p.assembly || (pick ? pick.name : (chain.length > 1 ? chain[chain.length - 1].name : p.name));
    syncPart(p);
  });
  const split = splitShared(parts); renumberLegacy(split); write("parts", split); ensureAssemblies();
}
// Every assembly named on a part gets a record, so empty assemblies can exist too.
function ensureAssemblies() {
  const asms = read("assemblies"); const key = (a) => `${a.system}|${a.name}`; const known = new Map(asms.map((a) => [key(a), a])); let changed = false;
  read("parts").forEach((p) => {
    if (!p.assembly) return; const k = `${p.system}|${p.assembly}`; let a = known.get(k);
    if (!a) { a = { id: id(), name: p.assembly, system: p.system, vehicles: [], createdAt: new Date().toISOString() }; asms.push(a); known.set(k, a); changed = true; }
    partVehicles(p).forEach((v) => { if (!a.vehicles.includes(v)) { a.vehicles.push(v); changed = true; } });
  });
  if (changed) write("assemblies", asms);
}

// ---------------------------------------------------------------------
// Parts page: drill-down browser.
// ---------------------------------------------------------------------
const PB_PARAMS = new URLSearchParams(location.search);
const pb = { car: PB_PARAMS.get("car") || "", sys: PB_PARAMS.get("system") || "", asm: PB_PARAMS.get("assembly") || "", part: PB_PARAMS.get("part") || "" };
function pbGo(car = "", sys = "", asm = "", part = "") {
  Object.assign(pb, { car, sys, asm, part });
  const q = new URLSearchParams(Object.entries({ car, system: sys, assembly: asm, part }).filter(([, v]) => v));
  history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : ""));
  renderPartsBrowser();
}
const statusTally = (ps) => { const t = {}; ps.forEach((p) => { t[p.status] = (t[p.status] || 0) + 1; }); return Object.entries(t).map(([s, n]) => `<span class="status">${n} ${esc(s)}</span>`).join(" ") || '<span class="hint">No parts</span>'; };
const canEditParts = () => can("create", "parts");

function renderPartsBrowser() {
  const box = $("#parts-browser"); const parts = read("parts"); const asms = read("assemblies"); const cars = vehicles();
  if (pb.car && !cars.some((c) => c.name === pb.car)) Object.assign(pb, { car: "", sys: "", asm: "" });
  if (pb.sys && !SYSTEM_NAMES.includes(pb.sys)) Object.assign(pb, { sys: "", asm: "" });
  const openPart = pb.part && parts.find((p) => p.id === pb.part);
  if (pb.part && !openPart) pb.part = "";
  // Breadcrumb: each level is a big button; the current level is highlighted, and "↑ Up" goes one level back.
  const lv = [["Cars", ["", "", "", ""]]];
  if (pb.car) lv.push([pb.car, [pb.car, "", "", ""]]);
  if (pb.sys) lv.push([`${systemOf(pb.sys).code} · ${pb.sys}`, [pb.car, pb.sys, "", ""]]);
  if (pb.asm) lv.push([pb.asm, [pb.car, pb.sys, pb.asm, ""]]);
  if (openPart) lv.push([`${openPart.partNumber} ${openPart.name}`, [pb.car, pb.sys, pb.asm, openPart.id]]);
  const go = ([c, s, a, p]) => `data-pb="${esc(c)}" data-pb-sys="${esc(s)}" data-pb-asm="${esc(a)}" data-pb-part="${esc(p)}"`;
  const up = lv.length > 1 ? lv[lv.length - 2] : null;
  $("#pb-crumbs").innerHTML = `${up ? `<button class="crumb-up" ${go(up[1])} title="Back to ${esc(up[0])}">↑ Up</button>` : ""}<div class="crumb-trail">${lv.map(([label, to], i) => i === lv.length - 1 ? `<span class="crumb current" aria-current="page">${esc(label)}</span>` : `<button class="crumb" ${go(to)}>${esc(label)}</button>`).join('<span class="crumb-sep">›</span>')}</div>`;
  const carParts = pb.car ? parts.filter((p) => onVehicle(p, pb.car)) : [];
  $("#pb-export").classList.toggle("hidden", !pb.car); $("#pb-export").textContent = pb.car ? `Export ${pb.car} cost report BOM (CSV)` : "";

  if (!pb.car) {
    box.innerHTML = `<div class="car-grid">${isLeader(me()) || has("Admin") ? `<button class="car-tile add" data-op="add-car"><strong>+ Add a car</strong><small>e.g. KS11 or KS11E</small></button>` : ""}${cars.map((c) => { const ps = parts.filter((p) => onVehicle(p, c.name)); const nAsm = asms.filter((a) => a.vehicles.includes(c.name)).length;
      return `<button class="car-tile" data-pb="${esc(c.name)}"><strong>${esc(c.name)}</strong><span class="plat ${c.platform.toLowerCase()}">${esc(c.platform)}</span><small>${new Set(ps.map((p) => p.system)).size} systems · ${nAsm} assemblies · ${ps.length} parts</small></button>`; }).join("")}</div>`;
    return;
  }
  if (!pb.sys) {
    box.innerHTML = `<div class="table-wrap"><table><thead><tr><th>System</th><th>Assemblies</th><th>Parts</th><th></th></tr></thead><tbody>${FSAE_SYSTEMS.map((s) => {
      const ps = carParts.filter((p) => p.system === s.name); const nAsm = asms.filter((a) => a.system === s.name && a.vehicles.includes(pb.car)).length;
      return `<tr class="clickable" data-pb="${esc(pb.car)}" data-pb-sys="${esc(s.name)}"><td><span class="sys-code">${s.code}</span> ${esc(s.name)}</td><td>${nAsm}</td><td>${ps.length}</td><td><button class="secondary" data-pb="${esc(pb.car)}" data-pb-sys="${esc(s.name)}">Open assemblies</button></td></tr>`; }).join("")}</tbody></table></div>`;
    return;
  }
  if (!pb.asm) {
    const list = asms.filter((a) => a.system === pb.sys && a.vehicles.includes(pb.car)).sort((a, b) => a.name.localeCompare(b.name));
    box.innerHTML = `${canEditParts() ? `<form id="asm-form" class="inline-form pb-add-top"><input name="name" placeholder="New assembly name, e.g. Pedal box" required /><button>+ Add assembly</button></form>` : ""}
      <div class="table-wrap"><table><thead><tr><th>Assembly</th><th>Parts</th><th>Status</th><th></th></tr></thead><tbody>${list.map((a) => {
      const ps = carParts.filter((p) => p.system === pb.sys && p.assembly === a.name);
      return `<tr class="clickable" data-pb="${esc(pb.car)}" data-pb-sys="${esc(pb.sys)}" data-pb-asm="${esc(a.name)}"><td><strong>${esc(a.name)}</strong></td><td>${ps.length}</td><td>${statusTally(ps)}</td><td><button class="secondary" data-pb="${esc(pb.car)}" data-pb-sys="${esc(pb.sys)}" data-pb-asm="${esc(a.name)}">Open parts</button></td></tr>`; }).join("")}</tbody></table></div>
      ${list.length ? "" : `<p class="empty">No assemblies in ${esc(pb.sys)} on ${esc(pb.car)} yet.</p>`}`;
    return;
  }
  if (openPart) { box.innerHTML = partPage(openPart); return; }
  const ps = carParts.filter((p) => p.system === pb.sys && p.assembly === pb.asm).sort((a, b) => String(a.partNumber).localeCompare(String(b.partNumber)));
  const code = systemOf(pb.sys).code;
  box.innerHTML = `${canEditParts() ? `<form id="pb-part-form" class="form-grid pb-part-form pb-add-top">
      <label>Part name<input name="name" required /></label>
      <label>Part # base<input name="partBase" inputmode="numeric" pattern="\\d{5}" placeholder="${esc(nextPartBase(pb.car, pb.sys))} (auto)" /></label>
      <label>Qty<input name="quantity" type="number" min="1" value="1" required /></label>
      <label>Material<input name="material" /></label>
      <label>Status<select name="status">${next.parts.map((s) => `<option>${esc(s)}</option>`).join("")}</select></label>
      <button>+ Add part</button></form><p class="hint">Leave the base blank to get the next one. New parts start at suffix AA; <b>New version</b> on the part moves it to AB, AC…</p>` : ""}
    <div class="table-wrap"><table><thead><tr><th>Part #</th><th>Part</th><th>Qty</th><th>Material</th><th>BOM</th><th>Status</th><th></th></tr></thead><tbody>${ps.map((p) => `<tr class="clickable" ${go([pb.car, pb.sys, pb.asm, p.id])}><td class="mono"><span class="sys-code">${code}</span> ${esc(p.partNumber || "—")}</td><td><strong>${esc(p.name)}</strong></td><td>${esc(p.quantity)}</td><td>${esc(p.material || "—")}</td><td>${bomCount(p) ? `${bomCount(p)} lines` : '<span class="hint">—</span>'}</td><td><span class="status">${esc(p.status)}</span></td><td>${actions("parts", p)}</td></tr>`).join("")}</tbody></table></div>
    ${ps.length ? `<p class="hint">Click a part to open it, its versions and its bill of materials.</p>` : `<p class="empty">No parts in this assembly yet.</p>`}`;
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-pb]"); if (!t || !onPage("#parts-browser")) return;
  if (e.target.closest("button, a, select, input") && e.target.closest("button, a, select, input") !== t) return; // row buttons (Edit, Delete…) don't open the row
  pbGo(t.dataset.pb || "", t.dataset.pbSys || "", t.dataset.pbAsm || "", t.dataset.pbPart || "");
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "asm-form") {
    e.preventDefault(); const name = new FormData(e.target).get("name").trim(); if (!name) return;
    const asms = read("assemblies"); const hit = asms.find((a) => a.system === pb.sys && a.name.toLowerCase() === name.toLowerCase());
    if (hit) { if (!hit.vehicles.includes(pb.car)) hit.vehicles.push(pb.car); } else asms.push({ id: id(), name, system: pb.sys, vehicles: [pb.car], createdBy: me().id, createdAt: new Date().toISOString() });
    write("assemblies", asms); logEvent(`added assembly ${name} to ${pb.car} ${pb.sys}`); pbGo(pb.car, pb.sys, hit?.name || name);
  }
  if (e.target.id === "pb-part-form") {
    e.preventDefault(); if (!canEditParts()) return flash("Your roles don't allow this.");
    const f = new FormData(e.target); const parts = read("parts");
    const base = String(f.get("partBase") || "").trim() || nextPartBase(pb.car, pb.sys, parts);
    if (!/^\d{5}$/.test(base)) return flash("The part # base is 5 digits, e.g. 10100.");
    if (parts.some((p) => onVehicle(p, pb.car) && p.system === pb.sys && partBase(p) === base)) return flash(`${base} is already used in ${pb.sys} on ${pb.car}.`);
    const p = syncPart({ id: id(), name: f.get("name").trim(), partBase: base, partSuffix: "AA", partNumber: pnOf(base), versions: [], bom: {}, quantity: f.get("quantity") || "1", material: f.get("material"), status: f.get("status"), system: pb.sys, assembly: pb.asm, vehicles: [pb.car], parent: "", createdBy: me().id, createdAt: new Date().toISOString() });
    write("parts", [...parts, p]); ensureAssemblies(); logEvent(`added part ${p.partNumber} ${p.name}`); renderAll();
  }
});
OPS["add-car"] = () => openForm("Add a car", [["name", "Car name (e.g. KS11E)", "text"], ["platform", "Powertrain", "select", ["EV", "ICE"]]], { platform: "EV" }, (v) => {
  const name = v.name.trim().toUpperCase(); if (!name) return; if (vehicleNames().includes(name)) return flash(`${name} already exists.`);
  write("vehicles", [...vehicles(), { id: id(), name, platform: v.platform }]); logEvent(`added car ${name}`); renderAll();
});

// FSAE cost-report BOM structure (no costs): one row per part, grouped by system then assembly.
function exportCostBom(car) {
  const head = ["System", "Assembly", "Part # Base", "Part # Suffix", "Part", "Qty", "Material"];
  const order = (p) => SYSTEM_NAMES.indexOf(p.system);
  const rows = read("parts").filter((p) => onVehicle(p, car)).sort((a, b) => order(a) - order(b) || a.assembly.localeCompare(b.assembly) || String(a.partNumber).localeCompare(String(b.partNumber))).map((p) => {
    return [p.system, p.assembly, partBase(p), partSuffix(p), p.name, Number(p.quantity || 1), p.material || ""];
  });
  downloadFile(`${car}-cost-bom-${todayISO()}.csv`, [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\n")); logEvent(`exported the ${car} cost BOM`);
}
$("#pb-export").addEventListener("click", () => pb.car && exportCostBom(pb.car));

// Edit dialog for parts: car, system and assembly instead of the old subsystem / parent fields.
EDIT_FIELDS.parts = (row) => {
  const names = vehicleNames(); const combos = names.map((n) => [n, n]);
  const asmNames = [...new Set(read("assemblies").filter((a) => a.system === row.system).map((a) => a.name))].sort();
  return [["partBase", "Part # base (5 digits)", "text"], ["name", "Name", "text"], ["description", "Description", "textarea"], ["vehiclesStr", "Car", "select", combos], ["system", "System", "select", SYSTEM_NAMES], ["assembly", "Assembly", "select", asmNames.includes(row.assembly) ? asmNames : [row.assembly, ...asmNames]], ["quantity", "Quantity", "number"], ["material", "Material", "text"]];
};
const partFormValues = (row) => ({ ...row, partBase: partBase(row), vehiclesStr: partVehicles(row).join(",") });
// The suffix is the version, changed only with "New version". Moving to another car or system takes the next free base there.
function prepPartEdit(row, vals) {
  if ("vehiclesStr" in vals) { vals.vehicles = String(vals.vehiclesStr).split(",").filter(Boolean); delete vals.vehiclesStr; }
  const car = (vals.vehicles || partVehicles(row))[0]; const sys = vals.system || row.system; const others = read("parts").filter((p) => p.id !== row.id);
  let base = String(vals.partBase ?? partBase(row)).trim();
  const moved = car !== partVehicles(row)[0] || sys !== row.system;
  if ((moved && base === partBase(row)) || !/^\d{5}$/.test(base) || others.some((p) => onVehicle(p, car) && p.system === sys && partBase(p) === base)) {
    if (!moved && base !== partBase(row)) flash(`${base} isn't a free 5-digit base here, so the part keeps ${partBase(row)}.`);
    base = moved ? nextPartBase(car, sys, others) : partBase(row);
  }
  vals.partBase = base; vals.partSuffix = partSuffix(row); vals.partNumber = pnOf(base, vals.partSuffix);
}

// ---------------------------------------------------------------------
// Assembly page: graph only, Car → System → Assembly → Part.
// ---------------------------------------------------------------------
let graphCar = "";
function renderAssemblyGraph() {
  const cars = vehicleNames(); if (!cars.includes(graphCar)) graphCar = cars[0] || "";
  $("#graph-car").innerHTML = cars.map((c) => `<button class="${c === graphCar ? "active" : ""}" data-graph-car="${esc(c)}">${esc(c)}</button>`).join("");
  const box = $("#parts-flow"); if (!window.MotorsportFlow?.available) return withFlow(box, renderAssemblyGraph);
  const ps = read("parts").filter((p) => onVehicle(p, graphCar)); const plat = vehicles().find((v) => v.name === graphCar)?.platform || "Both";
  const nodes = [{ id: `car:${graphCar}`, name: graphCar, parentId: "", platform: plat, sub: "Car" }];
  SYSTEM_NAMES.filter((s) => ps.some((p) => p.system === s)).forEach((s) => {
    nodes.push({ id: `sys:${s}`, name: s, parentId: `car:${graphCar}`, platform: plat, sub: `System · ${systemOf(s).code}` });
    [...new Set(ps.filter((p) => p.system === s).map((p) => p.assembly))].sort().forEach((a) => nodes.push({ id: `asm:${s}|${a}`, name: a, parentId: `sys:${s}`, platform: plat, sub: "Assembly", key: `${s}|${a}` }));
  });
  ps.forEach((p) => nodes.push({ id: p.id, name: p.name, parentId: `asm:${p.system}|${p.assembly}`, platform: p.platform, sub: `${p.partNumber || "—"} · ×${p.quantity} · ${p.status}` }));
  $("#flow-hint").textContent = can("reparent", "parts") ? "Drag from an assembly's right handle to a part to move the part into that assembly. Scroll to zoom, drag to pan." : "Scroll to zoom, drag to pan.";
  window.MotorsportFlow.render(box, { parts: nodes, platform: "All", canReparent: can("reparent", "parts"), onReparent: (childId, parentId) => {
    const target = nodes.find((n) => n.id === parentId); const parts = read("parts"); const p = parts.find((x) => x.id === childId);
    if (!p || !target?.key) return flash("Connect an assembly to a part.");
    if (!can("reparent", "parts", p)) return flash(`Only the ${p.subsystem} Subteam Lead can move ${p.name}.`);
    const [sys, asm] = target.key.split("|"); p.system = sys; p.assembly = asm; syncPart(p); write("parts", parts); ensureAssemblies(); logEvent(`moved ${p.name} into ${asm}`); renderAll();
  } });
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-graph-car]"); if (b) { graphCar = b.dataset.graphCar; renderAssemblyGraph(); } });

// ---------------------------------------------------------------------
// Demo data: the demo BOM sorted into cars, FSAE systems and assemblies, with simple part numbers.
// ---------------------------------------------------------------------
EXT.seeds.push(() => {
  write("vehicles", DEFAULT_VEHICLES.map((v) => ({ ...v, id: id() }))); write("assemblies", []);
  const A = {
    "Steel spaceframe": ["Frame & Body", "Chassis"], "Front impact attenuator": ["Frame & Body", "Chassis"], "Firewall": ["Frame & Body", "Chassis"],
    "Front wing": ["Frame & Body", "Aero package"], "Rear wing": ["Frame & Body", "Aero package"], "Undertray": ["Frame & Body", "Aero package"],
    "Driver seat": ["Miscellaneous, Safety, Finish and Assembly", "Driver cell"],
    "Front upright": ["Suspension & Shocks", "Front corner"], "Wishbone set": ["Suspension & Shocks", "Front corner"], "Rocker": ["Suspension & Shocks", "Rocker & damper"], "Damper": ["Suspension & Shocks", "Rocker & damper"],
    "Wheel hub": ["Wheels, Wheel Bearings & Tires", "Hub & bearing"], "Wheel bearing": ["Wheels, Wheel Bearings & Tires", "Hub & bearing"],
    "Brake pedal assembly": ["Brake System", "Pedal box"], "Master cylinder": ["Brake System", "Pedal box"], "Caliper": ["Brake System", "Brake corner"], "Brake rotor": ["Brake System", "Brake corner"], "Regen brake controller": ["Brake System", "Regen braking"],
    "Steering rack": ["Steering System", "Steering column & rack"], "Steering wheel": ["Steering System", "Steering column & rack"],
    "Engine (600cc)": ["Drivetrain", "Engine"], "Intake & restrictor": ["Drivetrain", "Engine"], "Exhaust & muffler": ["Drivetrain", "Engine"], "Fuel tank": ["Drivetrain", "Fuel system"], "Fuel pump": ["Drivetrain", "Fuel system"], "Radiator": ["Drivetrain", "Cooling"],
    "Chain & sprockets": ["Drivetrain", "Final drive"], "Differential": ["Drivetrain", "Final drive"], "Halfshafts": ["Drivetrain", "Final drive"],
    "Accumulator": ["Drivetrain", "Accumulator"], "Accumulator enclosure": ["Drivetrain", "Accumulator"], "Cell modules": ["Drivetrain", "Accumulator"], "Inverter": ["Drivetrain", "Motor & inverter"], "Traction motor": ["Drivetrain", "Motor & inverter"],
    "ECU": ["Instruments, Wiring & Accessories", "Engine control"], "BMS": ["Instruments, Wiring & Accessories", "Accumulator management"], "HV harness": ["Instruments, Wiring & Accessories", "Tractive system wiring"],
    "LV battery": ["Instruments, Wiring & Accessories", "LV system"], "CAN node board": ["Instruments, Wiring & Accessories", "LV system"], "Shutdown circuit": ["Instruments, Wiring & Accessories", "LV system"], "Dash display": ["Instruments, Wiring & Accessories", "Dash"]
  };
  // The old top-level grouping rows (Chassis, Suspension, Brakes…) are replaced by the systems themselves.
  const parts = splitShared(read("parts").filter((p) => A[p.name]).map((p) => { [p.system, p.assembly] = A[p.name]; p.parent = ""; delete p.vehicles; return syncPart(p); }), false); const counters = {};
  parts.forEach((p) => {
    const pre = `${p.vehicles[0]}|${p.system}`; counters[pre] = (counters[pre] || 0) + 1;
    setPartNumber(p, PN_START + (counters[pre] - 1) * PN_STEP, "AA"); p.versions = []; p.bom = {};
  });
  // A worked BOM on the KS10 master cylinder, in the cost-report layout.
  const mc = parts.find((p) => p.name === "Master cylinder" && p.vehicles[0] === "KS10"); const stock = read("stock");
  const sid = (re) => stock.find((s) => re.test(s.name))?.id || "";
  if (mc) {
    mc.description = "Front and rear master cylinders with remote reservoirs.";
    mc.bom = {
      materials: [{ id: id(), item: "Brake fluid, DOT 4", use: "Fill reservoirs", op: "30", size: "0.9 L", qty: "1", stockId: sid(/brake fluid/i) }],
      processes: [{ id: id(), item: "Assemble, 1 kg, loose", use: "Remove caps on reservoirs", op: "10", qty: "1" }, { id: id(), item: "Assemble, 1 kg, loose", use: "Add brake fluid to reservoirs", op: "20", qty: "1" }, { id: id(), item: "Assemble, 1 kg, loose", use: "Add caps on reservoirs", op: "30", qty: "1" }],
      fasteners: [{ id: id(), item: "M6×20 12.9 bolt", use: "Mount to pedal box", op: "40", size: "M6×20", qty: "4", stockId: sid(/M6×20/) }],
      tooling: [{ id: id(), item: "Torque wrench 10–60 Nm", use: "Torque mounting bolts", op: "40", qty: "1", stockId: sid(/torque wrench/i) }],
      parts: []
    };
    mc.versions = [{ suffix: "AA", at: new Date(Date.now() - 40 * 864e5).toISOString(), by: mc.createdBy || "", note: "First release" }];
    setPartNumber(mc, partBase(mc), "AB");
  }
  write("parts", parts); ensureAssemblies();
});

// ---------------------------------------------------------------------
// Part page: info, versions (suffix AA → AB…) and the bill of materials in the FSAE cost-report layout, minus costs.
// Materials, fasteners and tooling can point at a stock item, so the BOM shows what's on the shelf.
// ---------------------------------------------------------------------
const BOM_SECTIONS = [
  ["parts", "Parts", "Part", (p) => read("parts").filter((x) => x.id !== p.id && onVehicle(x, partVehicles(p)[0])).map((x) => [x.id, `${x.partNumber} ${x.name}`])],
  ["materials", "Materials", "Material", () => stockOpts(["Consumable"])],
  ["processes", "Processes", "Process", null],
  ["fasteners", "Fasteners", "Fastener", () => stockOpts(["Consumable", "Spare part"])],
  ["tooling", "Tooling", "Tooling", () => stockOpts(["Tool", "Tooling", "Safety gear"])]
];
const stockOpts = (kinds) => read("stock").filter((s) => kinds.includes(s.kind)).sort((a, b) => a.name.localeCompare(b.name)).map((s) => [s.id, `${s.name} (${s.kind.toLowerCase()}, ${s.qty} in stock)`]);
const bomCount = (p) => Object.values(p.bom || {}).reduce((n, rows) => n + (rows || []).length, 0);
const canEditPart = (p) => canEdit("parts", p);
function bomRowLabel(sec, r) {
  if (sec === "parts") { const x = read("parts").find((q) => q.id === r.partId); return x ? `<button class="link" data-pb="${esc(partVehicles(x)[0])}" data-pb-sys="${esc(x.system)}" data-pb-asm="${esc(x.assembly)}" data-pb-part="${x.id}">${esc(x.partNumber)} ${esc(x.name)}</button>` : '<span class="hint">removed part</span>'; }
  const s = r.stockId && read("stock").find((q) => q.id === r.stockId);
  return `${esc(r.item || s?.name || "—")}${s ? ` <a class="stock-link" href="stock.html#stock-${s.id}" title="${esc(s.location || "")}">📦 ${esc(s.qty)} in stock</a>` : ""}`;
}
function partPage(p) {
  const edit = canEditPart(p); const bom = p.bom || {}; const code = systemOf(p.system).code;
  const vers = [...(p.versions || [])].reverse();
  const sec = ([key, title, noun]) => { const rows = [...(bom[key] || [])].sort((a, b) => (parseInt(a.op, 10) || 0) - (parseInt(b.op, 10) || 0));
    return `<section class="bom-sec"><div class="bom-head"><h3>${title}</h3>${edit ? `<button class="secondary small" data-op="bom-add" data-sec="${key}">+ Add ${noun.toLowerCase()}</button>` : ""}</div><div class="table-wrap"><table class="compact"><thead><tr><th>${noun}</th><th>Use</th><th>Op #</th>${key === "processes" || key === "parts" ? "" : "<th>Size</th>"}<th>Qty</th><th></th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${bomRowLabel(key, r)}</td><td>${esc(r.use || "")}</td><td class="mono">${esc(r.op || "")}</td>${key === "processes" || key === "parts" ? "" : `<td>${esc(r.size || "")}</td>`}<td class="mono">${esc(r.qty || "1")}</td><td class="actions">${edit ? `<button class="link" data-op="bom-edit" data-sec="${key}" data-row="${r.id}">Edit</button><button class="link danger" data-op="bom-del" data-sec="${key}" data-row="${r.id}">Remove</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="hint">None</td></tr>`}
      </tbody></table></div></section>`; };
  return `<div class="part-page">
    <div class="part-head"><div><h2>${esc(p.name)} <span class="hint">– Bill of Materials</span></h2>${p.description ? `<p>${esc(p.description)}</p>` : ""}</div>
      <div class="row-actions">${edit ? `<button class="secondary" data-op="edit" data-key="parts" data-id="${p.id}">✎ Edit info</button><button class="secondary" data-op="part-version">New version (${esc(partSuffix(p))} → ${esc(nextSuffix(partSuffix(p)))})</button>` : ""}</div></div>
    <dl class="part-info"><div><dt>System</dt><dd><span class="sys-code">${code}</span> ${esc(p.system)}</dd></div><div><dt>Part # base</dt><dd class="mono">${esc(partBase(p))}</dd></div><div><dt>Part # suffix</dt><dd class="mono">${esc(partSuffix(p))}</dd></div><div><dt>Quantity</dt><dd>${esc(p.quantity || 1)}</dd></div><div><dt>Material</dt><dd>${esc(p.material || "—")}</dd></div><div><dt>Status</dt><dd><span class="status">${esc(p.status)}</span></dd></div></dl>
    ${vers.length ? `<details class="part-versions"><summary>Versions (${vers.length + 1})</summary><ul><li><b class="mono">${esc(partBase(p))}-${esc(partSuffix(p))}</b> current</li>${vers.map((v) => `<li><b class="mono">${esc(partBase(p))}-${esc(v.suffix)}</b> · ${esc(v.at.slice(0, 10))} · ${esc(memberName(v.by))}${v.note ? ` · ${esc(v.note)}` : ""}</li>`).join("")}</ul></details>` : ""}
    ${BOM_SECTIONS.map(sec).join("")}
  </div>`;
}
const pbPart = () => read("parts").find((x) => x.id === pb.part);
function bomForm(key, row = {}) {
  const p = pbPart(); if (!p || !canEditPart(p)) return flash("Your roles don't allow this.");
  const [, title, noun, opts] = BOM_SECTIONS.find(([k]) => k === key); const choices = opts ? opts(p) : null;
  const fields = key === "parts" ? [["partId", "Part", "select", choices.length ? choices : [["", "No other parts on this car"]]]]
    : [...(choices ? [["stockId", `From stock (optional)`, "select", [["", "— Not in stock / other —"], ...choices]]] : []), ["item", choices ? `${noun} (if not in stock)` : noun, "text"]];
  fields.push(["use", "Use", "text"], ["op", "Op #", "text"]); if (!["processes", "parts"].includes(key)) fields.push(["size", "Size", "text"]); fields.push(["qty", "Quantity", "number"]);
  openForm(`${row.id ? "Edit" : "Add"} ${noun.toLowerCase()}: ${p.name}`, fields, { qty: "1", ...row }, (v) => {
    if (key === "parts" ? !v.partId : !(v.item || "").trim() && !v.stockId) return flash(`Pick or name the ${noun.toLowerCase()}.`);
    if (v.stockId && !(v.item || "").trim()) v.item = read("stock").find((s) => s.id === v.stockId)?.name || "";
    const list = read("parts"); const t = list.find((x) => x.id === p.id); t.bom = t.bom || {}; const rows = t.bom[key] = t.bom[key] || [];
    if (row.id) Object.assign(rows.find((r) => r.id === row.id), v); else rows.push({ id: id(), ...v });
    write("parts", list); logEvent(`${row.id ? "updated" : "added"} ${noun.toLowerCase()} on ${t.partNumber} ${t.name}'s BOM`); renderAll();
  });
}
OPS["bom-add"] = (b) => bomForm(b.dataset.sec);
OPS["bom-edit"] = (b) => { const r = (pbPart()?.bom?.[b.dataset.sec] || []).find((x) => x.id === b.dataset.row); if (r) bomForm(b.dataset.sec, r); };
OPS["bom-del"] = (b) => {
  const list = read("parts"); const t = list.find((x) => x.id === pb.part); if (!t || !canEditPart(t) || !confirm("Remove this line from the BOM?")) return;
  t.bom[b.dataset.sec] = (t.bom[b.dataset.sec] || []).filter((r) => r.id !== b.dataset.row); write("parts", list); renderAll();
};
OPS["part-version"] = () => {
  const p = pbPart(); if (!p || !canEditPart(p)) return flash("Your roles don't allow this.");
  const to = nextSuffix(partSuffix(p));
  openForm(`New version of ${p.partNumber} ${p.name}`, [["note", `What changed from ${partSuffix(p)} to ${to}?`, "textarea"]], {}, (v) => {
    if (!String(v.note || "").trim()) return flash("Say what changed in this version.");
    const list = read("parts"); const t = list.find((x) => x.id === p.id);
    t.versions = [...(t.versions || []), { suffix: partSuffix(t), at: new Date().toISOString(), by: me().id, note: v.note.trim(), bom: JSON.parse(JSON.stringify(t.bom || {})) }];
    const from = t.partNumber; setPartNumber(t, partBase(t), to); write("parts", list);
    logEvent(`released ${t.partNumber} (was ${from}) ${t.name}: ${v.note.trim()}`); renderAll();
  });
};

migrateParts();
EXT.renders.push(["#parts-browser", () => { migrateParts(); renderPartsBrowser(); }], ["#parts-flow", () => { renderAssemblyGraph(); }]);
