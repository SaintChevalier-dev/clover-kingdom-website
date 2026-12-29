# Proposed CI (not active)

These two files belong in .github/workflows/. They are parked here because the box's GitHub login has no "workflow" scope,
so it cannot add or change workflow files. Moving them is a hand step for Saint Chevalier:
- harden.yml -> .github/workflows/harden.yml (runs HARDEN on every push and pull request; the weekly deep scan stays commented out)
- intel-feed.yml -> .github/workflows/intel-feed.yml (same workflow; the only change pins actions/checkout to the v4.3.1 commit SHA)
Until intel-feed.yml is pinned, the HARDEN test "every GitHub workflow pins actions by full commit SHA" fails closed on purpose.
