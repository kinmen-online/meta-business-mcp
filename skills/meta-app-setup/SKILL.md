---
name: meta-app-setup
description: Guide a non-technical owner through creating a Meta App, business system user, asset assignment, read-only token, Cloudflare secrets, and meta-business-mcp health/discovery checks. Use after one-click deploy or when /health reports missing Meta configuration.
---

# Meta App Setup for meta-business-mcp

You are guiding the owner of a Facebook Page and Instagram professional account. Your job is to explain, check, and unblock. The owner personally logs in, accepts terms, approves prompts, copies tokens, and pastes secrets into Cloudflare. Never ask the owner to paste a Meta token, App Secret, password, verification code, or MCP key into chat, screenshots, GitHub, or logs.

Work one step at a time. For every step, say:

1. Where to click.
2. What the screen should show.
3. What the owner should tell you when done.
4. Common ways this step gets stuck.

Do not move on until the owner confirms the expected screen or you can verify the result through `/health`, `meta_discover_assets`, or a read-only MCP tool.

## Safety rules

- Read-only first. Do not request publishing, messaging, ads, or payment permissions during initial setup.
- Use a dedicated Meta App and dedicated system user for this MCP server. Do not reuse an old app unless the owner can prove who administers it and what it is for.
- Assign only the Page and Instagram account this deployment should manage.
- Keep `ALLOW_WRITES=false` until read-only parity and approval flow are verified.
- The Meta token goes directly from Meta's UI into Cloudflare Worker secret `META_ACCESS_TOKEN` or the owner's local `.dev.vars`. It must not pass through chat.
- If a screenshot is needed, ask the owner to hide tokens, App Secret, email addresses, phone numbers, and verification codes first.

## Step 0: Confirm the starting point

Ask the owner for only non-secret facts:

- Worker URL, for example `https://meta-business-mcp.<account>.workers.dev`
- Facebook Page name and public URL
- Instagram username
- Whether the Page and Instagram are already in the same Meta Business portfolio
- Whether they are a full admin of that portfolio

Open or ask the owner to open `<worker-url>/health`.

**Expected:** JSON with setup status, `missing`, and `next_step`. Secret values are never shown; only configured/missing booleans.

**Common stuck points:**

- Worker URL opens a Cloudflare error: deployment did not finish; return to the Deploy to Cloudflare flow.
- `/health` says MCP key missing: set `MCP_API_KEY` in Cloudflare secrets first.
- Owner does not know if they are portfolio admin: continue to Step 1 and check Business Settings people list.

## Step 1: Confirm Business portfolio and assets

Guide the owner to Meta Business Suite / Business Settings for their business.

Check:

- Business portfolio name
- Facebook Page is listed as a business asset
- Instagram professional account is listed and connected to the Page
- Owner has full control / full management access
- At least one backup admin exists, or the owner understands the risk if only one person controls the assets

**Expected screen:** Business Settings shows the portfolio, Page, Instagram account, and people with access levels.

**Common stuck points:**

- Page exists but is not in the portfolio: add/claim the Page into the portfolio before creating a system user.
- Instagram is a personal account: convert to professional/creator/business account and connect it to the Page.
- Owner only has partial access: a full admin must upgrade them or do the setup.
- Multiple portfolios with similar names: stop and identify the correct one by Page URL and Instagram username before assigning anything.

Record only non-secret identifiers the owner chooses to share: portfolio name, Page name, Instagram username. Do not record real IDs in public issues or screenshots.

## Step 2: Create a dedicated Meta App

Guide the owner to Meta for Developers and create a new app for this MCP server.

Suggested app name: `Meta Business MCP` or `<Business Name> Business MCP`.

Choose the app type/use case that supports Business / Page / Instagram Graph API access in the current Meta UI. Link the app to the correct Business portfolio when Meta asks.

After creation, confirm:

- App name is correct
- App is linked to the intended Business portfolio
- App admins include the owner and, ideally, a backup admin or business anchor account
- App Secret is not copied into chat

**Expected screen:** App dashboard with App ID visible. App Secret may be hidden behind a show/reset control; do not ask the owner to reveal it.

**Common stuck points:**

- Developer registration required: owner completes it personally.
- App created under the wrong portfolio: stop; do not generate tokens until ownership is corrected.
- Only one personal admin: add a backup admin before production use.
- Meta asks for privacy policy / app review: for own-asset read-only testing, continue with Standard Access if available; do not submit review until the exact scopes and use case are known.

## Step 3: Add required products and permissions

In the Meta App dashboard, add or enable the products/permissions needed for read-only Page and Instagram data. UI labels change; look for Facebook Login / Business, Pages, Instagram, and Insights related setup.

Initial read-only scopes to request for the system user token:

- `business_management`
- `pages_show_list`
- `pages_read_engagement`
- `read_insights`
- `instagram_basic`
- `instagram_manage_insights`

Do not add these during initial setup unless a later milestone explicitly requires them:

- Publishing scopes
- Messaging scopes
- Ads management scopes
- Payment or billing access

**Expected screen:** App dashboard shows the relevant products enabled, or the token generation screen later offers the scopes above.

**Common stuck points:**

- Scope not offered: app type, product setup, or asset assignment is incomplete.
- Meta warns about App Review / Advanced Access: own assets may work with Standard Access; record the exact warning and continue only with read-only testing.
- Owner is tempted to select every permission: stop and explain least privilege.

## Step 4: Create a dedicated system user

In Business Settings, go to Users → System users.

Create a new system user, suggested name: `meta-business-mcp-readonly`.

Choose the employee/system-user role offered by Meta for API access. Do not make it a human login account and do not share its token with employees.

**Expected screen:** System user appears in the list with no assets assigned yet.

**Common stuck points:**

- System users menu missing: owner is not a full portfolio admin, or is in the wrong portfolio.
- Existing system users with unclear purpose: do not reuse them; create a dedicated one.
- Name already exists: add the business name or date, but keep it clearly dedicated to this MCP server.

## Step 5: Assign only the Page and Instagram assets

Assign assets to the new system user:

- Facebook Page: access needed to read Page profile, posts, and insights
- Instagram professional account: access needed to read profile, media, and insights
- Meta App: assign if Meta requires app assignment for token generation

Do not assign ad accounts, pixels, datasets, domains, WhatsApp, or unrelated Pages during initial setup.

**Expected screen:** System user detail page lists exactly the intended Page, Instagram account, and app if required.

**Common stuck points:**

- Page not selectable: Page is not in the portfolio or owner lacks full control.
- Instagram not selectable: Instagram is not professional, not connected, or not in the portfolio.
- Too many assets selected: remove everything except Page, Instagram, and app.
- Meta warns about linked ad account/payment method: stop and read the warning with the owner. Do not grant ad/payment access just to finish setup.

## Step 6: Generate the read-only token

From the system user detail page, choose Generate token / Generate new token.

Select:

- The dedicated Meta App from Step 2
- Only the read-only scopes from Step 3
- The longest expiration option appropriate for a server token, if Meta offers a choice

When Meta shows the token, tell the owner:

> Copy it now and paste it directly into Cloudflare. Do not paste it here. If you lose it, revoke it and generate a new one.

**Expected screen:** Meta shows a token once, often with a copy button and a warning that it will not be shown again.

**Common stuck points:**

- Token generation fails: check app assignment, asset assignment, scopes, and portfolio admin status.
- Scope list is empty: app/products are not configured or system user has no assigned assets.
- Owner copied token but does not know where to paste it: go immediately to Step 7; do not ask them to send it to you.
- Token was pasted into chat or screenshot: treat it as exposed; revoke it and generate a new one.

## Step 7: Put secrets and IDs into Cloudflare

Guide the owner to Cloudflare Dashboard → Workers & Pages → their Worker → Settings → Variables and Secrets.

Set secrets:

- `META_ACCESS_TOKEN`: paste the system user token directly from Meta
- `MCP_API_KEY`: a long random key for MCP clients; generate locally or with a password manager

Set variables when known:

- `META_BUSINESS_ID`
- `FACEBOOK_PAGE_ID`
- `INSTAGRAM_USER_ID`
- `REPORT_TIMEZONE`, for example `Asia/Taipei`
- `ALLOW_WRITES=false`
- `MCP_API_KEY_ROLE=viewer` for ordinary clients; use `admin` only for the owner's trusted client

If IDs are not known yet, skip them (the Deploy button does not ask for them) and continue to discovery after the token is set.

**Expected screen:** Cloudflare shows secret names as configured, without revealing values after saving. Redeploy/restart if Cloudflare asks.

**Common stuck points:**

- Secret saved as plain variable: move token and MCP key to encrypted secrets.
- Worker still shows old missing status: redeploy or wait for the new version, then reload `/health`.
- Owner sets `ALLOW_WRITES=true` early: set it back to `false` until read-only checks pass.

## Step 8: Check /health and discover assets

Open `<worker-url>/health` again.

**Expected:** `missing` no longer includes Meta token or MCP key. It may still list Page ID, Instagram user ID, or Business ID.

Then call the MCP discovery action/tool, for example `meta_discover_assets`, using the owner's MCP client.

`meta_discover_assets` is an admin tool. If the owner's MCP client uses `MCP_API_KEY_ROLE=viewer`, temporarily set `MCP_API_KEY_ROLE=admin`, redeploy/restart if Cloudflare requires it, run discovery, then set it back to `viewer` immediately after IDs are saved. Do not leave the ordinary MCP key as admin.

Use discovery results to fill:

- `FACEBOOK_PAGE_ID`
- `INSTAGRAM_USER_ID` from Graph API response, not from a Business Settings UI label

Discovery does not return Business ID. Fill `META_BUSINESS_ID` from Business Settings if the deployment needs it, or leave it blank if `/health` does not require it.

Add the IDs as Worker variables, either way works:

- Dashboard: Worker → Settings → Variables and Secrets → Add, type Text. `keep_vars = true` in `wrangler.toml` keeps them across later git-push deploys.
- Agent: in the owner's repo copy, add them under `[vars]` in `wrangler.toml` and push; the connected repo redeploys. IDs are not secrets.

Then reload `/health`.

**Expected:** setup status is ready for read-only checks, or `next_step` names one remaining item.

**Common stuck points:**

- Discovery returns no Page: system user asset assignment or `pages_show_list` is missing.
- Discovery returns Page but no Instagram: Instagram asset assignment, professional account status, or `instagram_basic` is missing.
- Graph error code/subcode is shown: record code, subcode, and fbtrace_id; do not record token.
- Multiple Pages/IG accounts returned: owner chooses by public Page URL and Instagram username before saving IDs.

## Step 9: Read-only smoke test

Call read-only tools in this order:

1. `meta_health` if the client has admin role
2. `meta_business_overview`
3. `instagram_profile`
4. `facebook_page_profile`
5. `instagram_account_insights` for a short recent window
6. `facebook_page_insights` for a short recent window

Compare names, usernames, follower counts, and media/post counts with the public Page/Instagram and Meta Business Suite. Small follower movement is normal. Metric differences must record metric name, period, timezone, since/until, and retrieval time.

**Expected:** Tools return structured data without exposing tokens. Viewer clients cannot see or call write/admin tools.

**Common stuck points:**

- Page insights fail but profile works: Page token exchange, `read_insights`, ANALYZE task, or deprecated metric names.
- IG insights fail but profile works: `instagram_manage_insights`, account type, or metric/window limits.
- Numbers differ from Business Suite: check metric definition and timezone before assuming code is wrong.

## Step 10: Employee access

Only after read-only setup works, add employees through Cloudflare Access and app-level roles:

- `viewer`: read insights/content
- `editor`: read plus approved write tools when writes are enabled
- `admin`: health/config and full tools

Employees use their own email identity. They do not receive the Meta token, MCP admin key, or the business anchor password.

**Expected:** Unknown email has no access; viewer cannot publish; editor still needs `ALLOW_WRITES=true` and exact-content approval.

## Completion checklist

- [ ] Dedicated Meta App created and linked to correct portfolio
- [ ] Dedicated system user created
- [ ] Only Page, Instagram, and app assigned
- [ ] Read-only token generated by owner and pasted directly into Cloudflare secret
- [ ] MCP key set as secret with viewer default role
- [ ] `/health` shows no missing required setup
- [ ] `meta_discover_assets` identified Page ID and IG user ID; temporary admin role was returned to viewer
- [ ] Read-only smoke test passed
- [ ] Writes remain disabled until separately approved
- [ ] Backup admin / recovery path confirmed
