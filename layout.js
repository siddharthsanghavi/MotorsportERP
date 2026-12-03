// Shop layout: the LabLayout designer (lablayout/builder.html) runs in a frame on layout.html.
// It shares this site's localStorage, so its floor plan is part of the workspace backup and is cleared with it.
Object.assign(KEYS, { shopLayout: "lablayout-builder" });

// LabLayout's drawer item box takes one item per line as "3x Name". Copy the stock list in that form, grouped by location.
OPS["layout-push-stock"] = async () => {
  const stock = read("stock"); if (!stock.length) return flash("There's no stock to send yet.");
  const byLoc = {}; stock.forEach((s) => { (byLoc[s.location || "No location"] ||= []).push(`${Number(s.qty) || 1}x ${s.name}`); });
  const text = Object.entries(byLoc).sort().map(([loc, items]) => `# ${loc}\n${items.join("\n")}`).join("\n\n");
  try { await navigator.clipboard.writeText(text); flash(`Copied ${stock.length} stock items, grouped by location. In the layout, open a drawer in Inventory mode and paste the lines for that bin.`); }
  catch { openForm("Stock list for the layout", [["list", "Copy these lines into a drawer's item box", "textarea"]], { list: text }, () => {}); }
};

// First visit: build the team's areas (Shop, Trailer, …) from lablayout/team-spaces.json.
// After that the plan lives in this browser; "Load team spaces" rebuilds it from the file.
async function seedTeamSpaces(force) {
  const frame = document.getElementById("layout-frame"); if (!frame) return;
  if (!force && localStorage.getItem(KEYS.shopLayout)) return;
  if (force && !confirm("Replace the layout in this browser with the team's Shop and Trailer from the file? Inventory you've added to these rooms will be lost.")) return;
  const spec = await fetch("lablayout/team-spaces.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => null); if (!spec) return flash("Couldn't load the team spaces file.");
  localStorage.removeItem(KEYS.shopLayout);
  const build = () => {
    const W = frame.contentWindow, LL = W.LabLayout, doc = frame.contentDocument; if (!LL) return setTimeout(build, 200);
    spec.rooms.forEach((room, i) => { if (i) doc.getElementById("bRoomAdd")?.click(); const r = LL.importSpec(room); if (!r.ok) console.warn("LabLayout:", room.title, r.errors); });
    doc.querySelector('#rooms [data-room="0"]')?.click();
    try { localStorage.setItem("merp-team-spaces-version", String(spec.version || 1)); } catch { /* storage blocked */ }
    $("#layout-update").hidden = true;
    flash(`Loaded ${spec.rooms.map((r) => r.title).join(" and ")}.`);
  };
  frame.src = frame.src; frame.addEventListener("load", build, { once: true });
}
OPS["layout-team-spaces"] = () => seedTeamSpaces(true);
if (onPage("#layout-frame")) seedTeamSpaces(false).then(checkTeamSpacesVersion);
// When the team layout file is newer than the copy saved in this browser, say so (rebuilding would replace drawer contents, so it's the user's call).
async function checkTeamSpacesVersion() {
  const spec = await fetch("lablayout/team-spaces.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => null); if (!spec) return;
  let have = 0; try { have = Number(localStorage.getItem("merp-team-spaces-version") || 0); } catch { /* storage blocked */ }
  if (have >= (spec.version || 1)) return;
  if (!localStorage.getItem(KEYS.shopLayout)) return;
  $("#layout-update").hidden = false;
}

// ----- Move orders: requests to move a piece of equipment (a toolbox to the trailer, a cart to another bay). -----
// Requested → Scheduled (a lead assigns who moves it and when) → Moved. When it's marked Moved and the destination
// is one of the layout's areas, the piece moves on the map with its drawers and everything tracked in them.
Object.assign(KEYS, { moves: "motorsport-erp-moves" });
nouns.moves = "move order";
const MOVE_STATUSES = ["Requested", "Scheduled", "Moved", "Cancelled"];
const layoutProject = () => { try { const j = JSON.parse(localStorage.getItem(KEYS.shopLayout)); return j && j.rooms ? j : null; } catch { return null; } };
const layoutRooms = () => (layoutProject()?.rooms || []).map((r, i) => ({ i, title: r.title || `Room ${i + 1}`, units: (r.units || []).filter((u) => u.kind !== "door" && !u.mapOnly) }));
const findPiece = (pid) => { for (const r of layoutRooms()) { const u = r.units.find((x) => x.id === pid); if (u) return { room: r, unit: u }; } return null; };
const canRunMoves = (u = me()) => !!u.id && (isLeader(u) || has("Shop Lead", u) || isLeadPlus(u));

EXT.can.push((action, key, row, u) => {
  if (key !== "moves") return undefined;
  if (action === "create") return !!u.id;
  if (action === "delete") return canRunMoves(u) || (own(row, u) && row.status === "Requested");
  return canRunMoves(u) || row?.assigneeId === u.id || own(row, u);
});

// Move the unit (and its tracked contents, which live under the room's storeKey by cell id) into another room.
function relocatePiece(pid, toIdx) {
  const proj = layoutProject(); if (!proj) return false;
  const fromIdx = proj.rooms.findIndex((r) => (r.units || []).some((u) => u.id === pid)); if (fromIdx < 0 || fromIdx === toIdx) return false;
  const from = proj.rooms[fromIdx], to = proj.rooms[toIdx]; const unit = from.units.find((u) => u.id === pid);
  // Give it an id that's free in the destination, and carry the drawer ids along.
  let nid = unit.id; const taken = new Set((to.units || []).map((u) => u.id)); let n = 1; while (taken.has(nid)) nid = `${unit.id}m${n++}`;
  const moved = JSON.parse(JSON.stringify(unit).split(`"${unit.id}-`).join(`"${nid}-`)); moved.id = nid;
  // Where it lands: the spot of a same-named placeholder in that area (e.g. the toolbox's place in the trailer),
  // else the spot it had last time it was there, else near where it sat, kept inside the walls.
  moved.spots = { ...(unit.spots || {}), [from.title]: { x: unit.x, y: unit.y, w: unit.w, d: unit.d } };
  const twin = (to.units || []).find((u) => u.id !== pid && u.kind !== 'door' && String(u.name).trim().toLowerCase() === String(unit.name).trim().toLowerCase());
  const spot = twin ? { x: twin.x, y: twin.y, w: twin.w, d: twin.d } : moved.spots[to.title];
  if (spot) { moved.x = spot.x; moved.y = spot.y; if (spot.w && spot.d && Math.abs(spot.w - moved.d) < 0.01 && Math.abs(spot.d - moved.w) < 0.01) { moved.w = spot.w; moved.d = spot.d; } }
  else { const xs = to.room.poly.map((p) => p[0]), ys = to.room.poly.map((p) => p[1]);
    moved.x = Math.max(Math.min(...xs), Math.min(unit.x, Math.max(...xs) - moved.w)); moved.y = Math.max(Math.min(...ys), Math.min(unit.y, Math.max(...ys) - moved.d)); }
  from.units = from.units.filter((u) => u.id !== pid); to.units = [...(to.units || []).filter((u) => u !== twin), moved];
  // A placeholder's own tracked contents join the moved piece's.
  if (twin) { try { const B = JSON.parse(localStorage.getItem(to.storeKey) || 'null'); if (B?.items) { Object.keys(B.items).filter((k) => k.startsWith(twin.id + "-")).forEach((k) => { const nk = k.replace(twin.id, nid); B.items[nk] = [...(B.items[nk] || []), ...B.items[k]]; delete B.items[k]; }); localStorage.setItem(to.storeKey, JSON.stringify(B)); } } catch { /* leave them */ } }
  // Tracked items: LabLayout keeps each room's inventory in its own store; move this piece's cells across.
  try {
    const sk = (r) => r.storeKey && localStorage.getItem(r.storeKey) ? r.storeKey : null; const a = sk(from), b = to.storeKey;
    if (a && b) { const A = JSON.parse(localStorage.getItem(a)), B = JSON.parse(localStorage.getItem(b) || "null") || { items: {} };
      if (A.items) { B.items ||= {}; Object.keys(A.items).filter((k) => k === unit.id || k.startsWith(`${unit.id}-`)).forEach((k) => { B.items[k.replace(unit.id, nid)] = A.items[k]; delete A.items[k]; });
        localStorage.setItem(a, JSON.stringify(A)); localStorage.setItem(b, JSON.stringify(B)); } }
  } catch { /* contents stay where they were; the piece still moves */ }
  localStorage.setItem(KEYS.shopLayout, JSON.stringify(proj));
  const f = document.getElementById("layout-frame"); if (f) f.src = f.src;
  return nid;
}

function moveFields(row = {}) {
  const pieces = layoutRooms().flatMap((r) => r.units.map((u) => [u.id, `${u.name} (${r.title})`]));
  return [["pieceId", "Equipment", "select", [["", "— Pick a piece —"], ...pieces, ["__other", "Something not on the map"]]], ["pieceName", "If not on the map, what is it?", "text"],
    ["to", "Move to", "select", [...layoutRooms().map((r) => [`room:${r.i}`, r.title]), ["Competition / off-site", "Competition / off-site"], ["Other (say in notes)", "Other (say in notes)"]]],
    ["neededBy", "Needed by", "date"], ["reason", "Why", "text"], ["notes", "Notes", "textarea"]];
}
const toLabel = (m) => (String(m.to).startsWith("room:") ? (layoutRooms()[Number(m.to.slice(5))]?.title || "—") : m.to);
const pieceLabel = (m) => (m.pieceId && m.pieceId !== "__other" ? (findPiece(m.pieceId)?.unit.name || m.pieceName || "(removed piece)") : m.pieceName || "—");

OPS["move-new"] = () => openForm("Request a move", moveFields(), { neededBy: todayISO() }, (v) => {
  if (!v.pieceId || (v.pieceId === "__other" && !v.pieceName.trim())) return flash("Pick the equipment to move.");
  const at = v.pieceId !== "__other" ? findPiece(v.pieceId) : null;
  const row = { id: id(), ...v, pieceName: at ? at.unit.name : v.pieceName.trim(), from: at ? at.room.title : "", status: "Requested", assigneeId: "", when: "", createdBy: me().id, createdAt: new Date().toISOString() };
  write("moves", [...read("moves"), row]); logEvent(`requested moving ${row.pieceName} to ${toLabel(row)}`);
  notify(read("team").filter((m) => canRunMoves(m)).map((m) => m.id), `Move request: ${row.pieceName} → ${toLabel(row)}${row.neededBy ? ` by ${row.neededBy}` : ""}`);
  renderMoves();
});
OPS["move-schedule"] = (b) => { const m = read("moves").find((x) => x.id === b.dataset.id);
  openForm(`Schedule: ${m.pieceName}`, [["assigneeId", "Who moves it", "member"], ["when", "When", "date"], ["notes", "Notes", "textarea"]], { when: m.neededBy, ...m }, (v) => {
    if (!v.assigneeId) return flash("Pick who will move it.");
    const list = read("moves"); Object.assign(list.find((x) => x.id === m.id), v, { status: "Scheduled" }); write("moves", list);
    notify([v.assigneeId], `Move ${m.pieceName} → ${toLabel(m)}${v.when ? ` on ${v.when}` : ""}`); renderMoves(); }); };
OPS["move-done"] = (b) => { const list = read("moves"); const m = list.find((x) => x.id === b.dataset.id);
  let note = "";
  if (String(m.to).startsWith("room:") && m.pieceId && m.pieceId !== "__other") { const nid = relocatePiece(m.pieceId, Number(m.to.slice(5))); if (nid) { m.pieceId = nid; note = " It's been moved on the map."; } }
  Object.assign(m, { status: "Moved", movedBy: me().id, movedAt: new Date().toISOString() }); write("moves", list);
  if (m.createdBy && m.createdBy !== me().id) notify([m.createdBy], `${m.pieceName} was moved to ${toLabel(m)}.`);
  logEvent(`moved ${m.pieceName} to ${toLabel(m)}`); flash(`Marked moved.${note}`); renderMoves(); };
OPS["move-cancel"] = (b) => { const list = read("moves"); Object.assign(list.find((x) => x.id === b.dataset.id), { status: "Cancelled" }); write("moves", list); renderMoves(); };
OPS["move-del"] = (b) => { write("moves", read("moves").filter((x) => x.id !== b.dataset.id)); renderMoves(); };

let moveShowDone = false;
function renderMoves() {
  const box = $("#moves-body"); const all = [...read("moves")].sort((a, b) => String(a.neededBy || "9").localeCompare(String(b.neededBy || "9")));
  const rows = all.filter((m) => moveShowDone || ["Requested", "Scheduled"].includes(m.status)); const u = me();
  $("#moves-count").textContent = `${all.filter((m) => ["Requested", "Scheduled"].includes(m.status)).length} open`;
  box.innerHTML = rows.map((m) => { const late = ["Requested", "Scheduled"].includes(m.status) && m.neededBy && m.neededBy < todayISO();
    const acts = [m.status === "Requested" && canRunMoves(u) ? `<button class="link" data-op="move-schedule" data-id="${m.id}">Schedule</button>` : "",
      m.status === "Scheduled" && (m.assigneeId === u.id || canRunMoves(u)) ? `<button class="link" data-op="move-done" data-id="${m.id}">Mark moved</button>` : "",
      ["Requested", "Scheduled"].includes(m.status) && can("edit", "moves", m) ? `<button class="link" data-op="move-cancel" data-id="${m.id}">Cancel</button>` : "",
      can("delete", "moves", m) && !["Requested", "Scheduled"].includes(m.status) ? `<button class="link danger" data-op="move-del" data-id="${m.id}">Delete</button>` : ""].filter(Boolean).join(" ");
    return `<tr class="${late ? "row-warn" : ""}"><td><strong>${esc(pieceLabel(m))}</strong>${m.reason ? `<div class="hint">${esc(m.reason)}</div>` : ""}</td><td>${esc(m.from || "—")} → <b>${esc(toLabel(m))}</b></td>
      <td>${esc(m.neededBy || "—")}${late ? " ⚠" : ""}</td><td><span class="status">${esc(m.status)}</span>${m.assigneeId ? `<div class="hint">${esc(memberName(m.assigneeId))}${m.when ? ` · ${esc(m.when)}` : ""}</div>` : ""}</td><td>${esc(memberName(m.createdBy))}</td><td>${acts}</td></tr>`; }).join("");
  $("#moves-empty").style.display = rows.length ? "none" : "block";
  $("#moves-done-toggle").textContent = moveShowDone ? "Hide finished" : "Show finished";
}
OPS["moves-toggle"] = () => { moveShowDone = !moveShowDone; renderMoves(); };
EXT.renders.push(["#moves-body", renderMoves]);
EXT.inbox.push((u) => [
  ...(canRunMoves(u) ? read("moves").filter((m) => m.status === "Requested").map((m) => `Move request: schedule ${m.pieceName} → ${toLabel(m)}`) : []),
  ...read("moves").filter((m) => m.status === "Scheduled" && m.assigneeId === u.id).map((m) => `Move ${m.pieceName} → ${toLabel(m)}${m.when ? ` (${m.when})` : ""}`)]);
// Anyone who had Events mode open lands in Edit layout instead.
try { if (localStorage.getItem("lablayout-mode") === "event") localStorage.setItem("lablayout-mode", "edit"); } catch { /* storage blocked */ }
