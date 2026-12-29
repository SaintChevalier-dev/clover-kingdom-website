# Clover Kingdom Website
Sovereign static site → GitHub Pages → cloverkingdom.net

Invite: https://discord.gg/GKAhpaBdA9

## SI intake and flag list

This is a staged door at `/intake/`. A visitor can write to an SI. The SI asks one or two short follow-up questions from simple rules. A later change can plug a Kingdom SI model into that same hook. This version does not call a paid model.

The Worker stores each note, scores how much to trust the person, and may flag them for the owner. Trust depends on who they are. A stranger from a post and a member who has been around for weeks are different tiers. The owner has not written the final policy yet, so the numbers below are starter weights.

### Trust rules

The Worker picks one tier, in this order:

1. Known circle, if the member id or X handle is listed in the policy file.
2. Member 30 days or more, if they are signed in and the account is at least 30 days old.
3. Member under 30 days, if they are signed in.
4. Referred, if they were not signed in and they said a referral.
5. Returning visitor, if they were not signed in and this browser network or X handle has written in before.
6. Stranger, if none of the above fit.

Then it scores the note with one equation:

`score = tier weight + found-via weight + X handle weight + follow-up weight`

The X handle weight is added only when they left a handle. The follow-up weight is added only when they answered the SI questions.

A person is flagged when their tier is on the always-flag list, or when the score is at least the flag line. With the starter weights, known circle and member 30 days or more are always flagged. A referred visitor can also cross the flag line. A quiet stranger usually stays unflagged.

When someone is flagged, the Worker emails the owner one short note: who they are, how they found the Kingdom, the trust reasons, their message, and a link to `/intake/admin/`. Extra flags inside a short window wait and go out together, and mail is capped per hour so the owner is not spammed.

### How to change the weights

Edit `workers/ckw-auth/intake-trust-policy.json`. The names to change are:

- `tiers.*.weight` for stranger, returning visitor, referred, member under 30 days, member 30 days or more, and known circle
- `found_via_weight` for `x_post`, `site`, `referral`, and `other`
- `x_handle_weight` and `follow_up_weight`
- `flag_at_or_above`
- `always_flag_tiers`
- `known_circle.member_ids` and `known_circle.x_handles`
- `member_days_split`, `email_max_per_hour`, and `email_batch_minutes`

Redeploy the Worker after a weight change. The public page does not show scores or flags.

### Secrets

- `RESEND_API_KEY` is already used by the login Worker for mail. Flag emails use the same key.
- `OWNER_NOTIFY_EMAIL` is the owner inbox for flagged intakes. Set it as a Worker secret. Do not put the address in the repo.
- Optional: `INTAKE_IP_SALT` salts the stored IP hash.

### Migration

Apply `workers/ckw-auth/migrations/0038_si_intake.sql` to the `ckw-members` D1 database. This branch only writes the file. It does not apply the migration. Main already has 0033 through 0037, so this intake table is 0038.

Until that table exists, `/api/intake` answers that intake is unavailable.

### Deploy steps

These wait for the owner's yes. Do not merge, apply the live migration, set secrets, or deploy from this staged branch alone.

1. Review and merge the pull request.
2. Apply migration `0038_si_intake.sql` to `ckw-members`.
3. Set the Worker secret `OWNER_NOTIFY_EMAIL`. Confirm `RESEND_API_KEY` is already present.
4. Deploy the `ckw-auth` Worker.
5. Let the static site publish so `/intake/` and `/intake/admin/` are live.
6. Approve or edit the starter trust weights.

The owner list at `/intake/admin/` opens only for the existing owner session.
