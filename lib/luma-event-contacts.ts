/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Adds one Luma guest to eventContacts. Unsubscribed people are left as they are.
 * Phone numbers, check-in codes, and wallet addresses are not stored.
 */

import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";

const COLLECTION = "eventContacts";
const WEBHOOK_SOURCE = "luma-webhook";

/**
 * Events that count as attendance. A Luma webhook RSVP counts only after
 * check-in. Older CSV imports count, because that list is people who came.
 * Docs with names and no per-event records keep the name count.
 */
export function attendedEventCount(data: Record<string, unknown>): number {
  const events = Array.isArray(data.events) ? data.events : [];
  if (events.length === 0) {
    const names = Array.isArray(data.eventNames) ? data.eventNames : [];
    return names.filter((name) => typeof name === "string" && name.trim()).length;
  }
  const attended = new Set<string>();
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const record = event as Record<string, unknown>;
    const name = typeof record.eventName === "string" ? record.eventName.trim() : "";
    if (!name) continue;
    const fromWebhook = record.csvFile === WEBHOOK_SOURCE;
    if (record.checkedIn === true || !fromWebhook) attended.add(name);
  }
  return attended.size;
}

/** Three or more names, but fewer than three that count as attendance. */
export function isRsvpOnlyRegular(data: Record<string, unknown>): boolean {
  const names = Array.isArray(data.eventNames) ? data.eventNames : [];
  const named = names.filter((name) => typeof name === "string" && name.trim()).length;
  return named >= 3 && attendedEventCount(data) < 3;
}

export interface LumaGuestContact {
  email: string;
  name: string;
  firstName: string;
  lastName: string;
  eventName: string;
  registeredAt: string;
  approvalStatus: string;
  checkedInAt: string | null;
}

interface StoredEvent {
  eventName: string;
  csvFile: string;
  registeredAt: string;
  approvalStatus: string;
  checkedIn: boolean;
  checkedInAt: string | null;
  ticketType: string | null;
}

export async function upsertLumaGuestContact(
  db: Firestore,
  guest: LumaGuestContact
): Promise<"created" | "updated" | "skipped"> {
  const email = guest.email.trim().toLowerCase();
  if (!email || !email.includes("@") || !guest.eventName.trim()) return "skipped";
  const ref = db.collection(COLLECTION).doc(email);
  const existing = await ref.get();
  const data = (existing.exists ? existing.data() : {}) as Record<string, unknown>;
  if (data.unsubscribed === true) return "skipped";

  const attendance: StoredEvent = {
    eventName: guest.eventName.trim(),
    csvFile: "luma-webhook",
    registeredAt: guest.registeredAt,
    approvalStatus: guest.approvalStatus,
    checkedIn: Boolean(guest.checkedInAt),
    checkedInAt: guest.checkedInAt,
    ticketType: null,
  };
  const existingEvents = Array.isArray(data.events) ? (data.events as StoredEvent[]) : [];
  const events = [...existingEvents];
  const idx = events.findIndex((event) => event.eventName === attendance.eventName);
  if (idx >= 0) {
    if (attendance.checkedIn && !events[idx]?.checkedIn) events[idx] = attendance;
  } else {
    events.push(attendance);
  }
  const eventNames = [...new Set(events.map((event) => event.eventName).filter(Boolean))];
  const dates = events.map((event) => event.registeredAt).filter(Boolean).sort();

  await ref.set(
    {
      email,
      name: guest.name || (typeof data.name === "string" ? data.name : ""),
      firstName: guest.firstName || (typeof data.firstName === "string" ? data.firstName : ""),
      lastName: guest.lastName || (typeof data.lastName === "string" ? data.lastName : ""),
      events,
      eventNames,
      totalEvents: eventNames.length,
      firstSeenAt: dates[0] || (typeof data.firstSeenAt === "string" ? data.firstSeenAt : ""),
      lastSeenAt: dates[dates.length - 1] || (typeof data.lastSeenAt === "string" ? data.lastSeenAt : ""),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  return existing.exists ? "updated" : "created";
}
