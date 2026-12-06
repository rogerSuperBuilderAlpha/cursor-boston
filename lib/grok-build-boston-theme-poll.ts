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

export interface ThemePollOption {
  id: string;
  label: string;
  votes: number;
}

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

function readTheme(id: string, data: Record<string, unknown> | undefined): ThemeDoc | null {
  if (!data || typeof data.label !== "string") return null;
  const label = normalizeThemeLabel(data.label);
  if (!label) return null;
  return {
    label,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    createdBy: typeof data.createdBy === "string" ? data.createdBy : id,
  };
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

  const counts = new Map<string, number>();
  let myVote: string | null = null;
  for (const doc of voteSnap.docs) {
    const optionId = readVote(doc.data() as Record<string, unknown>);
    if (!optionId || !themes.has(optionId)) continue;
    counts.set(optionId, (counts.get(optionId) ?? 0) + 1);
    if (uid && doc.id === uid) myVote = optionId;
  }

  const listed: ThemePollOption[] = [...themes.entries()]
    .map(([id, theme]) => ({
      id,
      label: theme.label,
      votes: counts.get(id) ?? 0,
    }))
    .sort((a, b) => {
      if (a.votes !== b.votes) return b.votes - a.votes;
      return a.label.localeCompare(b.label, "en", { sensitivity: "base" });
    });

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

  const existing = await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).get();
  const duplicate = existing.docs.some((doc) => {
    const data = doc.data() as Record<string, unknown>;
    return (
      typeof data.label === "string" &&
      normalizeThemeLabel(data.label).toLowerCase() === label.toLowerCase()
    );
  });
  if (duplicate) {
    throw new ThemePollError("That theme is already on the poll", 409);
  }

  const id = randomUUID();
  const now = input.now ?? new Date();
  const theme: ThemeDoc = {
    label,
    createdAt: now.toISOString(),
    createdBy: input.adminUid,
  };
  await db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id).set(theme);
  return { id, label };
}

export async function removeThemeOption(db: Firestore, optionId: string): Promise<string> {
  const id = optionId.trim();
  if (!id) {
    throw new ThemePollError("Missing theme", 400);
  }
  const ref = db.collection(GROK_BUILD_BOSTON_2027_THEMES_COLLECTION).doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new ThemePollError("That theme is not on the poll", 404);
  }
  await ref.delete();
  const data = snap.data() as Record<string, unknown> | undefined;
  const label = typeof data?.label === "string" ? normalizeThemeLabel(data.label) : "";
  return label;
}
