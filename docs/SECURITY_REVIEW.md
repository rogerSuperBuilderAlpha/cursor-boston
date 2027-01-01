# Security review

This document is the OpenSSF Best Practices Gold attestation for [criterion `security_review`](https://www.bestpractices.dev/en/criteria/2#2.security_review). It records the periodic, codebase-wide security pass performed by the maintainer team, the existing continuous security gates that run on every PR, and the re-review cadence.

The latest review covered **develop tip** at the date below; the next review is scheduled for the following quarterly cycle.

| Field | Value |
| --- | --- |
| **Latest review date** | 2026-12-06 |
| **Reviewer(s)** | Maintainer pass over Firestore, Realtime Database, Storage, and Admin SDK routes |
| **Scope** | Database rules, client writes that those rules must allow, API routes that bypass rules (auth, cron secrets, notify-admin mail), account-deletion registry coverage for the new admin-only collections |
| **Excluded** | Live probing of production; exploit reproduction; dependency CVE sweep (CI already runs `npm audit`, CodeQL, and gitleaks); intentional public reads left unchanged |
| **Result** | **Authorization gaps closed.** Public product data stays public and is listed below. |
| **Next review** | 2027-03-06 (90-day cadence, aligned with `docs/DOCUMENTATION_REVIEW.md`) |

## Continuous security gates

The codebase is also under continuous security review via CI. These run on every PR to `develop` and on every push to `main`:

- **OpenSSF Scorecard** — `.github/workflows/scorecards.yml` — scores the project across pinned-deps, branch-protection, CI-tests, code-review, dangerous-workflow, fuzzing, license, maintained, packaging, SAST, security-policy, signed-releases, token-permissions, vulnerabilities, webhooks.
- **CodeQL static analysis** — `.github/workflows/codeql.yml` — JavaScript/TypeScript and Python.
- **gitleaks** — `.gitleaks.toml` + CI step — secret scanning on every commit.
- **`npm audit`** — fails CI on high-severity vulnerabilities in dependencies.
- **license-checker** — denies GPL/AGPL/SSPL/proprietary licenses in the dep tree (`docs/SUPPLY_CHAIN.md`).
- **dependency-review** — GitHub native dependency-review action on PRs.
- **DCO** — every commit Signed-off-by.
- **SBOM** — CycloneDX SBOM generated on every release, attached as artifact + Sigstore-signed.

## Latest review findings

Closed in this pass:

- `eventRequests` create now requires `userId` to be the signed-in user, and updates cannot reassign it.
- `emailLookup` is Admin SDK only. Login resolution stays on `/api/auth/resolve-email`.
- Clients cannot set `isAdmin` on `users/{uid}`. API admin checks stay on the ID token.
- `pair_sessions` updates are limited to status transitions the session page uses, plus the caller's own notes.
- `hackathonTeams` create is a one-member team with `wins == 0`. Roster, wins, and profile edits stay on the Admin SDK.
- Explicit deny rules cover the Grok Build 2027 poll collections and the summer-cohort application, vote, and intake collections. Account deletion cascades applications (doc id is the uid), votes (`voterUid`), and intake surveys (`uid`). Theme options and the Luma sync cursor are not user data.
- `/api/notify-admin/{cfp,talk,event}` require a Firebase user, require `userId` to be that user, and rate-limit per IP.
- `CRON_SECRET` checks use a shared constant-time compare.
- `game_heroes` and its lore subcollections are Admin SDK only. Hero pages already use `/api/game/heroes`, which hides tile and stamina.
- `pullRequests` reads are limited to the row's `userId`. Client queries already filter that way.
- `hackathonPool` reads are limited to the owner's row, and `hackathonTeams` reads are limited to members. The find-a-team board stays on `/api/hackathons/pool-dashboard`.
- Storage and Realtime Database rules have emulator tests, and `.github/workflows/firestore-deploy.yml` deploys them with the Firestore rules.

Accepted public surfaces:

- Community feed, certificates, cookbook entries, public agent profiles, and profile photos are public product data. Profile-photo writes stay limited to the owner's image under 5 MB.
- The game map (`game_world_snapshots` and the other signed-in world reads) is the shared board.
- Live session timer and queue stay world-readable and server-write-only. Session ids are Firestore auto-ids, and `/live/[sessionId]` is the audience screen for people who are not signed in.

The Firestore deploy workflow needs `FIREBASE_SERVICE_ACCOUNT_JSON`. May 2026 failures were a missing `roles/serviceusage.serviceUsageConsumer` grant. December 2026 failures (#1788, #1801) happened after the secret was present: combined `firebase deploy` included `database`, and the project had no Realtime Database instance. See [CLAUDE.md](../CLAUDE.md).

## Areas reviewed and cleared

- **Authentication & session handling** (`lib/server-auth.ts`, `lib/middleware.ts`, `lib/firebase-admin.ts`): Firebase ID token verification, dual admin-claim paths (explicit claims + legacy email fallback) properly gated, clear separation between claim-based and email-based admin elevation.
- **Firestore security rules** (`config/firebase/firestore.rules`): Ownership checks on user-owned data; server-authoritative fields protected; `emailLookup`, cohort, and Grok Build poll collections restricted to the Admin SDK; `isAdmin` is not client-writable; publicly readable data is explicit. Admin claims are enforced in API handlers, not in rules. The Admin SDK bypasses rules.
- **API route input validation** — sample of 8+ routes spanning agents, game, community, auth, and admin endpoints all use Zod schemas before any business logic; Firestore queries use parameterized `.where()` operators, never string-based construction.
- **Secrets handling**: `.env.local` gitignored; service account loaded via `FIREBASE_SERVICE_ACCOUNT_JSON` env var; admin email lists sourced from environment; no API keys found in source.
- **Cryptographic operations**: Email verification tokens via `crypto.randomBytes(32)` (256 bits) stored as SHA-256 hashes, format-validated before DB query; agent API keys via `crypto.randomBytes(16)` hashed with SHA-256; GitHub webhook signatures verified via HMAC-SHA256 with 1 MB payload cap.
- **Output encoding & XSS**: `dangerouslySetInnerHTML` usage limited to `JSON.stringify` output for JSON-LD structured data; blog post rendering uses safe React element construction with URL protocol whitelist (http/https/mailto/relative); community content sanitized via `sanitizeText()` then React auto-escaped.
- **OAuth flows** (Discord, GitHub, Ludwitt): State parameter validated via cookie/query match; redirect URI fixed (env or request origin, not user-supplied); return-to URL must start with `/` (rejects `//`); tokens extracted from `Authorization` headers only, redacted in logs.
- **File uploads**: No `formidable` / `multer` usage; no direct file-to-disk operations from API routes; uploads are metadata only via Firestore/Admin SDK.
- **Firestore query patterns**: Parameterized operators throughout; user/document IDs validated via `sanitizeDocId()` format checker; list operations capped with `.limit()` and cursor pagination; no dynamic collection names from user input.
- **Email verification flow**: Token format validated before DB query; expiry enforced; email duplication via `emailLookup`; 254-char limit; intentionally simple linear-time regex.
- **Rate limiting**: In-memory (`rate-limit.ts`) + Firestore/Upstash backed; cron endpoints protected via `CRON_SECRET`.
- **Admin authorization**: Summer Cohort admin routes check `isSummerCohortAdminEmail()`; game admin routes check `user.isAdmin` claim; admin-only routes return 403 on auth failure (not 401).
- **Middleware stack**: CSRF origin allowlist with env override; request logging with IP/user-agent; rate limiting composable; no hardcoded request-hang timeouts.
- **Error handling**: Generic client messages; detailed server-side logs; webhook payloads size-capped before parse; broad try-catch with no state leakage.
- **Database initialization**: Firebase Admin SDK module-level singleton; certificate via env; project ID validated.

## Defensive measures inventory

- Zod schema validation on all API inputs (custom error messages for diagnostics, not exploit aid)
- SHA-256 hashing for API keys and sensitive tokens (non-reversible)
- Firestore security rules as defense-in-depth behind API authorization
- Environment-based configuration (secrets not in code)
- Server-side sanitization of user content (control characters stripped, no HTML preserved)
- Rate limiting at both middleware and business-logic layers
- CORS / CSRF origin validation on state-changing operations
- Webhook signature verification (HMAC-SHA256)
- Expiry timestamps on sensitive tokens (email verification, agent claim)
- Cache invalidation pattern for admin data (Firestore + `revalidatePath` / `revalidateTag`)
- Security-event logging (CSRF blocks, auth failures) with request ID tracking
- Secret redaction in error messages (API key patterns, emails, file paths)

## Review cadence

This document is refreshed on the same quarterly cycle as [`docs/DOCUMENTATION_REVIEW.md`](DOCUMENTATION_REVIEW.md) (every 90 days) and additionally whenever:

- A new authentication path is introduced
- A new admin-elevation surface is added
- A security incident is closed (postmortem links here)
- A dependency with known-exploitable CVE is updated

If a high-severity finding is discovered between reviews, it is patched immediately (security PRs get the Project Lead `--admin` bypass per `.github/GOVERNANCE.md` § Code Review → Project Lead bypass) and logged in `docs/SECURITY_OPERATIONS.md`.
