/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * @jest-environment node
 */

import { createHmac } from "crypto";
import type { Firestore } from "firebase-admin/firestore";
import { upsertLumaGuestContact } from "@/lib/luma-event-contacts";
import { verifyLumaWebhookSignature } from "@/lib/luma-webhook";

function sign(secret: string, body: string, timestamp: number): string {
  const digest = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return `t=${timestamp},v1=${digest}`;
}

describe("Luma webhook signature", () => {
  const secret = "whsec_test";
  const body = '{"type":"guest.updated"}';
  const now = 1_700_000_000_000;

  it("accepts a fresh signature", () => {
    const header = sign(secret, body, Math.floor(now / 1000));
    expect(verifyLumaWebhookSignature(secret, header, body, now)).toBe(true);
  });

  it("rejects a bad signature and a stale timestamp", () => {
    expect(verifyLumaWebhookSignature(secret, "t=1,v1=nope", body, now)).toBe(false);
    const stale = sign(secret, body, Math.floor(now / 1000) - 600);
    expect(verifyLumaWebhookSignature(secret, stale, body, now)).toBe(false);
  });
});

describe("Luma guest contact upsert", () => {
  function fakeDb() {
    const docs = new Map<string, Record<string, unknown>>();
    return {
      collection() {
        return {
          doc(id: string) {
            return {
              async get() {
                const data = docs.get(id);
                return { exists: docs.has(id), data: () => data };
              },
              async set(data: Record<string, unknown>) {
                docs.set(id, { ...(docs.get(id) ?? {}), ...data });
              },
            };
          },
        };
      },
      dump: () => docs,
    };
  }

  const guest = {
    email: "Person@example.com",
    name: "Pat Example",
    firstName: "Pat",
    lastName: "Example",
    eventName: "Grok Build Boston",
    registeredAt: "2026-12-06T00:00:00.000Z",
    approvalStatus: "approved",
    checkedInAt: null,
  };

  it("stores the event and skips someone who unsubscribed", async () => {
    const db = fakeDb();
    expect(await upsertLumaGuestContact(db as unknown as Firestore, guest)).toBe("created");
    db.dump().get("person@example.com")!.unsubscribed = true;
    expect(await upsertLumaGuestContact(db as unknown as Firestore, guest)).toBe("skipped");
    const stored = db.dump().get("person@example.com")!;
    expect(stored.eventNames).toEqual(["Grok Build Boston"]);
    expect(JSON.stringify(stored)).not.toContain("phone");
  });
});
