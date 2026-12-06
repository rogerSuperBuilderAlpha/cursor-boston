/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Luma guest.updated: import Grok Build theme answers and add the guest
 * to the email list. Other event types are acknowledged and ignored.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { upsertLumaGuestContact } from "@/lib/luma-event-contacts";
import { recordThemeLabels, themeLabelsFromGuest } from "@/lib/grok-build-boston-luma-sync";
import { verifyLumaWebhookSignature } from "@/lib/luma-webhook";
import { logger } from "@/lib/logger";

// @contracts: lumaContract.webhook (lib/api-schemas/luma.ts)

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1_000_000;
const SKIPPED_STATUSES = new Set(["declined", "invited"]);

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function checkedInAt(guest: Record<string, unknown>): string | null {
  const tickets = Array.isArray(guest.event_tickets) ? guest.event_tickets : [];
  for (const ticket of tickets) {
    if (!ticket || typeof ticket !== "object") continue;
    const at = (ticket as Record<string, unknown>).checked_in_at;
    if (typeof at === "string" && at) return at;
  }
  return null;
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  }
  const valid = verifyLumaWebhookSignature(
    process.env.LUMA_WEBHOOK_SECRET,
    request.headers.get("webhook-signature"),
    rawBody
  );
  if (!valid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody) as unknown;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  if (record.type !== "guest.updated") {
    return NextResponse.json({ ok: true, ignored: true });
  }
  const guest = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : {};
  const event = guest.event && typeof guest.event === "object" ? (guest.event as Record<string, unknown>) : {};
  const status = stringField(guest.approval_status);

  const db = getAdminDb();
  if (!db) return NextResponse.json({ error: "No DB" }, { status: 500 });

  try {
    const parsed = themeLabelsFromGuest(guest);
    const themes = await recordThemeLabels(db, {
      labels: parsed.labels,
      tooLongTexts: parsed.tooLongTexts,
    });
    let contact: "created" | "updated" | "skipped" = "skipped";
    if (!SKIPPED_STATUSES.has(status)) {
      contact = await upsertLumaGuestContact(db, {
        email: stringField(guest.user_email),
        name: stringField(guest.user_name),
        firstName: stringField(guest.user_first_name),
        lastName: stringField(guest.user_last_name),
        eventName: stringField(event.name),
        registeredAt: stringField(guest.registered_at),
        approvalStatus: status,
        checkedInAt: checkedInAt(guest),
      });
    }
    return NextResponse.json({
      ok: true,
      themesAdded: themes.added.length,
      contact,
    });
  } catch (error) {
    logger.logError(error, { endpoint: "/api/webhooks/luma" });
    return NextResponse.json({ error: "Webhook failed" }, { status: 500 });
  }
}
