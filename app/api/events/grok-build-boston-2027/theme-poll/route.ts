/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { NextRequest, NextResponse } from "next/server";
import { eventsContract } from "@/lib/api-schemas/events";
import { getAdminDb } from "@/lib/firebase-admin";
import { readThemeReviewLabels, syncLumaThemeSuggestions } from "@/lib/grok-build-boston-luma-sync";
import {
  ThemePollError,
  castThemeVote,
  getThemePoll,
} from "@/lib/grok-build-boston-theme-poll";
import { logger } from "@/lib/logger";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { getOptionalVerifiedUser, getVerifiedUser } from "@/lib/server-auth";

// @contracts: eventsContract.grokBuildThemePollGet, eventsContract.grokBuildThemePollVote (lib/api-schemas/events.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RATE_LIMIT = { windowMs: 60 * 1000, maxRequests: 30 };

function rateLimited(request: NextRequest, bucket: string): NextResponse | null {
  const clientId = getClientIdentifier(request as unknown as Request);
  const rateResult = checkRateLimit(`${bucket}:${clientId}`, RATE_LIMIT);
  if (rateResult.success) return null;
  return NextResponse.json(
    { error: "Too many requests", retryAfterSeconds: rateResult.retryAfter },
    {
      status: 429,
      headers: { "Retry-After": String(rateResult.retryAfter || 60) },
    }
  );
}

function pollError(error: unknown, endpoint: string): NextResponse {
  if (error instanceof ThemePollError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  logger.logError(error, { endpoint, area: "events" });
  return NextResponse.json({ error: "Could not update the theme poll" }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    const limited = rateLimited(request, "grok-build-theme-poll-get");
    if (limited) return limited;

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Server not configured" }, { status: 500 });
    }

    const user = await getOptionalVerifiedUser(request);
    try {
      await syncLumaThemeSuggestions(db);
    } catch (error) {
      logger.logError(error, { endpoint: "/api/events/grok-build-boston-2027/theme-poll" });
    }
    const snapshot = await getThemePoll(db, user?.uid ?? null);
    const isAdmin = user?.isAdmin === true;
    return NextResponse.json({
      ...snapshot,
      signedIn: Boolean(user),
      isAdmin,
      reviewLabels: isAdmin ? await readThemeReviewLabels(db) : [],
    });
  } catch (error) {
    return pollError(error, "/api/events/grok-build-boston-2027/theme-poll");
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = rateLimited(request, "grok-build-theme-poll-vote");
    if (limited) return limited;

    const user = await getVerifiedUser(request);
    if (!user) {
      return NextResponse.json({ error: "Sign in to vote" }, { status: 401 });
    }

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Server not configured" }, { status: 500 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Pick a theme" }, { status: 400 });
    }
    const parsed = eventsContract.grokBuildThemePollVote.body.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Pick a theme" }, { status: 400 });
    }

    const snapshot = await castThemeVote(db, {
      uid: user.uid,
      optionId: parsed.data.optionId,
    });
    return NextResponse.json({
      ...snapshot,
      signedIn: true,
      isAdmin: user.isAdmin === true,
    });
  } catch (error) {
    return pollError(error, "/api/events/grok-build-boston-2027/theme-poll");
  }
}
