/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { randomUUID } from "crypto";
import type { Firestore } from "firebase-admin/firestore";

import {
  GROK_BUILD_BOSTON_2027_THEMES_COLLECTION,
  GROK_BUILD_BOSTON_2027_VOTES_COLLECTION,
  GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT,
  GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT_MS,
  GROK_BUILD_THEME_LABEL_MAX,
} from "./grok-build-boston-2027";

export class ThemePollError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ThemePollError";
    this.status = status;
  }
}

export interface ThemeSubmission {
  text: string;
  submittedAt: string;
}

export interface ThemePollOption {
  id: string;
  label: string;
  votes: number;
  suggestionVotes: number;
  accountVotes: number;
  grouped: boolean;
  submissions: ThemeSubmission[];
}

/** Raw Luma answers can be longer than a type name. */
export const THEME_SUGGESTION_MAX = 2000;

export interface ThemePollSnapshot {
  themes: ThemePollOption[];
  myVote: string | null;
  closed: boolean;
  closesAt: string;
}

interface ThemeDoc {
  label: string;
  createdAt: string;
  createdBy: string;
  grouped: boolean;
  submissions: ThemeSubmission[];
}

interface VoteDoc {
  optionId: string;
  updatedAt: string;
}

export function themePollIsClosed(now: Date = new Date()): boolean {
  return now.getTime() >= GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT_MS;
}

export function normalizeThemeLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function readSubmissions(label: string, createdAt: string, value: unknown): ThemeSubmission[] {
  if (Array.isArray(value)) {
    const parsed: ThemeSubmission[] = [];
    for (const item of value) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      const text = typeof record.text === "string" ? normalizeThemeLabel(record.text) : "";
      if (!text) continue;
      parsed.push({
        text: text.slice(0, THEME_SUGGESTION_MAX),
        submittedAt: typeof record.submittedAt === "string" ? record.submittedAt : createdAt,
      });
    }
    if (parsed.length > 0) return parsed;
  }
  return [{ text: label, submittedAt: createdAt }];
}

function readTheme(id: string, data: Record<string, unknown> | undefined): ThemeDoc | null {
  if (!data || typeof data.label !== "string") return null;
  const label = normalizeThemeLabel(data.label);
  if (!label) return null;
  const createdAt = typeof data.createdAt === "string" ? data.createdAt : "";
  return {
    label,
    createdAt,
    createdBy: typeof data.createdBy === "string" ? data.createdBy : id,
    grouped: data.grouped === true,
    submissions: readSubmissions(label, createdAt, data.submissions),
  };
}

function themeTexts(theme: ThemeDoc): string[] {
  const texts = theme.submissions.map((submission) => submission.text);
  if (!texts.some((text) => text.toLowerCase() === theme.label.toLowerCase())) {
    texts.push(theme.label);
  }
  return texts;
}

function readVote(data: Record<string, unknown> | undefined): string | null {
  if (!data || typeof data.optionId !== "string" || !data.optionId) return null;
  return data.optionId;
}

export async function getThemePoll(
  db: Firestore,
  uid: string | null
): Promise<ThemePollSnapshot> {
  const [themeSnap, voteSnap] = await Promise.all([
    db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).get(),
    db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).get(),
  ]);

  const themes = new Map<string, ThemeDoc>();
  for (const doc of themeSnap.docs) {
    const theme = readTheme(doc.id, doc.data() as Record<string, unknown>);
    if (theme) themes.set(doc.id, theme);
  }

  const groupedExists = [...themes.values()].some((theme) => theme.grouped);
  const counts = new Map<string, number>();
  let myVote: string | null = null;
  for (const doc of voteSnap.docs) {
    const optionId = readVote(doc.data() as Record<string, unknown>);
    if (!optionId || !themes.has(optionId)) continue;
    if (groupedExists && themes.get(optionId)?.grouped !== true) continue;
    counts.set(optionId, (counts.get(optionId) ?? 0) + 1);
    if (uid && doc.id === uid) myVote = optionId;
  }
  const listed: ThemePollOption[] = [...themes.entries()]
    .filter(([, theme]) => !groupedExists || theme.grouped)
    .map(([id, theme]) => {
      const accountVotes = counts.get(id) ?? 0;
      const suggestionVotes = theme.submissions.length;
      return {
        id,
        label: theme.label,
        votes: suggestionVotes + accountVotes,
        suggestionVotes,
        accountVotes,
        grouped: theme.grouped,
        submissions: theme.submissions,
        createdAt: theme.createdAt,
      };
    })
    .sort((a, b) => {
      if (a.votes !== b.votes) return b.votes - a.votes;
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    })
    .map(({ createdAt: _createdAt, ...theme }) => theme);

  return {
    themes: listed,
    myVote,
    closed: themePollIsClosed(),
    closesAt: GROK_BUILD_BOSTON_2027_VOTE_CLOSES_AT,
  };
}

export async function castThemeVote(
  db: Firestore,
  input: { uid: string; optionId: string; now?: Date }
): Promise<ThemePollSnapshot> {
  const now = input.now ?? new Date();
  if (themePollIsClosed(now)) {
    throw new ThemePollError("Voting is closed", 403);
  }
  const optionId = input.optionId.trim();
  if (!optionId) {
    throw new ThemePollError("Pick a theme", 400);
  }

  const themeRef = db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(optionId);
  const themeSnap = await themeRef.get();
  if (!themeSnap.exists) {
    throw new ThemePollError("That theme is not on the poll", 404);
  }

  const vote: VoteDoc = {
    optionId,
    updatedAt: now.toISOString(),
  };
  await db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).doc(input.uid).set(vote);
  return getThemePoll(db, input.uid);
}

export async function addThemeOption(
  db: Firestore,
  input: { label: string; adminUid: string; now?: Date }
): Promise<{ id: string; label: string }> {
  const label = normalizeThemeLabel(input.label);
  if (!label) {
    throw new ThemePollError("Enter a theme", 400);
  }
  if (label.length > GROK_BUILD_THEME_LABEL_MAX) {
    throw new ThemePollError(
      `Keep the theme to ${GROK_BUILD_THEME_LABEL_MAX} characters`,
      400
    );
  }

  const now = input.now ?? new Date();
  return writeUngroupedSuggestion(db, {
    text: label,
    adminUid: input.adminUid,
    now,
    maxLength: GROK_BUILD_THEME_LABEL_MAX,
  });
}

/** A Luma answer that has not been grouped yet. Long answers are allowed. */
export async function addUngroupedSuggestion(
  db: Firestore,
  input: { text: string; adminUid: string; now?: Date }
): Promise<{ id: string; label: string }> {
  const now = input.now ?? new Date();
  return writeUngroupedSuggestion(db, {
    text: input.text,
    adminUid: input.adminUid,
    now,
    maxLength: THEME_SUGGESTION_MAX,
  });
}

async function writeUngroupedSuggestion(
  db: Firestore,
  input: { text: string; adminUid: string; now: Date; maxLength: number }
): Promise<{ id: string; label: string }> {
  const label = normalizeThemeLabel(input.text).slice(0, input.maxLength);
  if (!label) {
    throw new ThemePollError("Enter a theme", 400);
  }
  if (normalizeThemeLabel(input.text).length > input.maxLength) {
    throw new ThemePollError(`Keep the theme to ${input.maxLength} characters`, 400);
  }

  const existing = await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).get();
  const key = label.toLowerCase();
  const duplicate = existing.docs.some((doc) => {
    const theme = readTheme(doc.id, doc.data() as Record<string, unknown>);
    if (!theme) return false;
    return themeTexts(theme).some((text) => text.toLowerCase() === key);
  });
  if (duplicate) {
    throw new ThemePollError("That theme is already on the poll", 409);
  }

  const id = randomUUID();
  const submittedAt = input.now.toISOString();
  const theme: ThemeDoc = {
    label,
    createdAt: submittedAt,
    createdBy: input.adminUid,
    grouped: false,
    submissions: [{ text: label, submittedAt }],
  };
  await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id).set(theme);
  return { id, label };
}

export interface ThemeGroupInput {
  label: string;
  texts: string[];
}

/**
 * Folds ungrouped suggestions into a type. An existing type with the same
 * name gains the new submissions. Suggestions that are not listed, and
 * anything created after `now`, stay on their own.
 */
export async function consolidateUngroupedThemes(
  db: Firestore,
  groups: ThemeGroupInput[],
  now: Date = new Date()
): Promise<{ created: number; absorbed: number; votesMoved: number }> {
  const cutoff = now.toISOString();
  const themeSnap = await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).get();
  const themes = new Map<string, ThemeDoc>();
  for (const doc of themeSnap.docs) {
    const theme = readTheme(doc.id, doc.data() as Record<string, unknown>);
    if (theme) themes.set(doc.id, theme);
  }

  const claimed = new Set<string>();
  let created = 0;
  let absorbed = 0;
  let votesMoved = 0;

  for (const group of groups) {
    const label = normalizeThemeLabel(group.label).slice(0, GROK_BUILD_THEME_LABEL_MAX);
    if (!label) continue;
    const wanted = new Set(
      group.texts.map((text) => normalizeThemeLabel(text).toLowerCase()).filter(Boolean)
    );
    const matches = [...themes.entries()].filter(([id, theme]) => {
      if (theme.grouped || claimed.has(id)) return false;
      if (theme.createdAt && theme.createdAt > cutoff) return false;
      return themeTexts(theme).some((text) => wanted.has(text.toLowerCase()));
    });
    const existing = [...themes.entries()].find(
      ([, theme]) => theme.grouped && theme.label.toLowerCase() === label.toLowerCase()
    );
    if (matches.length === 0) continue;
    if (!existing && matches.length < 2) continue;

    const targetId = existing?.[0] ?? randomUUID();
    const prior = existing?.[1];
    const submissions = [
      ...(prior?.submissions ?? []),
      ...matches.flatMap(([, theme]) => theme.submissions),
    ];
    const seen = new Set<string>();
    const unique = submissions.filter((submission) => {
      const key = submission.text.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const createdAt = [prior?.createdAt, ...matches.map(([, theme]) => theme.createdAt)]
      .filter((value): value is string => Boolean(value))
      .sort()[0] ?? cutoff;
    const doc: ThemeDoc = {
      label,
      createdAt,
      createdBy: prior?.createdBy ?? "consolidation",
      grouped: true,
      submissions: unique,
    };
    await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(targetId).set(doc);
    themes.set(targetId, doc);
    if (!existing) created += 1;

    const absorbedIds = matches.map(([id]) => id);
    for (const id of absorbedIds) {
      claimed.add(id);
      themes.delete(id);
      await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id).delete();
      absorbed += 1;
    }

    const voteSnap = await db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).get();
    for (const voteDoc of voteSnap.docs) {
      const optionId = readVote(voteDoc.data() as Record<string, unknown>);
      if (!optionId || !absorbedIds.includes(optionId)) continue;
      await db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).doc(voteDoc.id).set({
        optionId: targetId,
        updatedAt: cutoff,
      });
      votesMoved += 1;
    }
  }

  return { created, absorbed, votesMoved };
}

/**
 * Puts every current suggestion into the idea `assign` returns, replacing the
 * poll with those ideas. Each suggestion is one vote. Account votes follow
 * the idea that received the most submissions from the row they were on.
 */
export async function rebuildThemeGroups(
  db: Firestore,
  assign: (text: string) => string | null,
  now: Date = new Date()
): Promise<{ groups: number; submissions: number; votesMoved: number }> {
  const cutoff = now.toISOString();
  const themeSnap = await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).get();
  const buckets = new Map<
    string,
    { label: string; submissions: ThemeSubmission[]; createdAt: string }
  >();
  const voteTarget = new Map<string, string>();

  for (const doc of themeSnap.docs) {
    const theme = readTheme(doc.id, doc.data() as Record<string, unknown>);
    if (!theme) continue;
    const counts = new Map<string, number>();
    for (const submission of theme.submissions) {
      const assigned = assign(submission.text);
      const label = assigned
        ? normalizeThemeLabel(assigned).slice(0, GROK_BUILD_THEME_LABEL_MAX)
        : "";
      if (!label) continue;
      const key = label.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
      const bucket = buckets.get(key) ?? {
        label,
        submissions: [],
        createdAt: submission.submittedAt || theme.createdAt || cutoff,
      };
      if (!bucket.submissions.some((item) => item.text.toLowerCase() === submission.text.toLowerCase())) {
        bucket.submissions.push(submission);
      }
      const submittedAt = submission.submittedAt || theme.createdAt;
      if (submittedAt && submittedAt < bucket.createdAt) bucket.createdAt = submittedAt;
      buckets.set(key, bucket);
    }
    let winner = "";
    let winnerCount = -1;
    for (const [key, count] of counts) {
      if (count > winnerCount) {
        winner = key;
        winnerCount = count;
      }
    }
    if (winner) voteTarget.set(doc.id, winner);
  }

  const keyToId = new Map<string, string>();
  let submissions = 0;
  for (const [key, bucket] of buckets) {
    const id = randomUUID();
    keyToId.set(key, id);
    submissions += bucket.submissions.length;
    const doc: ThemeDoc = {
      label: bucket.label,
      createdAt: bucket.createdAt || cutoff,
      createdBy: "consolidation",
      grouped: true,
      submissions: bucket.submissions,
    };
    await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id).set(doc);
  }

  let votesMoved = 0;
  const voteSnap = await db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).get();
  for (const voteDoc of voteSnap.docs) {
    const optionId = readVote(voteDoc.data() as Record<string, unknown>);
    const key = optionId ? voteTarget.get(optionId) : undefined;
    const targetId = key ? keyToId.get(key) : undefined;
    if (!optionId || !targetId || targetId === optionId) continue;
    await db.collection(GROK_BUILD_BOSTON_2027_VOTES_COLLECTION).doc(voteDoc.id).set({
      optionId: targetId,
      updatedAt: cutoff,
    });
    votesMoved += 1;
  }

  const createdIds = new Set(keyToId.values());
  for (const doc of themeSnap.docs) {
    if (createdIds.has(doc.id)) continue;
    await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(doc.id).delete();
  }

  return { groups: buckets.size, submissions, votesMoved };
}

export async function removeThemeOption(db: Firestore, optionId: string): Promise<string[]> {
  const id = optionId.trim();
  if (!id) {
    throw new ThemePollError("Missing theme", 400);
  }
  const ref = db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new ThemePollError("That theme is not on the poll", 404);
  }
  const theme = readTheme(id, snap.data() as Record<string, unknown>);
  await ref.delete();
  return theme ? themeTexts(theme) : [];
}
