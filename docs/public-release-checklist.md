# Public release checklist

The development repository may contain case-study material and history that should not be published as-is.

Before creating the clean public repository:

- [ ] Start from a fresh history (orphan branch or new repository); do not publish development history.
- [ ] Confirm no real Meta business, Page, Instagram, ad account, app, or system-user IDs remain.
- [ ] Confirm no real official snapshots, follower/insight exports, screenshots, emails, or employee names remain.
- [ ] Confirm `.dev.vars`, tokens, App Secret, MCP keys, and Cloudflare credentials are absent from files and history.
- [ ] Replace case-study names with generic examples, or keep them only where intentionally public.
- [ ] Run `npm run check`.
- [ ] Verify the Deploy to Cloudflare button points at the clean public repository.
- [ ] Re-check README, tutorial, and issue/PR templates for private operational details.

## Tooling

1. Put private case names, people and domains in `release/denylist.local.txt`, one per line. This file is gitignored, so the list itself never ships.
2. `npm run release:scan` scans tracked files and fails (non-zero exit) on any of these: Graph-length IDs, Meta tokens, secret assignments with real-looking values, absolute local paths, non-example emails, denylist terms, and forbidden files (`.dev.vars`, `.env`, `.wrangler/`, real official snapshots, SQLite/D1 exports). In the dev repo, the one expected hit is the Deploy button URL; export rewrites it.
3. `npm run release:export -- <new-dir> --repo <owner>/<name>` copies only tracked files, minus the case-study files in `PUBLIC_EXCLUDE` (`release/scan.ts`). It also points the Deploy button at the public repo and scans the result.
4. In `<new-dir>` run `npm ci && npm run check`, then `git init` there to start a fresh history.

## Manual items the script cannot check

- [ ] The new public repo has exactly one root commit made from the export directory (`git log --oneline | wc -l` is 1).
- [ ] GitHub settings: branch protection on `main`, secret scanning and Dependabot alerts on, and issue templates contain no private details.
- [ ] Press the Deploy button from a Cloudflare account that has never seen this project. It should ask only for `MCP_API_KEY` and `META_ACCESS_TOKEN`, create D1 automatically, and `/health` should show `missing` and `next_step`.
- [ ] The README link to `skills/meta-app-setup/SKILL.md` opens on GitHub.
