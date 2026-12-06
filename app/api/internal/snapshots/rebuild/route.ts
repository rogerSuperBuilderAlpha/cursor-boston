/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Rebuilds read-heavy Firestore snapshots (analytics summary, public members directory).
 * Invoke via cron or CLI with CRON_SECRET — never from user browsers.
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAdminDb } from "@/lib/firebase-admin";
import { logger } from "@/lib/logger";
import {
  computeAnalyticsSummary,
  ANALYTICS_SNAPSHOT_CACHE_TTL_MS,
} from "@/lib/analytics-snapshot-compute";
import {
  computePublicMembersSnapshot,
  MEMBERS_SNAPSHOT_CACHE_TTL_MS,
} from "@/lib/members-public-snapshot";
import { rebuildWorldSnapshotServer } from "@/lib/game/world-snapshot";
import { rebuildWorld3DSnapshotServer } from "@/lib/game/world-snapshot-3d";
import { secretsEqual } from "@/lib/secret-compare";

// @contracts: internalContract.snapshotsRebuildGet, internalContract.snapshotsRebuildPost (lib/api-schemas/internal.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const CRON_SECRET = process.env.CRON_SECRET;

function getCronSecret(request: NextRequest): string | null {
  return (
    request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    null
  );
}

async function handleRebuild(request: NextRequest): Promise<NextResponse> {
  const invocationId = crypto.randomUUID();

  if (!CRON_SECRET) {
    logger.error("Snapshots rebuild rejected: CRON_SECRET missing", {
      endpoint: "/api/internal/snapshots/rebuild",
      invocationId,
    });
    return NextResponse.json(
      { error: "Server not configured: CRON_SECRET not set" },
      { status: 500 }
    );
  }

  const secret = getCronSecret(request);
  if (!secret || !secretsEqual(secret, CRON_SECRET)) {
    logger.warn("Snapshots rebuild unauthorized", {
      endpoint: "/api/internal/snapshots/rebuild",
      invocationId,
    });
    return NextResponse.json(
      { error: "Unauthorized: Invalid or missing cron secret" },
      { status: 401 }
    );
  }

  const db = getAdminDb();
  if (!db) {
    logger.error("Snapshots rebuild failed: admin db unavailable", {
      endpoint: "/api/internal/snapshots/rebuild",
      invocationId,
    });
    return NextResponse.json({ error: "Server not configured" }, { status: 500 });
  }

  const only = request.nextUrl.searchParams.get("only");
  let runAnalytics = !only || only === "analytics" || only === "all";
  let runMembers = !only || only === "members" || only === "all";
  // Game world snapshot — opt-in via `only=game-world` (or the umbrella
  // `all`). Kept off the default unscoped run because it has a tighter
  // freshness budget than the other snapshots; its dedicated cron entry
  // in vercel.json fires every 5 minutes vs analytics/members at 6h.
  let runGameWorld = only === "game-world" || only === "all";
  // Public 3D flyover snapshot — opt-in via `only=game-world-3d` (or
  // `all`). Daily-rebuild cadence; the page reads it through an ISR
  // route cached 24h.
  let runGameWorld3D = only === "game-world-3d" || only === "all";

  try {
    const result: {
      analytics?: { ok: boolean; error?: string };
      members?: { ok: boolean; count?: number; error?: string };
      gameWorld?: {
        ok: boolean;
        tileCount?: number;
        ownerCount?: number;
        error?: string;
      };
      gameWorld3D?: {
        ok: boolean;
        tileCount?: number;
        bytes?: number;
        error?: string;
      };
    } = {};

    // Skip rebuild if the existing snapshot is still fresh (avoids redundant
    // full-collection scans when cron fires or endpoint is hit multiple times).
    const FRESHNESS_MS = 5 * 60 * 60 * 1000; // 5 hours (cron runs every 6h)
    const force = request.nextUrl.searchParams.get("force") === "true";

    if (runAnalytics) {
      try {
        if (!force) {
          const existing = await db.collection("analytics_snapshots").doc("latest").get();
          const updatedAt = existing.data()?.updatedAt;
          if (updatedAt && (Date.now() - new Date(updatedAt.toDate?.() ?? updatedAt).getTime()) < FRESHNESS_MS) {
            result.analytics = { ok: true, error: "skipped: snapshot still fresh" };
            runAnalytics = false;
          }
        }
        if (runAnalytics) {
          const summary = await computeAnalyticsSummary(db);
          const expiresAt = new Date(Date.now() + ANALYTICS_SNAPSHOT_CACHE_TTL_MS);
          await db.collection("analytics_snapshots").doc("latest").set({
            summary,
            expiresAt,
            updatedAt: new Date(),
          });
          result.analytics = { ok: true };
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        logger.logError(e, { endpoint: "/api/internal/snapshots/rebuild", phase: "analytics" });
        result.analytics = { ok: false, error: msg };
      }
    }

    if (runMembers) {
      try {
        if (!force) {
          const existing = await db.collection("members_snapshots").doc("latest").get();
          const updatedAt = existing.data()?.updatedAt;
          if (updatedAt && (Date.now() - new Date(updatedAt.toDate?.() ?? updatedAt).getTime()) < FRESHNESS_MS) {
            result.members = { ok: true, error: "skipped: snapshot still fresh" };
            runMembers = false;
          }
        }
        if (runMembers) {
          const members = await computePublicMembersSnapshot(db);
          const expiresAt = new Date(Date.now() + MEMBERS_SNAPSHOT_CACHE_TTL_MS);
          await db.collection("members_snapshots").doc("latest").set({
            members,
            expiresAt,
            updatedAt: new Date(),
          });
          result.members = { ok: true, count: members.length };
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        logger.logError(e, { endpoint: "/api/internal/snapshots/rebuild", phase: "members" });
        result.members = { ok: false, error: msg };
      }
    }

    if (runGameWorld) {
      try {
        // Tighter freshness budget than analytics/members: this powers the
        // live map view, so we want it ≤5 min stale. Skip if the existing
        // snapshot was just rebuilt to deflect rapid cron retries.
        const GAME_WORLD_FRESHNESS_MS = 60 * 1000; // 1 minute
        if (!force) {
          const existing = await db
            .collection("game_world_snapshots")
            .doc("latest")
            .get();
          const updatedAt = existing.data()?.generatedAt;
          if (
            updatedAt &&
            Date.now() -
              new Date(updatedAt.toDate?.() ?? updatedAt).getTime() <
              GAME_WORLD_FRESHNESS_MS
          ) {
            result.gameWorld = { ok: true, error: "skipped: snapshot still fresh" };
            runGameWorld = false;
          }
        }
        if (runGameWorld) {
          const out = await rebuildWorldSnapshotServer();
          result.gameWorld = {
            ok: true,
            tileCount: out.tileCount,
            ownerCount: out.ownerCount,
          };
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        logger.logError(e, {
          endpoint: "/api/internal/snapshots/rebuild",
          phase: "game-world",
        });
        result.gameWorld = { ok: false, error: msg };
      }
    }

    if (runGameWorld3D) {
      try {
        const out = await rebuildWorld3DSnapshotServer();
        // Bust the ISR caches so the next visitor gets the fresh
        // snapshot instead of waiting for revalidate=86400 to expire.
        // Without this, the public route/page keeps serving the stale
        // build-time prerender for up to 24h after each daily write.
        revalidatePath("/api/game/world-3d");
        revalidatePath("/game/world");
        result.gameWorld3D = {
          ok: true,
          tileCount: out.tileCount,
          bytes: out.bytes,
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        logger.logError(e, {
          endpoint: "/api/internal/snapshots/rebuild",
          phase: "game-world-3d",
        });
        result.gameWorld3D = { ok: false, error: msg };
      }
    }

    const ok =
      (!runAnalytics || result.analytics?.ok) &&
      (!runMembers || result.members?.ok) &&
      (!runGameWorld || result.gameWorld?.ok) &&
      (!runGameWorld3D || result.gameWorld3D?.ok);
    return NextResponse.json({ ok, invocationId, ...result }, { status: ok ? 200 : 500 });
  } catch (error) {
    logger.logError(error, { endpoint: "/api/internal/snapshots/rebuild", invocationId });
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : String(error), invocationId },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return handleRebuild(request);
}

/** Vercel Cron and some runners issue GET. */
export async function GET(request: NextRequest) {
  return handleRebuild(request);
}
