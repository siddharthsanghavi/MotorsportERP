// Cloudflare Pages Function: POST /api/bug creates a GitHub issue from a bug report.
// Set these in Cloudflare (Pages project → Settings → Variables and Secrets):
//   GITHUB_TOKEN  (secret) fine-grained token with "Issues: Read and write" on the repo only
//   GITHUB_REPO   optional, defaults to siddharthsanghavi/MotorsportERP
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const clip = (v, n) => String(v ?? "").slice(0, n);

export async function onRequestPost({ request, env }) {
  if (!env.GITHUB_TOKEN) return json({ error: "GITHUB_TOKEN is not set" }, 500);
  // Only accept reports from this site.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== new URL(request.url).host) return json({ error: "Wrong origin" }, 403);
  let b; try { b = await request.json(); } catch { return json({ error: "Bad JSON" }, 400); }
  const title = clip(b.title, 200).trim(); if (!title) return json({ error: "Title required" }, 400);
  const body = [
    `**Page:** ${clip(b.page, 100)} (${clip(b.url, 200)})`, `**Severity:** ${clip(b.severity, 60)}`,
    `**Reported by:** ${clip(b.reporter, 80)}`, `**Browser:** ${clip(b.browser, 60)}`,
    "", "**Steps**", clip(b.steps, 4000) || "-", "", "**Expected**", clip(b.expected, 4000) || "-",
    "", "_Sent from the in-app bug reporter._"
  ].join("\n");
  const repo = env.GITHUB_REPO || "siddharthsanghavi/MotorsportERP";
  const r = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json", "user-agent": "motorsport-erp-bug-reporter", "content-type": "application/json" },
    body: JSON.stringify({ title, body, labels: ["bug"] })
  });
  if (!r.ok) return json({ error: `GitHub said ${r.status}` }, 502);
  const issue = await r.json();
  return json({ number: issue.number, url: issue.html_url });
}
