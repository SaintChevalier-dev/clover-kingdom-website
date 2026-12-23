# HARDEN (Knight's ultimate move): defensive security stack

Written 2026-12-23. Defensive only: no exploits, payloads or attack scripts. Checks prove the secure behavior we must keep; a failed check is the event to upgrade.

## Stack (one tool per lane)
| Lane | Tool | Why |
|---|---|---|
| Tests and access rules | node --test + tools/harden/matrix.mjs | Already here. The matrix maps every HARDEN row to passing tests and fails closed. |
| Secrets | Gitleaks 8.30.1 (MIT) | Single binary, offline, redacts values. Triaged false positives are in .gitleaksignore by fingerprint. |
| Dependencies | OSV-Scanner 2.8.1 (Apache-2.0, Google) | Offline database mode, nothing sent. The site and login worker have zero npm dependencies today. |
| Static analysis | Semgrep CE 1.190.0 (LGPL-2.1) | Works on private repos too; run with metrics off. |
| Action updates | Dependabot (GitHub, free) | Proposed in .github/dependabot.yml; starts only once on main. |
| SBOM / provenance | npm sbom, gh attestation verify | Already installed; nothing new. |

Not chosen, with the reason: Trivy (overlaps Gitleaks and OSV; no containers here; its releases were compromised in 2026, CVE-2026-33634), Syft and Grype (overlap OSV and npm sbom with zero dependencies), CodeQL (its license limits the CLI on private code; GitHub default setup on this Guest-visible repo is a settings change for Saint Chevalier), Renovate (needs an app install; Dependabot covers the lane), TruffleHog (AGPL, overlaps Gitleaks), ZAP (an active or spidering scanner against the live site is out of HARDEN scope; read-only header checks cover the web-header lane), Scorecard (needs a token and repo-settings reads; propose monthly by hand), cosign (no artifact we ship is signed yet).

## Run
- CI: tools/harden/proposed-ci/harden.yml (move to .github/workflows/ by hand) on every push and pull request (weekly deep scan proposed, not enabled).
- Paragon: powershell -File tools\harden\harden.ps1 -Repo <repo path>  (tools on D:\Kingdom\tools\harden only)
- Anywhere with Node: node tools/harden/matrix.mjs .

## Forever rule
Monthly tool review; immediate review on a critical advisory; replace a weaker tool only with recorded proof; keep old results; update the HARDEN skill, GCKI, PCKI, Knight notes and the Valhalla roadmap in the same pass. Every new property, room, archetype, bot, door and integration passes this checklist before traffic.

## Counter ladder (containment and repair, never retaliation)
log -> Guest lock (level 1) -> rate limit -> revoke seat key -> block account -> block property access (level 2) -> preserve evidence -> patch -> retest -> appeal path. Penalties stay the owner's decision.
