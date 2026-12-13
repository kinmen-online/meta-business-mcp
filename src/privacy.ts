import type { Env } from "./env";

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]!);

function contactLine(env: Env): string {
  const c = env.PRIVACY_CONTACT?.trim();
  return c
    ? `Contact the operator of this server: <strong>${esc(c)}</strong>.`
    : "Contact the operator of this server by messaging their Facebook Page or Instagram account.";
}

function page(title: string, body: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#222}h1{font-size:1.5rem}code{background:#f3f3f3;padding:0 .2em}</style></head>
<body><h1>${title}</h1>${body}</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

export function privacyPage(env: Env): Response {
  return page(
    "Privacy policy",
    `<p>This is a self-hosted Meta Business MCP server. A business runs it on its own Cloudflare account to manage its own Facebook Page and Instagram account through AI assistants.</p>
<h2>What is stored</h2>
<ul>
<li><strong>Write audit log</strong>: which tool ran, which staff key ran it, when, and the IDs Meta returned (for example a post or comment ID). Message text of private messages is not stored.</li>
<li><strong>Metric snapshots</strong>: aggregated Page and account numbers such as reach and follower counts.</li>
<li><strong>Instagram webhook events</strong>, if enabled: message ID, sender and recipient IDs, time, and whether it was sent by the business. The message text is not stored.</li>
</ul>
<h2>What is not stored</h2>
<p>Private message text, passwords, and payment data. Comments and messages are read from Meta only when a staff member asks, and are not kept on this server.</p>
<h2>Who sees the data</h2>
<ul>
<li>The stored data above stays in the operator's own Cloudflare account.</li>
<li>When staff use a tool through an AI assistant (for example Claude or ChatGPT), the tool's result, which can include comment text, message text, and the sender's ID or username, is sent to that AI assistant. The assistant's provider processes it under its own terms.</li>
<li>The operator does not sell this data.</li>
</ul>
<h2>Deletion</h2>
<p>See <a href="/data-deletion">/data-deletion</a>. ${contactLine(env)}</p>`,
  );
}

export function dataDeletionPage(env: Env): Response {
  return page(
    "Data deletion instructions",
    `<p>To ask for your data to be deleted from this server:</p>
<ol>
<li>${contactLine(env)} Say that you want your data deleted and include your Instagram username or Facebook name.</li>
<li>The operator will delete the webhook events that carry your Instagram-scoped ID, and any audit log rows that mention your comment or message IDs, within 30 days.</li>
</ol>
<p>Content on Facebook or Instagram itself (your comments and messages) is controlled by Meta; you can delete it there directly.</p>`,
  );
}
