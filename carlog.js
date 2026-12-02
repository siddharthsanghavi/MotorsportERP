// Car log for a test session (testing.html?log=<sessionId>): the test plan, personnel, outside conditions,
// pre-run car checks, the setup sheet (and setdown at the end), laps per driver, the timing sheet and a conclusion.
// Everything is stored on the session as `log` and saves as you type. Loaded after manufacturing.js.

const CAR_CHECKS = ["Mechanical inspection", "Tractive battery inspection", "EV active", "Rain test", "Brakes test", "Diff fluid filled", "Cooling system filled", "Driveline bolts check", "Suspension bolts check"];
const CORNERS = [["fl", "Front left"], ["fr", "Front right"], ["rl", "Rear left"], ["rr", "Rear right"]];
// Fields taken off the sheet (still ignored if an old log has them).
const DROPPED_SHEET = ["diff", "preload", "ramp", "frontShocks", "rearShocks", "frontToe", "rearToe"];
const cleanSheet = (sh) => { const o = JSON.parse(JSON.stringify(sh || {})); DROPPED_SHEET.forEach((k) => delete o[k]); ["frontSusp", "rearSusp"].forEach((k) => { if (o[k]) { delete o[k].rollBarDiam; delete o[k].rollBarHole; } }); return o; };
const carName = (platform) => vehicles().find((v) => v.platform === platform)?.name || platform;

let logId = new URLSearchParams(location.search).get("log") || "";
let sheetTab = "setup";
// Lap sheet: replaces the separate Excel timing sheet. Penalties follow FSAE autocross: 2 s per cone, 20 s per off course.
const CONE_S = 2, OFF_S = 20, CONCLUSION_CHARS = 2000;
const parseLap = (t) => { t = String(t || "").trim(); if (!t) return null; const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/); return m ? (Number(m[1] || 0) * 60 + Number(m[2])) : null; };
const fmtLap = (sec) => sec == null ? "—" : (sec >= 60 ? `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, "0")}` : sec.toFixed(2));
const lapTotal = (l) => { const t = parseLap(l.time); return t == null ? null : t + (Number(l.cones) || 0) * CONE_S + (Number(l.offs) || 0) * OFF_S; };
const getPath = (o, path) => path.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const setPath = (o, path, v) => { const ks = path.split("."); let x = o; ks.slice(0, -1).forEach((k) => { x = x[k] ||= {}; }); x[ks[ks.length - 1]] = v; };

function openLog(sid) {
  logId = sid; const q = new URLSearchParams(location.search); sid ? q.set("log", sid) : q.delete("log");
  history.replaceState(null, "", location.pathname + (q.toString() ? `?${q}` : "")); renderCarLog();
  if (sid) $("#car-log").scrollIntoView({ block: "start", behavior: "smooth" });
}
OPS["car-log"] = (b) => openLog(b.dataset.id);
OPS["car-log-close"] = () => openLog("");

function renderCarLog() {
  const card = $("#car-log"); const s = read("sessions").find((x) => x.id === logId);
  card.classList.toggle("hidden", !s); if (!s) return;
  const L = s.log || {}; const sheet = sheetTab;
  const inp = (path, ph = "", type = "text", cls = "") => `<input class="${cls}" type="${type}" data-log="${path}" value="${esc(getPath(L, path) ?? "")}" placeholder="${esc(ph)}" />`;
  const area = (path, ph = "") => `<textarea data-log="${path}" rows="2" placeholder="${esc(ph)}">${esc(getPath(L, path) ?? "")}</textarea>`;
  const yn = (path) => { const v = getPath(L, path) || ""; return ["No", "Yes"].map((o) => `<label class="yn"><input type="radio" name="${path}" data-log="${path}" value="${o}" ${v === o ? "checked" : ""} />${o}</label>`).join(""); };
  // Setup sheet: labelled fields in clean grids. On the setdown, anything that differs from the setup is highlighted.
  const changed = (path) => sheet === "setdown" && L.setup && String(getPath(L, `setdown.${path}`) ?? "") !== String(getPath(L, `setup.${path}`) ?? "");
  const sIn = (path, ph = "", unit = "") => `<span class="sf${changed(path) ? " changed" : ""}">${inp(`${sheet}.${path}`, ph)}${unit ? `<i>${unit}</i>` : ""}</span>`;
  const field = (path, label, ph = "", unit = "") => `<label class="sheet-field${changed(path) ? " changed" : ""}"><span>${esc(label)}</span>${sIn(path, ph, unit)}</label>`;
  const group = (title, body, cls = "") => `<section class="sheet-group ${cls}"><h4>${esc(title)}</h4>${body}</section>`;
  const grid = (cols, rows) => `<div class="sheet-grid-wrap"><table class="sheet-grid"><thead><tr><th></th>${cols.map(([, l]) => `<th>${esc(l)}</th>`).join("")}</tr></thead><tbody>${rows.map(([label, cell]) => `<tr><th scope="row">${esc(label)}</th>${cols.map(([k]) => `<td>${cell(k)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const dirSel = (c) => { const path = `${c}.toeDir`; const v = getPath(L, `${sheet}.${path}`) || ""; return `<select data-log="${sheet}.${path}" class="${changed(path) ? "changed" : ""}" aria-label="Toe direction">${["", "in", "out"].map((o) => `<option value="${o}" ${v === o ? "selected" : ""}>${o || "—"}</option>`).join("")}</select>`; };
  const drsSel = () => { const v = getPath(L, `${sheet}.rearWing.drs`) || ""; return `<label class="sheet-field${changed("rearWing.drs") ? " changed" : ""}"><span>DRS</span><select data-log="${sheet}.rearWing.drs">${["", "On", "Off"].map((o) => `<option value="${o}" ${v === o ? "selected" : ""}>${o || "—"}</option>`).join("")}</select></label>`; };
  const ev = s.car === "EV";
  const P = peopleOf(s); const drivers = P.driverIds.map(memberName);

  card.innerHTML = `
    <div class="list-header"><div><p class="eyebrow">CAR LOG</p><h2>${esc(carName(s.car))} · ${esc(s.type)} · ${esc(s.date)}</h2><p class="hint">${esc(s.location || "")} Saves as you type.${L.updatedBy ? ` Last edited by ${esc(memberName(L.updatedBy))}.` : ""}</p></div><div class="row-actions"><button class="secondary" data-op="car-log-copy">Copy setup from last ${esc(carName(s.car))} session</button><button class="ghost" data-op="car-log-close">Close</button></div></div>

    <div class="log-grid">
      <div><h3>The test</h3>
        <label>What test is happening?${area("plan.test")}</label>
        <label>Any particular reason or thing we're testing for?${area("plan.reason")}</label>
        <label>Any current issues we know of?${area("plan.knownIssues")}</label>
        <label>Car run order${area("plan.runOrder", "Driver A: 3 laps warm-up, then …")}</label></div>
      <div><h3>Personnel</h3>
        <table class="log-table"><tr><th>Testing lead</th><td>${multiPick("people.leadIds", P.leadIds)}</td></tr>
        <tr><th>Driver(s)</th><td>${multiPick("people.driverIds", P.driverIds)}</td></tr>
        <tr><th>ESO(s)</th><td>${multiPick("people.esoIds", P.esoIds)}</td></tr>
        <tr><th>Other personnel<br><small>Name (role)</small></th><td>${multiPick("people.otherIds", P.otherIds)}${P.otherIds.length ? `<div class="roles-list">${P.otherIds.map((oid) => `<label class="inline">${esc(memberName(oid))}${inp(`people.roles.${oid}`, "role")}</label>`).join("")}</div>` : ""}</td></tr></table>
        <h3>Outside conditions</h3>
        <table class="log-table"><tr><th>Time of test</th><td>${inp("conditions.time", "", "time")}</td></tr><tr><th>Outside temp (°F)</th><td>${inp("conditions.temp", "", "number")}</td></tr><tr><th>Actively raining</th><td>${yn("conditions.raining")}</td></tr><tr><th>Damp track</th><td>${yn("conditions.damp")}</td></tr><tr><th>Wind (mph)</th><td>${inp("conditions.wind", "optional", "number")}</td></tr></table></div>
    </div>

    <h3>Car checks <span class="hint">${CAR_CHECKS.filter((_, i) => getPath(L, `checks.${i}.done`)).length}/${CAR_CHECKS.length} done before the car runs</span></h3>
    <table class="log-table checks"><thead><tr><th>Check</th><th>Done</th><th>Issues found?</th><th>If yes, what</th></tr></thead><tbody>${CAR_CHECKS.map((c, i) => {
      const na = (c === "EV active" || c === "Tractive battery inspection") && !ev; return `<tr class="${na ? "na" : ""}"><th>${esc(c)}${na ? ' <span class="hint">EV only</span>' : ""}</th><td><input type="checkbox" data-log="checks.${i}.done" ${getPath(L, `checks.${i}.done`) ? "checked" : ""} /></td><td>${yn(`checks.${i}.issue`)}</td><td>${inp(`checks.${i}.notes`)}</td></tr>`; }).join("")}</tbody></table>

    <div class="list-header sheet-head"><h3>Setup sheet</h3><div class="seg"><button class="${sheet === "setup" ? "active" : ""}" data-sheet="setup">Setup (before)</button><button class="${sheet === "setdown" ? "active" : ""}" data-sheet="setdown">Setdown (after)</button></div>${sheet === "setdown" ? `<button class="secondary" data-op="car-log-setdown">Copy from setup</button>` : ""}</div>
    ${sheet === "setdown" && L.setup ? `<p class="hint sheet-legend"><span class="changed-key"></span> Changed from the setup</p>` : ""}
    <div class="setup-sheet">
      ${group("Session", `<div class="sheet-fields">${field("name", "Name", sheet === "setup" ? "Setup" : "Setdown")}${field("event", "Event", s.type)}${field("drivers", "Driver(s)", drivers.join(", "))}${field("track", "Track", s.location)}${field("lapDist", "Lap distance", "", "km")}${field("date", "Date", s.date)}${field("car", "Car", carName(s.car))}</div>`, "session")}
      ${group("Powertrain & brakes", `<div class="sheet-fields">${field("motor", ev ? "Motor" : "Engine map", ev ? "EMRAX 208 MV" : "")}${field("voltage", sheet === "setup" ? "Start voltage" : "End voltage", "", "V")}${field("powerLimit", "Power limit", "", "kW")}${field("finalDrive", "Final drive", "11T/45T")}${field("chain", "Chain", "420")}${field("brakeBias", "Brake bias", "58% F")}</div>`)}
      ${group("Corners", grid(CORNERS.map(([c]) => [c, c.toUpperCase()]), [
        ["Camber", (c) => sIn(`${c}.camber`, "", "°")],
        ["Toe shims", (c) => `<span class="sf-pair">${sIn(`${c}.toeShims`)}${dirSel(c)}</span>`],
        ["Corner weight", (c) => sIn(`${c}.cornerWeight`, "", "kg")],
        ["Tire pressure", (c) => sIn(`${c}.tirePress`, "", "psi")]]))}
      <div class="sheet-two">
        ${group("Suspension", grid([["front", "Front"], ["rear", "Rear"]], [["Springs", (e) => sIn(`${e}Susp.springs`, "", "lb/in")], ["Ride height", (e) => sIn(`${e}Susp.rideHeight`, "", "mm")]]))}
        ${group("Aero", `${grid([["frontWing", "Front wing"], ["rearWing", "Rear wing"]], [["FL endplate", (w) => sIn(`${w}.flEp`, "", "mm")], ["FR endplate", (w) => sIn(`${w}.frEp`, "", "mm")], ["RL endplate", (w) => sIn(`${w}.rlEp`, "", "mm")], ["RR endplate", (w) => sIn(`${w}.rrEp`, "", "mm")]])}<div class="sheet-fields">${field("rearWing.drag", "Rear wing drag setting")}${drsSel()}</div>`)}
      </div>
    </div>

    <div class="log-grid">
    </div>
    ${lapSheet()}
    <div class="log-conclusion"><h3>Conclusion</h3><p class="hint">How did the car perform? Any failures? Did it complete the test? What needs fixing? Drivability, scraping, car faults (inverter, IMD, BMS…).</p>
      <textarea data-log="conclusion" class="conclusion-box" rows="10" maxlength="${CONCLUSION_CHARS}">${esc(L.conclusion || "")}</textarea>
      <p class="hint char-count" id="conclusion-count">${(L.conclusion || "").length} / ${CONCLUSION_CHARS}</p>
      <h3>Data <span class="pill">Roadmap</span></h3><p class="hint">Importing an MCAP CSV export into the session (channels, lap times, faults) is planned. For now, put the log link in the session's Data link.</p></div>`;
  function lapSheet() {
    const laps = Array.isArray(L.lapTimes) ? L.lapTimes : [];
    const drvOpts = (v) => `<option value="">—</option>${P.driverIds.map((d) => `<option value="${d}" ${v === d ? "selected" : ""}>${esc(memberName(d))}</option>`).join("")}`;
    const best = laps.reduce((b, l) => { const t = lapTotal(l); return t != null && (b == null || t < b) ? t : b; }, null);
    const rows = laps.map((l, i) => { const t = lapTotal(l); return `<tr class="${t != null && t === best ? "best" : ""}"><td class="n">${i + 1}</td>
      <td><select data-log="lapTimes.${i}.driver">${drvOpts(l.driver)}</select></td>
      <td><input data-log="lapTimes.${i}.time" value="${esc(l.time || "")}" placeholder="1:05.32" inputmode="decimal" /></td>
      <td><input data-log="lapTimes.${i}.cones" value="${esc(l.cones || "")}" type="number" min="0" /></td>
      <td><input data-log="lapTimes.${i}.offs" value="${esc(l.offs || "")}" type="number" min="0" /></td>
      <td class="total">${fmtLap(t)}</td>
      <td><input data-log="lapTimes.${i}.notes" value="${esc(l.notes || "")}" placeholder="Notes" /></td>
      <td><button class="ghost small" data-op="lap-del" data-i="${i}" title="Remove lap" aria-label="Remove lap ${i + 1}">✕</button></td></tr>`; }).join("");
    const per = P.driverIds.map((d) => { const mine = laps.filter((l) => l.driver === d); const ts = mine.map(lapTotal).filter((t) => t != null);
      return `<tr><th>${esc(memberName(d))}</th><td>${mine.length}</td><td>${fmtLap(ts.length ? Math.min(...ts) : null)}</td><td>${fmtLap(ts.length ? ts.reduce((a, b) => a + b, 0) / ts.length : null)}</td></tr>`; }).join("");
    return `<div class="lap-sheet"><div class="lap-head"><h3>Laps completed</h3><div class="lap-actions"><button data-op="lap-add">+ Add lap</button><button class="ghost" data-op="lap-csv">Download CSV</button></div></div>
      <p class="hint">Type laps in, or copy rows from Excel and paste into any cell (driver, time, cones, offs, notes). Time is m:ss.xx or seconds; total adds ${CONE_S} s per cone and ${OFF_S} s per off course. The fastest lap is highlighted.</p>
      <div class="lap-wrap"><table class="lap-table"><thead><tr><th>#</th><th>Driver</th><th>Raw time</th><th>Cones</th><th>Offs</th><th>Total</th><th>Notes</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="8" class="hint">No laps yet. Click + Add lap or paste from Excel.</td></tr>'}</tbody></table></div>
      ${P.driverIds.length ? `<h4>Per driver</h4><table class="log-table lap-summary"><tr><th>Driver</th><th>Laps</th><th>Best</th><th>Average</th></tr>${per}</table>` : '<p class="hint">Pick the drivers under Personnel to assign laps.</p>'}
      ${safeUrl(L.timingUrl) ? `<p class="hint">Older timing sheet: <a href="${esc(L.timingUrl)}" target="_blank" rel="noopener">open link</a></p>` : ""}</div>`;
  }
  card.querySelectorAll("textarea[data-log]:not(.conclusion-box)").forEach((t) => { t.rows = Math.max(2, t.value.split("\n").length); });
}
function saveLog(path, value) {
  const list = read("sessions"); const s = list.find((x) => x.id === logId); if (!s) return;
  s.log ||= {}; setPath(s.log, path, value); s.log.updatedBy = me().id; s.log.updatedAt = new Date().toISOString(); write("sessions", list);
}
document.addEventListener("change", (e) => {
  const el = e.target.closest("[data-log]"); if (!el || !onPage("#car-log")) return;
  saveLog(el.dataset.log, el.type === "checkbox" ? el.checked : el.value);
  if (el.dataset.log.startsWith("lapTimes.") ||el.type === "radio" || el.type === "checkbox" || el.tagName === "SELECT" || el.dataset.log === "timingUrl" || (sheetTab === "setdown" && el.dataset.log.startsWith("setdown."))) renderCarLog();
});
document.addEventListener("input", (e) => { if (e.target.dataset?.log === "conclusion") { const c = document.getElementById("conclusion-count"); if (c) c.textContent = `${e.target.value.length} / ${CONCLUSION_CHARS}`; } });
const editLaps = (fn) => { const list = read("sessions"); const s = list.find((x) => x.id === logId); if (!s) return; s.log ||= {}; s.log.lapTimes = Array.isArray(s.log.lapTimes) ? s.log.lapTimes : []; fn(s.log.lapTimes, s); s.log.updatedBy = me().id; s.log.updatedAt = new Date().toISOString(); write("sessions", list); renderCarLog(); };
OPS["lap-add"] = () => editLaps((laps, s) => { const prev = laps[laps.length - 1]; laps.push({ driver: prev?.driver || peopleOf(s).driverIds[0] || "", time: "", cones: "", offs: "", notes: "" }); setTimeout(() => { const ins = document.querySelectorAll('.lap-table [data-log$=".time"]'); ins[ins.length - 1]?.focus(); }); });
OPS["lap-del"] = (b) => editLaps((laps) => laps.splice(Number(b.dataset.i), 1));
OPS["lap-csv"] = () => { const s = read("sessions").find((x) => x.id === logId); const laps = s?.log?.lapTimes || []; const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csv = [["Lap", "Driver", "Raw time", "Cones", "Offs", "Total", "Notes"], ...laps.map((l, i) => [i + 1, l.driver ? memberName(l.driver) : "", l.time, l.cones, l.offs, fmtLap(lapTotal(l)), l.notes])].map((r) => r.map(q).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `laps-${s?.date || "session"}.csv`; a.click(); };
// Paste rows straight from Excel (tab-separated) into the lap table.
document.addEventListener("paste", (e) => {
  const cell = e.target.closest?.(".lap-table [data-log]"); if (!cell || !onPage("#car-log")) return;
  const text = e.clipboardData.getData("text"); if (!text.includes("\t") && !text.includes("\n")) return;
  e.preventDefault();
  const [, start, key] = cell.dataset.log.split("."); const cols = ["driver", "time", "cones", "offs", "notes"]; const c0 = Math.max(0, cols.indexOf(key));
  const rows = text.replace(/\r/g, "").split("\n").filter((r) => r.trim()).map((r) => r.split("\t"));
  editLaps((laps, s) => { const drivers = peopleOf(s).driverIds;
    const findDriver = (v) => { v = String(v).trim().toLowerCase(); return drivers.find((d) => memberName(d).toLowerCase() === v || memberName(d).toLowerCase().split(" ")[0] === v) || ""; };
    rows.forEach((r, ri) => { const i = Number(start) + ri; laps[i] ||= { driver: "", time: "", cones: "", offs: "", notes: "" };
      r.forEach((v, ci) => { const k = cols[c0 + ci]; if (k) laps[i][k] = k === "driver" ? findDriver(v) : v.trim(); }); }); });
  flash(`Pasted ${rows.length} row${rows.length === 1 ? "" : "s"}.`);
});
document.addEventListener("click", (e) => { const b = e.target.closest("[data-sheet]"); if (b && onPage("#car-log")) { sheetTab = b.dataset.sheet; renderCarLog(); } });
OPS["car-log-setdown"] = () => { const list = read("sessions"); const s = list.find((x) => x.id === logId); s.log ||= {}; s.log.setdown = { ...cleanSheet(s.log.setup), name: "Setdown", voltage: "" }; write("sessions", list); renderCarLog(); flash("Setdown starts from the setup values. Change what moved."); };
OPS["car-log-copy"] = () => {
  const list = read("sessions"); const s = list.find((x) => x.id === logId);
  const prev = list.filter((x) => x.id !== s.id && x.car === s.car && x.log && (x.log.setdown || x.log.setup) && x.date <= s.date).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!prev) return flash(`No earlier ${carName(s.car)} session has a setup sheet.`);
  s.log ||= {}; s.log.setup = { ...cleanSheet(prev.log.setdown || prev.log.setup), name: "Setup", event: "", date: "", track: "", drivers: "", voltage: "" };
  write("sessions", list); sheetTab = "setup"; renderCarLog(); flash(`Copied the ${prev.log.setdown ? "setdown" : "setup"} from ${prev.date}.`);
};

// After logging a session, open its car log.
document.addEventListener("submit", (e) => {
  if (e.target.id !== "session-form") return;
  const before = new Set(read("sessions").map((x) => x.id));
  setTimeout(() => { const fresh = read("sessions").find((x) => !before.has(x.id)); if (fresh) openLog(fresh.id); }, 0);
}, true);

// People are stored as member ids. Older logs kept free text, which is matched to names where possible.
function peopleOf(s) {
  const p = s.log?.people || {}; const team = read("team"); const byName = (txt) => String(txt || "").split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean).map((n) => team.find((m) => m.name.toLowerCase() === n)?.id).filter(Boolean);
  return { leadIds: p.leadIds || (p.leadId ? [p.leadId] : []), driverIds: p.driverIds || (p.drivers ? byName(p.drivers) : s.driverId ? [s.driverId] : []), esoIds: p.esoIds || byName(p.esos), otherIds: p.otherIds || byName(p.other) };
}
// Dropdown with a search box and a checkbox per member; the summary lists who's picked.
function multiPick(path, ids) {
  const team = [...read("team")].sort((a, b) => a.name.localeCompare(b.name)); const picked = team.filter((m) => ids.includes(m.id)); const rest = team.filter((m) => !ids.includes(m.id));
  const row = (m) => `<label class="msel-opt"><input type="checkbox" data-log-multi="${path}" value="${m.id}" ${ids.includes(m.id) ? "checked" : ""} />${esc(m.name)}</label>`;
  return `<details class="msel" data-msel="${path}"><summary>${picked.length ? picked.map((m) => `<span class="pill">${esc(m.name)}</span>`).join(" ") : '<span class="hint">Select names…</span>'}</summary><div class="msel-panel"><input type="search" class="msel-search" placeholder="Search names" /><div class="msel-list">${[...picked, ...rest].map(row).join("")}</div></div></details>`;
}
document.addEventListener("change", (e) => {
  const cb = e.target.closest("[data-log-multi]"); if (!cb || !onPage("#car-log")) return;
  const box = cb.closest(".msel"); const ids = [...box.querySelectorAll("[data-log-multi]:checked")].map((x) => x.value);
  saveLog(cb.dataset.logMulti, ids);
  box.querySelector("summary").innerHTML = ids.length ? ids.map((i) => `<span class="pill">${esc(memberName(i))}</span>`).join(" ") : '<span class="hint">Select names…</span>';
});
document.addEventListener("input", (e) => { const q = e.target.closest(".msel-search"); if (!q) return; const t = q.value.toLowerCase(); q.closest(".msel").querySelectorAll(".msel-opt").forEach((o) => { o.hidden = !o.textContent.toLowerCase().includes(t); }); });
// Redraw when a picker closes, so the laps table and role boxes follow the names chosen.
document.addEventListener("toggle", (e) => { if (e.target.matches?.(".msel") && !e.target.open && onPage("#car-log")) renderCarLog(); }, true);
// Only one picker open at a time.
document.addEventListener("toggle", (e) => { if (e.target.matches?.(".msel") && e.target.open) document.querySelectorAll(".msel[open]").forEach((d) => { if (d !== e.target) d.open = false; }); }, true);

// Demo: a filled-in car log on the most recent EV session.
EXT.seeds.push((team) => {
  const list = read("sessions"); const s = [...list].filter((x) => x.car === "EV").sort((a, b) => b.date.localeCompare(a.date))[0]; if (!s) return;
  const lead = team.find((m) => (m.leads || []).includes("Vehicle Dynamics")) || team[0];
  const base = { name: "Setup", event: s.type, track: s.location, date: s.date, car: carName("EV"), motor: "EMRAX 208 MV", voltage: "588", powerLimit: "80 kW", finalDrive: "11T/45T", chain: "420", brakeBias: "58% F",
    frontWing: { flEp: "45", frEp: "45", rlEp: "52", rrEp: "52" }, rearWing: { flEp: "120", frEp: "120", rlEp: "128", rrEp: "128", drag: "Low", drs: "Off" },
    fl: { toeShims: "2", toeDir: "out", camber: "-1.8", cornerWeight: "68", tirePress: "12" }, fr: { toeShims: "2", toeDir: "out", camber: "-1.8", cornerWeight: "67", tirePress: "12" },
    rl: { toeShims: "1", toeDir: "in", camber: "-1.2", cornerWeight: "74", tirePress: "11" }, rr: { toeShims: "1", toeDir: "in", camber: "-1.2", cornerWeight: "75", tirePress: "11" },
    frontSusp: { springs: "250", rideHeight: "30" }, rearSusp: { springs: "300", rideHeight: "35" } };
  s.log = {
    plan: { test: `${s.type} run, 22 laps`, reason: "Check accumulator temps over a full stint", knownIssues: "Inverter derated at the last shakedown", runOrder: "Driver 1: 11 laps, swap, Driver 2: 11 laps" },
    people: { leadIds: [lead.id], driverIds: [s.driverId, ...team.filter((m) => (m.subteams || []).includes("Vehicle Dynamics") && m.id !== s.driverId).slice(0, 1).map((m) => m.id)].filter(Boolean), esoIds: team.filter((m) => (m.subteams || []).includes("Low Voltage")).slice(0, 1).map((m) => m.id), otherIds: [], roles: {} },
    conditions: { time: "14:30", temp: "68", raining: "No", damp: "No", wind: "" },
    checks: CAR_CHECKS.map((_, i) => ({ done: true, issue: i === 6 ? "Yes" : "No", notes: i === 6 ? "Topped up coolant, small air bubble" : "" })),
    setup: base, setdown: { ...JSON.parse(JSON.stringify(base)), name: "Setdown", voltage: "521", fl: { ...base.fl, tirePress: "14" }, fr: { ...base.fr, tirePress: "14" } },
    laps: { [s.driverId]: s.laps }, lapTimes: Array.from({ length: Math.min(Number(s.laps) || 0, 6) }, (_, i) => ({ driver: s.driverId, time: `1:${String(4 + (i % 3)).padStart(2, "0")}.${String(10 + i * 7).slice(-2)}`, cones: i === 2 ? "1" : "", offs: "", notes: i === 0 ? "Warm-up" : "" })), timingUrl: "", conclusion: "Completed the full stint. Accumulator stayed under 52 °C. No faults. Slight understeer mid-corner; try a softer front bar next time.", updatedBy: lead.id
  };
  write("sessions", list);
});

EXT.renders.push(["#car-log", renderCarLog]);
