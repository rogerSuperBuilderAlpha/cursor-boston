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
