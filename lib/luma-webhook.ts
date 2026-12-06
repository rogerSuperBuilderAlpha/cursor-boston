/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Luma signs webhook bodies as hex HMAC-SHA256 of `{timestamp}.{rawBody}`
 * with the whole `whsec_` secret. This is not a Svix signature.
 */

import { createHmac, timingSafeEqual } from "crypto";
import { GROK_BUILD_BOSTON_2027_EMBED_ID } from "@/lib/grok-build-boston-2027";

const MAX_SKEW_SECONDS = 5 * 60;

export function verifyLumaWebhookSignature(
  secret: string | undefined,
  signatureHeader: string | null,
  rawBody: string,
  nowMs: number = Date.now()
): boolean {
  if (!secret || !signatureHeader) return false;
  const parts = new Map<string, string>();
  for (const part of signatureHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    parts.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  const timestamp = parts.get("t");
  const signature = parts.get("v1");
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;
  const skew = Math.abs(nowMs / 1000 - Number(timestamp));
  if (skew > MAX_SKEW_SECONDS) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const expectedBuf = Buffer.from(expected);
  const actualBuf = Buffer.from(signature);
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

const THEME_SKIPPED_STATUSES = new Set(["declined", "invited"]);

/**
 * Themes and the email list follow only approved guests of Grok Build Boston.
 * Other events on the calendar, and waitlist or pending RSVPs, stay off both.
 */
export function lumaGuestWebhookPlan(guest: Record<string, unknown>): {
  eventId: string;
  eventName: string;
  status: string;
  recordThemes: boolean;
  upsertContact: boolean;
} {
  const event =
    guest.event && typeof guest.event === "object"
      ? (guest.event as Record<string, unknown>)
      : {};
  const eventId = typeof event.id === "string" ? event.id : "";
  const eventName = typeof event.name === "string" ? event.name : "";
  const status = typeof guest.approval_status === "string" ? guest.approval_status : "";
  const isGrokBuild = eventId === GROK_BUILD_BOSTON_2027_EMBED_ID;
  return {
    eventId,
    eventName,
    status,
    recordThemes: isGrokBuild && !THEME_SKIPPED_STATUSES.has(status),
    upsertContact: isGrokBuild && status === "approved",
  };
}
