# Usage insights (Saint Chevalier 2026-12-13 4:52 PM CT)

Goal: layer features on now, then strip back by what people actually use, ask about and want. Counts only; nobody is identified.

- Owner page: /owner/insights/ (unlinked; anyone but the owner sees "Nothing to see here.").
- Page beacon: base/insights.js on the front page, /classic/ and /sage/. Batched (20 s or when the tab hides), no storage, off for Do Not Track / Global Privacy Control.
- Auth Worker (ckw-auth): insights.js, D1 0020 (site_usage_daily, site_wants_daily), POST /api/beacon, GET /api/owner/insights; catalogue calls count find hit/web/none, add, own, XP; searches with no result add their stripped words to site_wants_daily (90 days).
- Sage Worker (ck-sage-live, GCKI repo): insights.js, GET /insights (owner only): question topics, how Sage handled them, offer events. No question text leaves.
- The owner's own visits are never counted. Days run on America/Chicago time.

## Deploys (2026-12-13, Cloudflare API)
| Worker | New version | Rollback |
|---|---|---|
| ckw-auth | eab5407a-e837-446f-a4e6-d171b7b46c83 | 5a2a880d-697f-4cf7-8aca-fbf3e06399a4 |
| ck-sage-live | 3601857c-eecd-43bf-882b-d8587461d9a3 | 7b6c466c-f59d-424a-aa82-eefeb8f46cf4 |

D1 0020 was applied to ckw-members before the ckw-auth deploy (additive, safe to leave in place on rollback).
Rollback = redeploy the previous version's modules (or Workers dashboard > Deployments > the rollback id). The beacon then answers 404 and the page ignores it.
