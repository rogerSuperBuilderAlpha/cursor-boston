/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, getClientIdentifier } from "@/lib/rate-limit";
import { getVerifiedUser } from "@/lib/server-auth";

const NOTIFY_RATE_LIMIT = {
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
};

/**
 * Rate-limit, require a Firebase user, and require the body's userId to be
 * that user. Returns a response when the request must stop.
 */
export async function enforceNotifyAdminCaller(
  request: NextRequest,
  bucket: string,
  claimedUserId: string | undefined
): Promise<NextResponse | null> {
  const clientId = getClientIdentifier(request as unknown as Request);
  const rate = checkRateLimit(`notify-admin:${bucket}:${clientId}`, NOTIFY_RATE_LIMIT);
  if (!rate.success) {
    return NextResponse.json(
      { error: "Too many requests", retryAfterSeconds: rate.retryAfter },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfter || 60) },
      }
    );
  }

  const user = await getVerifiedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!claimedUserId || claimedUserId !== user.uid) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}
