/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Admin door list for Grok Build Boston. Check-in stays in the Luma host app.
 */

import { NextRequest, NextResponse } from "next/server";
import { GROK_BUILD_BOSTON_2027_EMBED_ID } from "@/lib/grok-build-boston-2027";
import { lumaRequest } from "@/lib/luma-api";
import { logger } from "@/lib/logger";
import { getVerifiedUser } from "@/lib/server-auth";

// @contracts: eventsContract.grokBuildDoorList (lib/api-schemas/events.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function checkedInAt(guest: Record<string, unknown>): string | null {
  const tickets = Array.isArray(guest.event_tickets) ? guest.event_tickets : [];
  for (const ticket of tickets) {
    if (!ticket || typeof ticket !== "object") continue;
    const at = (ticket as Record<string, unknown>).checked_in_at;
    if (typeof at === "string" && at) return at;
  }
  return null;
}

export async function GET(request: NextRequest) {
  const user = await getVerifiedUser(request);
  if (!user) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  if (!user.isAdmin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const guests: Array<{
      name: string;
      email: string;
      approvalStatus: string;
      checkedInAt: string | null;
    }> = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const result = await lumaRequest("/v1/events/guests/list", {
        query: {
          event_id: GROK_BUILD_BOSTON_2027_EMBED_ID,
          pagination_limit: "50",
          ...(cursor ? { pagination_cursor: cursor } : {}),
        },
      });
      if (result.status !== 200 || !result.body || typeof result.body !== "object") {
        return NextResponse.json({ error: "Could not load the door list" }, { status: 502 });
      }
      const body = result.body as { entries?: unknown; has_more?: boolean; next_cursor?: string };
      if (Array.isArray(body.entries)) {
        for (const entry of body.entries) {
          if (!entry || typeof entry !== "object") continue;
          const guest = entry as Record<string, unknown>;
          const status = typeof guest.approval_status === "string" ? guest.approval_status : "";
          if (status === "declined" || status === "invited") continue;
          guests.push({
            name: typeof guest.user_name === "string" ? guest.user_name : "",
            email: typeof guest.user_email === "string" ? guest.user_email : "",
            approvalStatus: status,
            checkedInAt: checkedInAt(guest),
          });
        }
      }
      if (!body.has_more || !body.next_cursor) break;
      cursor = body.next_cursor;
    }
    guests.sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ guests });
  } catch (error) {
    logger.logError(error, { endpoint: "/api/events/grok-build-boston-2027/door" });
    return NextResponse.json({ error: "Could not load the door list" }, { status: 500 });
  }
}
