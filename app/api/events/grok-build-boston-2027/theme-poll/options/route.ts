/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { NextRequest, NextResponse } from "next/server";
import { eventsContract } from "@/lib/api-schemas/events";
import { getAdminDb } from "@/lib/firebase-admin";
import { ThemePollError, addThemeOption } from "@/lib/grok-build-boston-theme-poll";
import { logger } from "@/lib/logger";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { getVerifiedUser } from "@/lib/server-auth";

// @contracts: eventsContract.grokBuildThemePollAdd (lib/api-schemas/events.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_LIMIT = { windowMs: 60 * 1000, maxRequests: 20 };

export async function POST(request: NextRequest) {
  try {
    const clientId = getClientIdentifier(request as unknown as Request);
    const rateResult = checkRateLimit(`grok-build-theme-poll-add:${clientId}`, RATE_LIMIT);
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
      return NextResponse.json({ error: "Sign in to add a theme" }, { status: 401 });
    }
    if (!user.isAdmin) {
      return NextResponse.json({ error: "Only an admin can add a theme" }, { status: 403 });
    }

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Server not configured" }, { status: 500 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Enter a theme" }, { status: 400 });
    }
    const parsed = eventsContract.grokBuildThemePollAdd.body.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Enter a theme" }, { status: 400 });
    }

    const created = await addThemeOption(db, {
      label: parsed.data.label,
      adminUid: user.uid,
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof ThemePollError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logger.logError(error, {
      endpoint: "/api/events/grok-build-boston-2027/theme-poll/options",
      area: "events",
    });
    return NextResponse.json({ error: "Could not add that theme" }, { status: 500 });
  }
}
