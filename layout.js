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
    flash(`Loaded ${spec.rooms.map((r) => r.title).join(" and ")}.`);
  };
  frame.src = frame.src; frame.addEventListener("load", build, { once: true });
}
OPS["layout-team-spaces"] = () => seedTeamSpaces(true);
if (onPage("#layout-frame")) seedTeamSpaces(false);
