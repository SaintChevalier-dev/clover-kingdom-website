# Deploy runbook: Member Agentic Calendar + owner-only roadmap overlay (PR #48)

Branch `feat/member-agentic-calendar-2027-01-02`. Written 2027-01-02 by CK Agentic Calendar. **Nothing in this runbook has been run against production.**

## Gates before step 1
- Knight deploy GREEN on the final head (no review is on PR #48 yet).
- Jacob's own go for merge and deploy, in the form his standing rules require.
- PR #48 is a draft: mark it ready for review before merging (`gh pr ready 48`).
- Use the wrangler **OAuth login** on the box, not the `CF_API_TOKEN` env var. Checked 2027-01-02: `CF_API_TOKEN` is valid and can read Workers on account `a5a325116b3e14722d59cd6f24dc5eb8`, but D1 calls with it return "Authentication error" (no D1 permission). The stored OAuth login lists `d1 (write)` and `workers_scripts (write)`. So every command below starts with `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN`, the same as `AIKIN_GATE_GO_LIVE.md`.

## Order matters
Migration 0041 first, then the Worker, then the site. The new Worker reads the 0041 columns; 0041 is additive, so the current live Worker keeps working after 0041 and before the new Worker is deployed.

All commands run from `workers/ckw-auth` unless noted.

## 0. Record the rollback points
```
cd workers/ckw-auth
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deployments list
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 time-travel info ckw-members
git rev-parse origin/main
```
Write down the current Worker version id, the D1 bookmark, and the main SHA.

## 1. Export a D1 backup
```
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 export ckw-members --remote --output /workspace/ckw-members-backup-before-0041-2027-01-02.sql
```
Keep the backup off the public repo (it holds member rows). Check it is non-empty: `ls -l` and `grep -c 'CREATE TABLE' <file>`.

## 2. Check what production has already recorded, then apply 0041
Earlier go-live notes say some live migrations were applied by raw `--file` and may be **unrecorded** in `d1_migrations`. A plain `migrations apply` would then try to re-run them and fail. So list first:
```
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 migrations list ckw-members --remote
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT name FROM pragma_table_info('calendar_posts') WHERE name LIKE 'quest_%'"
```
The second command must return **no rows** (0041 not applied yet). If it returns rows, stop: 0041 is already there.

- If the pending list is **only** `0041_member_agentic_calendar.sql`:
  ```
  env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 migrations apply ckw-members --remote
  ```
- If the pending list shows older migrations that are already live but unrecorded, do **not** apply-all. Apply only the 0041 file, once:
  ```
  env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --file=migrations/0041_member_agentic_calendar.sql
  ```

0041 is **run-once, not idempotent**: a second run fails with `duplicate column name: quest_label` (checked locally). Never run it twice.

## 3. Verify the new tables and columns
```
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT name FROM pragma_table_info('calendar_posts') WHERE name LIKE 'quest_%'"
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('calendar_member_handles','calendar_quest_members','calendar_quest_updates','member_calendar_items','calendar_shares','calendar_member_lapses','calendar_billing_grace','calendar_spend_rows','calendar_roadmap_items') ORDER BY name"
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --command "SELECT count(*) AS missing_refs FROM calendar_posts WHERE quest_public_ref IS NULL"
```
Expect 8 columns (`quest_label`, `quest_public_ref`, `quest_prereqs`, `quest_resources`, `quest_tools`, `quest_public_unlocked`, `quest_unlocked_at`, `quest_unlock_note`), 9 tables, and `missing_refs` = 0.

## 4. Deploy the Worker
```
git checkout feat/member-agentic-calendar-2027-01-02 && git pull --ff-only
cd workers/ckw-auth
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deploy --dry-run --outdir /tmp/ckw-dry
env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler deploy
```
`wrangler.toml` mirrors the live vars (PAID_LOGIN_GATE=on, STRIPE_LIVE_CHARGES=1, AIKIN_GATE=on). Do not change it in this deploy. Secrets stay in Cloudflare.

**Cron trigger ships with the Worker deploy (Knight AMBER fix, 2027-01-02).** `wrangler.toml` now has `[triggers] crons = ["17 9 * * *"]` (09:17 UTC = 3:17 AM CT), and `wrangler deploy` publishes it together with the new `scheduled` handler, which runs the 90-day purge of lapsed Members' personal calendars. No separate trigger step is needed. The live Worker has no cron schedules today (checked read-only 2027-01-02). If the Worker is deployed before 0041 is applied, the cron logs `[calendar][purge] skipped: calendar schema (0041) not applied` and does nothing.

## 5. Merge the PR so the site deploys
The site is **GitHub Pages**, legacy build from branch `main`, path `/`, custom domain cloverkingdom.net (checked with the GitHub Pages API; responses carry `x-github-request-id` and `server: cloudflare`). There is no Pages/Workers deploy workflow for the site; the only workflow, `.github/workflows/intel-feed.yml`, just appends commit messages to the intel feed after a push to main. Merging to main publishes the site, usually within a minute or two.
```
gh pr ready 48
gh pr merge 48 --merge
gh api repos/SaintChevalier-dev/clover-kingdom-website/pages/builds/latest --jq '{status,commit,updated_at}'
```

## 6. Post-deploy checks
```
curl -s -D - -o /tmp/posts.json -H 'Origin: https://cloverkingdom.net' https://auth.cloverkingdom.net/api/calendar/posts
head -c 600 /tmp/posts.json; echo
curl -s -o /dev/null -w '%{http_code}\n' https://auth.cloverkingdom.net/api/calendar/roadmap
curl -s -o /dev/null -w '%{http_code}\n' https://auth.cloverkingdom.net/api/calendar/me
curl -s -o /dev/null -w '%{http_code}\n' https://auth.cloverkingdom.net/api/calendar/spend
curl -s https://cloverkingdom.net/ | grep -o 'sage-calendar-feed\.[a-z]*?v=[^"]*'
```
Expect:
- posts: 200, `"access":"guest"` for a guest, public posts only, no member quest names or ids.
- headers: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Access-Control-Allow-Origin: https://cloverkingdom.net`.
- roadmap, me, spend as a guest: 403 `{"ok":false,"error":"members_only","access":"guest"}`.
- site: `sage-calendar-feed.js?v=20270102a` and `sage-calendar-feed.css?v=20270102a` (GitHub Pages caches up to 600 s).
- Then the owner signs in and checks the roadmap overlay shows only for the owner.
- cron: the daily trigger is attached to `ckw-auth`:
  ```
  curl -s -H "Authorization: Bearer $CF_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/a5a325116b3e14722d59cd6f24dc5eb8/workers/scripts/ckw-auth/schedules"
  ```
  Expect `"schedules"` to contain `"cron": "17 9 * * *"`. (Read-only; this token can read Workers.) After the first 09:17 UTC run, the Worker logs show `[calendar][purge] {"checked":...,"frozen":...,"restored":...,"purged":...,"skipped":...}`.

## 7. Rollback
- **Worker:** `env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler rollback <version-id from step 0>`. The old Worker ignores the 0041 tables and columns. A rollback to the old Worker also removes the new `scheduled` handler; the cron itself is harmless without it.
- **Site:** revert the merge commit on main and push; GitHub Pages rebuilds.
  ```
  git checkout main && git pull --ff-only
  git revert -m 1 <merge-commit-sha>
  git push origin main
  ```
- **D1:** normally leave 0041 in place; it is additive and unused by the old Worker. Only if 0041 itself damaged data, restore to the step 0 bookmark (this loses writes made after it):
  ```
  env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 time-travel restore ckw-members --bookmark <bookmark from step 0>
  ```
  The step 1 export is the offline copy.

## Pre-deploy results (local only, 2027-01-02)
- `migration-local.log`: fresh local D1 = Paragon base `schema.sql` + repo migrations 0006 through 0041, all applied. A second local D1 built to 0040 took 0041 cleanly; 0041 is additive and run-once. The repo has no 0001–0005 (they were never committed; the base schema lives on Paragon).
- `smoke-local.log`: local `wrangler dev --local`, guest checks pass. Note: `wrangler dev` cannot start `index.js` directly on this box because local workerd refuses the entry module's named helper exports (`MEMBER_LABEL` etc.); main fails the same way, and the live Worker runs fine. The smoke ran through a local harness that re-exports only the default handler.
- `site-full-suite-after-cache-bump.log`: 416 / 416. `worker-full-suite-after-cache-bump.log`: 585 / 585.

## Knight AMBER fixes (2027-01-02, after the pre-deploy checks above)
- Daily cron `17 9 * * *` plus a `scheduled` handler that runs `purgeLapsedMemberCalendars` inside `ctx.waitUntil`, logs the result, and never throws.
- Before 0041 is applied, `/api/calendar/me`, `/me/items`, `/roadmap`, `/spend`, shares, and the calendar writes (POST posts, PATCH post, signup, leave, reply) answer 503 `{"ok":false,"error":"calendar_unavailable"}` with the calendar headers instead of a bare 500.
- Sharing responses (`/me` shares_in / shares_out, `/shared/:handle`) carry `m_` handles only; `display_name` is gone.
- Suites after these fixes: worker 592 / 592, site 416 / 416.
