# ADR-0010: API middleware for CSRF and layered rate limiting

**Status:** Accepted
**Date:** 2026-12-26
**Authors:** @rogerSuperBuilderAlpha
**Supersedes:** [ADR-0005](0005-in-memory-rate-limiting.md)

## Context

`app/api/` exposes well over a hundred route handlers. Cookie-authenticated browser calls and cross-origin form posts need CSRF protection. Unauthenticated and authenticated write endpoints need abuse limits. The process model is Vercel serverless: in-memory counters are per-isolate, so they cannot be the only production control.

[ADR-0005](0005-in-memory-rate-limiting.md) recorded an in-memory limiter with a Firestore fallback and explicitly rejected Redis for cost and contributor setup. The code later added Upstash Redis (`lib/upstash-rate-limit.ts`, `@upstash/ratelimit`) as the distributed backend, with the in-memory limiter kept as the degrade path. Firestore transactions remain available in `lib/rate-limit-server.ts` for server-side scopes. This ADR records the middleware shape that routes actually compose today.

## Decision

Put cross-cutting HTTP controls in `lib/middleware.ts` and have mutating routes wrap handlers rather than reimplementing checks:

1. **CSRF (`withCsrfProtection` / `isOriginAllowed`).** Safe methods (`GET`, `HEAD`, `OPTIONS`) skip the check. State-changing requests must present an `Origin` or `Referer` that matches the request origin, `https://cursorboston.com`, `https://www.cursorboston.com`, `NEXT_PUBLIC_APP_URL`, or (development only) localhost. Missing origin headers are allowed only in development. Failures return 403 and a structured warning log.
2. **Rate limiting (`withRateLimitMiddleware`).** Default backend is the in-memory limiter in `lib/rate-limit.ts`. Passing `{ distributed: true }` switches to Upstash when `UPSTASH_REDIS_REST_*` or Vercel `KV_REST_API_*` are set. If Redis is unreachable, `failMode: "degrade"` falls back to memory; `failMode: "closed"` returns 503. Denials emit `X-RateLimit-*` and `Retry-After`.
3. **Composition.** `withMiddleware` applies logging, CSRF, then rate limiting. `withSecurityMiddleware` is CSRF + logging for routes that already enforce a custom limiter (OAuth callbacks, some webhooks).
4. **Per-route configs.** `rateLimitConfigs` names budgets for standard API traffic, OAuth callbacks, webhooks, and hackathon mutations so limits stay consistent.

Webhook endpoints that authenticate with HMAC (GitHub, Luma) still verify signatures in the handler; CSRF origin checks are the wrong control for server-to-server callers, so those routes do not pretend a browser Origin header will be present.

## Consequences

- **Defense in depth, not a single gate:** CSRF stops casual cross-site posts from browsers. It does not replace Firebase Auth, webhook HMAC, or Firestore rules.
- **Upstash is optional at runtime:** Local `npm run dev` works without Redis. Production without Upstash silently loses cross-isolate enforcement unless a route chose fail-closed. That is a real operational footgun; `docs/ARCHITECTURE.md` treats Upstash as the production default for write endpoints.
- **Coverage is incomplete:** Not every write route uses the distributed limiter. Adding a new mutation without `withMiddleware` or `checkUpstashRateLimit` is still possible; review has to catch it.
- **ADR-0005 is historical:** The Firestore-backed limiter still exists, but new distributed limits should go through Upstash, with memory as fallback.
