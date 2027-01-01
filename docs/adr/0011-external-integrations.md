# ADR-0011: External integrations stay at the edges

**Status:** Accepted
**Date:** 2026-12-26
**Authors:** @rogerSuperBuilderAlpha

## Context

The community already lives on Discord, GitHub, Luma, and email. Rebuilding chat, source hosting, ticketing, or a mail transfer agent inside this repo would duplicate products members already use. The site still has to connect those systems to Firebase identity and to event/registration state.

Each integration has a different trust model:

- Discord and GitHub OAuth bind an external account to a Firebase user.
- GitHub and Luma send webhooks that must be authenticated without a browser session.
- Mailgun sends transactional mail (notifications, unsubscribe, some event flows).
- Luma is the source of truth for ticketed events; this app mirrors status rather than selling tickets itself.

## Decision

Keep each vendor behind a small `lib/` module and a dedicated App Router callback or webhook. Do not let route handlers call vendor HTTP APIs ad hoc.

| Integration | Code | Trust control |
|-------------|------|----------------|
| Discord OAuth + guild invite | `app/api/discord/*`, `lib/event-signup-discord.ts` | OAuth state + rate-limited callback; optional `DISCORD_WEBHOOK_URL_PR` for maintainer notifications |
| GitHub OAuth + repo webhook | `app/api/github/*` | OAuth for account linking; `GITHUB_WEBHOOK_SECRET` HMAC on `/api/github/webhook` |
| Luma events + webhook | `lib/luma-*.ts`, `app/api/webhooks/luma` | Luma HMAC (`lib/luma-webhook.ts`) over `{timestamp}.{rawBody}`; 5 minute skew window |
| Mailgun | `lib/mailgun.ts`, `lib/mailgun-suppressions.ts` | Server-only `MAILGUN_API_KEY`; unsubscribe links signed with `UNSUBSCRIBE_SECRET` |

Environment variables for these vendors are optional in local development (see `.env.local.example`). Features degrade: Discord connect buttons hide or error closed, mail sends throw if Mailgun is unset, Luma sync scripts no-op or fail loudly depending on the job. Production is expected to set the secrets listed in `docs/SECURITY_OPERATIONS.md`.

Luma remains authoritative for who bought a ticket. Firestore stores the mirrored registration (`source: "luma" | "manual"`) so the rest of the app can query attendance without calling Luma on every page view.

## Consequences

- **Operational coupling:** An outage or API change at Discord, GitHub, Luma, or Mailgun breaks the corresponding feature even when Firebase and Vercel are healthy.
- **Secret sprawl:** Each vendor adds rotatable credentials. Compromise of a webhook secret is enough to forge events unless handlers also check replay windows and idempotency.
- **Mirror lag:** Luma-backed pages can disagree with Luma until the webhook or sync job runs. The UI has to tolerate "registered on Luma, not yet in Firestore".
- **No shared integration bus:** Adding a fifth vendor means another `lib/` module and env vars, not a plugin registry. That is acceptable at the current count and keeps each trust check reviewable.
