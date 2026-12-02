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
