/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * @jest-environment node
 */

import type { Firestore } from "firebase-admin/firestore";
import { getThemePoll } from "@/lib/grok-build-boston-theme-poll";
import {
  syncLumaThemeSuggestions,
  themeLabelsFromGuest,
} from "@/lib/grok-build-boston-luma-sync";

type Doc = Record<string, unknown>;

function createFakeDb() {
  const cols = new Map<string, Map<string, Doc>>();
  function store(name: string) {
    let col = cols.get(name);
    if (!col) {
      col = new Map();
      cols.set(name, col);
    }
    return col;
  }
  const db = {
    collection(name: string) {
      return {
        async get() {
          return {
            docs: [...store(name).entries()].map(([id, data]) => ({
              id,
              data: () => data,
            })),
          };
        },
        doc(id: string) {
          return {
            async get() {
              const data = store(name).get(id);
              return { exists: store(name).has(id), id, data: () => data };
            },
            async set(data: Doc) {
              store(name).set(id, { ...(store(name).get(id) ?? {}), ...data });
            },
            async delete() {
              store(name).delete(id);
            },
          };
        },
      };
    },
    async runTransaction(fn: (tx: {
      get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
      set: (ref: { set: (data: Doc) => Promise<void> }, data: Doc) => void;
    }) => Promise<unknown>) {
      const writes: Array<Promise<void>> = [];
      const result = await fn({
        async get(ref) {
          return ref.get();
        },
        set(ref, data) {
          writes.push(ref.set(data));
        },
      });
      await Promise.all(writes);
      return result;
    },
  };
  return db as unknown as Firestore;
}

function guest(answer: string, status = "approved") {
  return {
    id: "gst-1",
    user_email: "person@example.com",
    approval_status: status,
    registration_answers: [
      {
        question_id: "7nt94ohs",
        label: "What should be the theme?",
        question_type: "text",
        value: answer,
      },
    ],
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("Luma theme suggestion sync", () => {
  const now = new Date("2026-12-06T16:00:00.000Z");

  it("keeps short theme answers and drops essays", () => {
    expect(themeLabelsFromGuest(guest("  School buildings  ")).labels).toEqual([
      "School buildings",
    ]);
    expect(
      themeLabelsFromGuest(guest("x".repeat(81))).tooLong
    ).toBe(1);
    expect(themeLabelsFromGuest(guest("Bridges", "declined")).labels).toEqual([]);
  });

  it("puts a long answer on the poll as its own row", async () => {
    const db = createFakeDb();
    const essay = "x".repeat(120);
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ entries: [guest(essay)], has_more: false })
    );
    const result = await syncLumaThemeSuggestions(db, {
      apiKey: "test-key",
      now,
      force: true,
      fetchImpl,
    });
    expect(result.added).toEqual([essay]);
    const poll = await getThemePoll(db, null);
    expect(poll.themes.map((theme) => theme.label)).toEqual([essay]);
    expect(poll.themes[0]?.grouped).toBe(false);
    expect(poll.themes[0]?.suggestionVotes).toBe(1);
  });

  it("adds a new suggestion and does not add it again", async () => {
    const db = createFakeDb();
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ entries: [guest("School buildings")], has_more: false })
    );
    const first = await syncLumaThemeSuggestions(db, {
      apiKey: "test-key",
      now,
      force: true,
      fetchImpl,
    });
    expect(first.added).toEqual(["School buildings"]);
    expect(first.guests).toBe(1);

    const second = await syncLumaThemeSuggestions(db, {
      apiKey: "test-key",
      now: new Date(now.getTime() + 60_000),
      force: true,
      fetchImpl,
    });
    expect(second.added).toEqual([]);
    expect(second.skippedDuplicate).toBe(1);

    const poll = await getThemePoll(db, null);
    expect(poll.themes.map((theme) => theme.label)).toEqual(["School buildings"]);
    const stored = JSON.stringify(db);
    expect(stored).not.toContain("person@example.com");
  });

  it("does not call Luma without an API key", async () => {
    const fetchImpl = jest.fn();
    const result = await syncLumaThemeSuggestions(createFakeDb(), {
      apiKey: null,
      fetchImpl,
    });
    expect(result.skipped).toBe("no_api_key");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("skips Luma during the cooldown", async () => {
    const db = createFakeDb();
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ entries: [], has_more: false })
    );
    await syncLumaThemeSuggestions(db, { apiKey: "test-key", now, force: true, fetchImpl });
    const again = await syncLumaThemeSuggestions(db, {
      apiKey: "test-key",
      now: new Date(now.getTime() + 60_000),
      fetchImpl,
    });
    expect(again.skipped).toBe("cooldown");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
