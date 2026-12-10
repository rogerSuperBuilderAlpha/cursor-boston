/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * @jest-environment node
 */

import type { Firestore } from "firebase-admin/firestore";
import {
  ThemePollError,
  addThemeOption,
  addUngroupedSuggestion,
  castThemeVote,
  consolidateUngroupedThemes,
  getThemePoll,
  rebuildThemeGroups,
  removeThemeOption,
} from "@/lib/grok-build-boston-theme-poll";
import {
  GROK_BUILD_BOSTON_2027_THEMES_COLLECTION,
  GROK_BUILD_BOSTON_2027_VOTES_COLLECTION,
  GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT_MS,
} from "@/lib/grok-build-boston-2027";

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
              store(name).set(id, data);
            },
            async delete() {
              store(name).delete(id);
            },
          };
        },
      };
    },
  };
  return db as unknown as Firestore;
}

describe("Grok Build Boston theme poll", () => {
  const open = new Date("2026-12-06T15:00:00.000Z");
  const closed = new Date(GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT_MS);

  it("returns an empty public poll", async () => {
    const snapshot = await getThemePoll(createFakeDb(), null);
    expect(snapshot.themes).toEqual([]);
    expect(snapshot.myVote).toBeNull();
    expect(snapshot.closed).toBe(false);
  });

  it("records one vote and lets the voter change it", async () => {
    const db = createFakeDb();
    const schools = await addThemeOption(db, { label: "  School buildings  ", adminUid: "admin" });
    const bridges = await addThemeOption(db, { label: "Bridges", adminUid: "admin" });

    const first = await castThemeVote(db, { uid: "u1", optionId: schools.id, now: open });
    expect(first.myVote).toBe(schools.id);
    expect(first.themes.find((theme) => theme.id === schools.id)?.votes).toBe(2);
    expect(first.themes.find((theme) => theme.id === bridges.id)?.accountVotes).toBe(0);
    expect(first.themes.find((theme) => theme.id === bridges.id)?.votes).toBe(1);

    const second = await castThemeVote(db, { uid: "u1", optionId: bridges.id, now: open });
    expect(second.myVote).toBe(bridges.id);
    expect(second.themes.find((theme) => theme.id === schools.id)?.accountVotes).toBe(0);
    expect(second.themes.find((theme) => theme.id === bridges.id)?.votes).toBe(2);

    const anon = await getThemePoll(db, null);
    expect(anon.myVote).toBeNull();
    expect(anon.themes.find((theme) => theme.id === bridges.id)?.votes).toBe(2);
  });

  it("rejects votes once the event has started", async () => {
    const db = createFakeDb();
    const theme = await addThemeOption(db, { label: "Open source", adminUid: "admin" });
    await expect(
      castThemeVote(db, { uid: "u1", optionId: theme.id, now: closed })
    ).rejects.toMatchObject({ status: 403, message: "Voting is closed" });
    const snapshot = await getThemePoll(db, "u1");
    expect(snapshot.myVote).toBeNull();
    expect(snapshot.themes[0]?.votes).toBe(1);
    expect(snapshot.themes[0]?.suggestionVotes).toBe(1);
    expect(snapshot.themes[0]?.accountVotes).toBe(0);
  });

  it("ranks higher votes first and breaks ties by submission time", async () => {
    const db = createFakeDb();
    const later = await addThemeOption(db, {
      label: "Alpha",
      adminUid: "admin",
      now: new Date("2026-12-02T00:00:00.000Z"),
    });
    const earlier = await addThemeOption(db, {
      label: "Zebra",
      adminUid: "admin",
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    const popular = await addThemeOption(db, {
      label: "Middle",
      adminUid: "admin",
      now: new Date("2026-12-03T00:00:00.000Z"),
    });
    await castThemeVote(db, { uid: "u1", optionId: popular.id, now: open });

    const snapshot = await getThemePoll(db, null);
    expect(snapshot.themes.map((theme) => theme.id)).toEqual([popular.id, earlier.id, later.id]);
    expect(snapshot.themes.map((theme) => theme.label)).toEqual(["Middle", "Zebra", "Alpha"]);
  });

  it("counts each suggestion plus account votes, and keeps a later suggestion ungrouped", async () => {
    const db = createFakeDb();
    const schools = await addThemeOption(db, {
      label: "School buildings",
      adminUid: "luma",
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    const bridges = await addThemeOption(db, {
      label: "Bridges",
      adminUid: "luma",
      now: new Date("2026-12-01T01:00:00.000Z"),
    });
    const fresh = await addUngroupedSuggestion(db, {
      text: "A brand new idea that arrived after grouping",
      adminUid: "luma",
      now: new Date("2026-12-08T00:00:00.000Z"),
    });
    await castThemeVote(db, { uid: "u1", optionId: schools.id, now: open });

    const groupedAt = new Date("2026-12-07T00:00:00.000Z");
    const result = await consolidateUngroupedThemes(
      db,
      [{ label: "Civic Boston", texts: ["School buildings", "Bridges", fresh.label] }],
      groupedAt
    );
    expect(result.created).toBe(1);
    expect(result.absorbed).toBe(2);
    expect(result.votesMoved).toBe(1);

    const snapshot = await getThemePoll(db, "u1");
    const civic = snapshot.themes.find((theme) => theme.label === "Civic Boston");
    expect(civic?.grouped).toBe(true);
    expect(civic?.suggestionVotes).toBe(2);
    expect(civic?.accountVotes).toBe(1);
    expect(civic?.votes).toBe(3);
    expect(civic?.submissions.map((submission) => submission.text)).toEqual([
      "School buildings",
      "Bridges",
    ]);
    expect(snapshot.myVote).toBe(civic?.id);
    expect(snapshot.themes.find((theme) => theme.id === fresh.id)).toBeUndefined();
    expect(snapshot.themes.every((theme) => theme.grouped)).toBe(true);
    expect(snapshot.themes.find((theme) => theme.id === schools.id)).toBeUndefined();
    expect(snapshot.themes.find((theme) => theme.id === bridges.id)).toBeUndefined();
  });

  it("replaces every row with a few ideas and keeps each suggestion as a vote", async () => {
    const db = createFakeDb();
    const schools = await addThemeOption(db, {
      label: "School buildings",
      adminUid: "luma",
      now: new Date("2026-12-01T00:00:00.000Z"),
    });
    await addThemeOption(db, {
      label: "A tutor for students",
      adminUid: "luma",
      now: new Date("2026-12-01T01:00:00.000Z"),
    });
    await addUngroupedSuggestion(db, {
      text: "Ducks",
      adminUid: "luma",
      now: new Date("2026-12-02T00:00:00.000Z"),
    });
    await castThemeVote(db, { uid: "u1", optionId: schools.id, now: open });

    const result = await rebuildThemeGroups(
      db,
      (text) => (text === "Ducks" ? null : "Learning and making"),
      new Date("2026-12-09T00:00:00.000Z")
    );
    expect(result.groups).toBe(1);
    expect(result.submissions).toBe(2);
    expect(result.votesMoved).toBe(1);

    const snapshot = await getThemePoll(db, "u1");
    expect(snapshot.themes).toHaveLength(1);
    const learning = snapshot.themes.find((theme) => theme.label === "Learning and making");
    expect(learning?.suggestionVotes).toBe(2);
    expect(learning?.accountVotes).toBe(1);
    expect(learning?.votes).toBe(3);
    expect(learning?.submissions.map((submission) => submission.text).sort()).toEqual([
      "A tutor for students",
      "School buildings",
    ]);
    expect(snapshot.myVote).toBe(learning?.id);
  });

  it("rejects a duplicate theme and a blank theme", async () => {
    const db = createFakeDb();
    await addThemeOption(db, { label: "Bridges", adminUid: "admin" });
    await expect(
      addThemeOption(db, { label: " bridges ", adminUid: "admin" })
    ).rejects.toBeInstanceOf(ThemePollError);
    await expect(addThemeOption(db, { label: "   ", adminUid: "admin" })).rejects.toMatchObject({
      status: 400,
    });
  });

  it("drops a removed theme out of the tally", async () => {
    const db = createFakeDb();
    const theme = await addThemeOption(db, { label: "Schools", adminUid: "admin" });
    await castThemeVote(db, { uid: "u1", optionId: theme.id, now: open });
    await removeThemeOption(db, theme.id);
    const snapshot = await getThemePoll(db, "u1");
    expect(snapshot.themes).toEqual([]);
    expect(snapshot.myVote).toBeNull();
    expect(db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION)).toBeDefined();
    expect(db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION)).toBeDefined();
  });
});
