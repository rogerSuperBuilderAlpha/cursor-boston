/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Cron: pull new "What should be the theme?" answers from Luma onto the
 * Grok Build Boston poll. Requires LUMA_API_KEY and CRON_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { syncLumaThemeSuggestions } from "@/lib/grok-build-boston-luma-sync";
import { logger } from "@/lib/logger";
import { secretsEqual } from "@/lib/secret-compare";

// @contracts: internalContract.grokBuildThemeSyncGet, internalContract.grokBuildThemeSyncPost (lib/api-schemas/internal.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CRON_SECRET = process.env.CRON_SECRET;

function getCronSecret(request: NextRequest): string | null {
  return (
    request.headers.get("x-cron-secret") ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    null
  );
}

async function handle(request: NextRequest) {
  if (!CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET missing" }, { status: 500 });
  }
  const provided = getCronSecret(request);
  if (!provided || !secretsEqual(provided, CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: "No DB" }, { status: 500 });

  try {
    const result = await syncLumaThemeSuggestions(db, { force: true });
    return NextResponse.json({
      added: result.added.length,
      skippedDuplicate: result.skippedDuplicate,
      skippedTooLong: result.skippedTooLong,
      guests: result.guests,
      skipped: result.skipped ?? null,
    });
  } catch (error) {
    logger.logError(error, { endpoint: "/api/internal/grok-build/theme-sync" });
    return NextResponse.json({ error: "Luma sync failed" }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
