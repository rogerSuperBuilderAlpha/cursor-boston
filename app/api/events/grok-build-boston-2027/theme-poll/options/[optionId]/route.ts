/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { NextRequest, NextResponse } from "next/server";
import { eventsContract } from "@/lib/api-schemas/events";
import { getAdminDb } from "@/lib/firebase-admin";
import { retainRemovedThemeLabel } from "@/lib/grok-build-boston-luma-sync";
import { ThemePollError, removeThemeOption } from "@/lib/grok-build-boston-theme-poll";
import { logger } from "@/lib/logger";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { getVerifiedUser } from "@/lib/server-auth";

// @contracts: eventsContract.grokBuildThemePollRemove (lib/api-schemas/events.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_LIMIT = { windowMs: 60 * 1000, maxRequests: 20 };

interface RouteContext {
  params: Promise<{ optionId: string }>;
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const clientId = getClientIdentifier(request as unknown as Request);
    const rateResult = checkRateLimit(`grok-build-theme-poll-remove:${clientId}`, RATE_LIMIT);
    if (!rateResult.success) {
      return NextResponse.json(
        { error: "Too many requests", retryAfterSeconds: rateResult.retryAfter },
        {
          status: 429,
          headers: { "Retry-After": String(rateResult.retryAfter || 60) },
        }
      );
    }

    const user = await getVerifiedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sign in to remove a theme" }, { status: 401 });
    }
    if (!user.isAdmin) {
      return NextResponse.json({ error: "Only an admin can remove a theme" }, { status: 403 });
    }

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Server not configured" }, { status: 500 });
    }

    const { optionId } = await context.params;
    const parsed = eventsContract.grokBuildThemePollRemove.pathParams.safeParse({ optionId });
    if (!parsed.success) {
      return NextResponse.json({ error: "Missing theme" }, { status: 400 });
    }

    const removedLabels = await removeThemeOption(db, parsed.data.optionId);
    for (const removedLabel of removedLabels) {
      await retainRemovedThemeLabel(db, removedLabel);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ThemePollError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logger.logError(error, {
      endpoint: "/api/events/grok-build-boston-2027/theme-poll/options/[optionId]",
      area: "events",
    });
    return NextResponse.json({ error: "Could not remove that theme" }, { status: 500 });
  }
}
