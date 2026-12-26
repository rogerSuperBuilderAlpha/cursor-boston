# ADR-0012: CI and security verification gates

**Status:** Accepted
**Date:** 2026-12-26
**Authors:** @rogerSuperBuilderAlpha

## Context

Most pull requests come from forks and first-time contributors ([ADR-0003](0003-fork-only-workflow.md)). `develop` is the integration branch; `main` is production ([ADR-0006](0006-develop-main-branching.md)). The project cannot rely on a maintainer manually running the test suite for every PR, and it cannot treat a green Vercel preview as a security review.

The failure mode to avoid is a dependency bump or rules edit landing because unit tests passed while `npm audit`, license policy, or Firestore rules were never checked.

## Decision

Make GitHub Actions the merge gate, with security jobs failing closed:

- **`.github/workflows/ci.yml`** on push/PR to `develop` and `main`:
  - Lint, `tsc --noEmit`, SPDX header check, and `docs/API.md` drift check.
  - **`npm audit --audit-level=high`** — high/critical advisories fail the job. Moderate findings are reported and fixed opportunistically; they do not currently block merge.
  - License allowlist (`license-checker`), Gitleaks, CycloneDX SBOM.
  - Jest unit tests with coverage, Firestore/Storage/RTDB emulator rule tests, Playwright e2e.
  - Production build, including env validation and a reproducible-build check. The Build job `needs` lint, test, rules, security, and e2e.
- **DCO** (`dco.yml`): every PR commit must carry `Signed-off-by`.
- **Dependency Review** on lockfile changes.
- **CodeQL** and **OpenSSF Scorecard** as additional supply-chain signals (`docs/SUPPLY_CHAIN.md`).
- **Firestore deploy** (`.github/workflows/firestore-deploy.yml`) runs only on `main` when rules, indexes, or `firebase.json` change. It uses `FIREBASE_SERVICE_ACCOUNT_JSON`. A missing secret fails the job; the workflow does not skip deploy and report success.

`npm audit` is intentionally not pinned to `--force` upgrades. When a transitive advisory has no safe parent bump, the repo uses `package.json` `overrides` to the patched release and refreshes the lockfile.

Fork PRs run CI with a read-only token and no repo secrets. First-time contributors may need a maintainer to approve the workflow run. The Fork PR notice workflow comments guidance without checking out fork code.

## Consequences

- **Slow but explicit merges:** A PR can be logically fine and still blocked by a newly published advisory. That is preferred to shipping a known high CVE.
- **Override maintenance:** Security overrides (`tar`, `parse5`, and earlier pins) must be revisited when upstream parents catch up, or the tree accumulates stale pins.
- **Audit level is a policy choice:** `--audit-level=high` means moderate issues (for example some `glob`/`minimatch` advisories) can remain until a non-breaking fix exists. Raising the gate to moderate would currently force broader Jest/firebase-tools churn.
- **Deploy workflow is not CI:** Rules tests can pass on a PR while production deploy still fails because of IAM, a missing Realtime Database instance, or an unset secret. Those are production operations failures, not unit-test failures.
- **Local verification before `main`:** Maintainers still run `npm run build` and `npm start` before a `develop` → `main` release. CI green is necessary, not a substitute for that check.
