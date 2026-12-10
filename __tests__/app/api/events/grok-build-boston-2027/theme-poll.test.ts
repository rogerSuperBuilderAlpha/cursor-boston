/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * @jest-environment node
 */

import { NextRequest } from "next/server";
import type { Firestore } from "firebase-admin/firestore";
import { DELETE } from "@/app/api/events/grok-build-boston-2027/theme-poll/options/[optionId]/route";
import { POST as addOption } from "@/app/api/events/grok-build-boston-2027/theme-poll/options/route";
import { GET, POST as vote } from "@/app/api/events/grok-build-boston-2027/theme-poll/route";
import { getAdminDb } from "@/lib/firebase-admin";
import { getOptionalVerifiedUser, getVerifiedUser } from "@/lib/server-auth";

jest.mock("@/lib/logger", () => ({
  logger: { logError: jest.fn() },
}));

jest.mock("@/lib/rate-limit", () => ({
  checkRateLimit: () => ({ success: true }),
  getClientIdentifier: () => "test-client",
}));

jest.mock("@/lib/server-auth", () => ({
  getVerifiedUser: jest.fn(),
  getOptionalVerifiedUser: jest.fn(),
}));

jest.mock("@/lib/firebase-admin", () => ({
  getAdminDb: jest.fn(),
}));

const mockGetVerifiedUser = getVerifiedUser as jest.MockedFunction<typeof getVerifiedUser>;
const mockGetOptionalUser = getOptionalVerifiedUser as jest.MockedFunction<
  typeof getOptionalVerifiedUser
>;
const mockGetAdminDb = getAdminDb as jest.MockedFunction<typeof getAdminDb>;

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
  return {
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
              return { exists: store(name).has(id), id, data: () => store(name).get(id) };
            },
            async set(data: Doc) {
              store(name).set(id, data);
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
      set: (ref: { set: (data: Doc) => Promise<void> }, data: Doc) => Promise<void>;
    }) => Promise<unknown>) {
      return fn({
        async get(ref) {
          return ref.get();
        },
        async set(ref, data) {
          await ref.set(data);
        },
      });
    },
  } as unknown as Firestore;
}

function jsonRequest(url: string, method: string, body?: unknown) {
  return new NextRequest(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe("Grok Build Boston theme poll routes", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetAdminDb.mockReturnValue(createFakeDb());
    mockGetOptionalUser.mockResolvedValue(null);
    mockGetVerifiedUser.mockResolvedValue(null);
  });

  it("lets an anonymous visitor read the poll", async () => {
    const res = await GET(jsonRequest("http://localhost/api/events/grok-build-boston-2027/theme-poll", "GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.themes).toEqual([]);
    expect(body.signedIn).toBe(false);
    expect(body.isAdmin).toBe(false);
    expect(body.myVote).toBeNull();
  });

  it("requires a signed-in user to vote", async () => {
    const res = await vote(
      jsonRequest("http://localhost/api/events/grok-build-boston-2027/theme-poll", "POST", {
        optionId: "missing",
      })
    );
    expect(res.status).toBe(401);
  });

  it("refuses a theme add from a non-admin", async () => {
    mockGetVerifiedUser.mockResolvedValue({ uid: "u1", isAdmin: false });
    const res = await addOption(
      jsonRequest("http://localhost/api/events/grok-build-boston-2027/theme-poll/options", "POST", {
        label: "Bridges",
      })
    );
    expect(res.status).toBe(403);
  });

  it("lets an admin add a theme and a member vote for it", async () => {
    mockGetVerifiedUser.mockResolvedValue({ uid: "admin", isAdmin: true });
    const created = await addOption(
      jsonRequest("http://localhost/api/events/grok-build-boston-2027/theme-poll/options", "POST", {
        label: "Bridges",
      })
    );
    expect(created.status).toBe(201);
    const { id } = await created.json();

    mockGetVerifiedUser.mockResolvedValue({ uid: "member", isAdmin: false });
    const voted = await vote(
      jsonRequest("http://localhost/api/events/grok-build-boston-2027/theme-poll", "POST", {
        optionId: id,
      })
    );
    expect(voted.status).toBe(200);
    const body = await voted.json();
    expect(body.myVote).toBe(id);
    expect(body.themes[0].votes).toBe(2);
    expect(body.themes[0].accountVotes).toBe(1);

    mockGetVerifiedUser.mockResolvedValue({ uid: "admin", isAdmin: true });
    const removed = await DELETE(
      jsonRequest(
        `http://localhost/api/events/grok-build-boston-2027/theme-poll/options/${id}`,
        "DELETE"
      ),
      { params: Promise.resolve({ optionId: id }) }
    );
    expect(removed.status).toBe(200);
  });
});
