# Sage Deterministic Guard

Branch: sage-guard-deterministic

Purpose: Deterministic closer for guest teaching question doors on Spark, SME, and Book.

Seven checks:
1. Three fresh guest sessions on Spark, SME, Book.
2. Ambiguous input returns no card.
3. Raw Stripe link is stripped.
4. Text card is exact when a card is returned.
5. No state leak between guests.
6. No card on empty or non-matching input.
7. Receipt written on pass or fail.

Stage PR only. Deploy only on Saint Chevalier typed yes on the exact PR.

UNKNOWN ends when this branch exists.
