# ADR-0009: Next.js App Router with Firebase Auth and Firestore

**Status:** Accepted
**Date:** 2026-12-26
**Authors:** @rogerSuperBuilderAlpha

## Context

Cursor Boston is a community site with public marketing pages, authenticated member surfaces, and a large set of JSON API routes. The frontend and the privileged server code ship as one application. [ADR-0002](0002-firebase-backend.md) chose Firebase as the data plane; this record captures how that backend is wired into the Next.js App Router that actually serves cursorboston.com.

The constraints that shaped the split:

- Contributors need one repo, one `npm run dev`, and no separately deployed API service.
- Browser code must never hold Firebase Admin credentials.
- Authenticated mutations need a server that can verify a Firebase ID token and then write through the Admin SDK.
- Public pages should stay cacheable; member-only pages should not pretend to be static HTML with secrets baked in.

## Decision

Use the **Next.js App Router** (`app/`) as the single deployable, with a hard client/server split around Firebase:

- **Browser:** `lib/firebase.ts` initializes the Firebase Web SDK. `contexts/AuthContext.tsx` owns sign-in state. Client components call Firebase Auth and, for live session timers/queues, Realtime Database under `config/firebase/database.rules.json`.
- **Server / API routes:** `app/api/**/route.ts` handlers verify the caller (`lib/server-auth.ts`) and talk to Firestore, Auth, and RTDB through `lib/firebase-admin.ts`. Admin credentials come from `FIREBASE_SERVICE_ACCOUNT_JSON` or Application Default Credentials, never from `NEXT_PUBLIC_*`.
- **Authorization:** Firestore Security Rules in `config/firebase/firestore.rules` remain the last line of defense for any client SDK access. Admin SDK writes bypass rules, so those routes re-check identity and role in process.
- **Contracts:** New API routes declare a ts-rest/Zod contract under `lib/api-schemas/`. CI runs `npm run check:route-contracts` so a route cannot land without one.

Pages Router was not used: the App Router is what Next.js 16 ships, layouts compose the shared shell (`app/layout.tsx`), and route handlers replace a custom Express server.

## Consequences

- **One deploy unit:** Vercel builds the App Router app from `main`. There is no second backend service to keep in version lockstep.
- **Two Firebase SDKs to keep honest:** A change to a collection often needs a rules edit, an Admin SDK path, and sometimes a client reader. Emulator tests in CI cover the rules; they do not replace reviewing Admin SDK routes.
- **Realtime Database is a second data store:** Live sessions use RTDB for fan-out reads. That instance has to exist in the Firebase project; Firestore-only projects cannot deploy `database` rules.
- **Vendor coupling:** App Router route handlers plus Firebase Admin is portable only at the HTTP boundary. Replacing Firestore would rewrite `lib/` data access, not just the UI.
