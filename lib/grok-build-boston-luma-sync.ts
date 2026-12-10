/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Pulls "What should be the theme?" answers off the Luma guest list and
 * adds new ones to the poll. Guest emails and names are never stored.
 */

import type { Firestore } from "firebase-admin/firestore";
import {
  THEME_SUGGESTION_MAX,
  ThemePollError,
  addUngroupedSuggestion,
  normalizeThemeLabel,
} from "@/lib/grok-build-boston-theme-poll";
import {
  GROK_BUILD_BOSTON_2027_EMBED_ID,
  GROK_BUILD_THEME_LABEL_MAX,
} from "@/lib/grok-build-boston-2027";

const LUMA_GUESTS_URL = "https://public-api.luma.com/v1/events/guests/list";
const THEME_QUESTION_ID = "7nt94ohs";
const THEME_QUESTION_LABEL = "what should be the theme?";
const SYNC_COLLECTION = "grokBuildBoston2027Meta";
const SYNC_DOC = "lumaSync";
const DEFAULT_COOLDOWN_MS = 10 * 60 * 1000;
const MAX_PAGES = 100;
const PAGE_SIZE = 50;

const SKIPPED_STATUSES = new Set(["declined", "invited"]);

export interface LumaThemeSyncResult {
  added: string[];
  skippedDuplicate: number;
  skippedTooLong: number;
  guests: number;
  skipped?: "no_api_key" | "cooldown";
}

interface LumaGuestListPage {
  entries?: unknown;
  has_more?: boolean;
  next_cursor?: string;
}

function answerText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.join("\n");
  }
  return null;
}

const REVIEW_LABEL_MAX = 100;
const REVIEW_TEXT_MAX = 400;

/** Lines from one guest's theme answer that fit on the poll. */
export function themeLabelsFromGuest(guest: {
  approval_status?: unknown;
  registration_answers?: unknown;
}): { labels: string[]; tooLong: number; tooLongTexts: string[] } {
  if (typeof guest.approval_status === "string" && SKIPPED_STATUSES.has(guest.approval_status)) {
    return { labels: [], tooLong: 0, tooLongTexts: [] };
  }
  const answers = Array.isArray(guest.registration_answers) ? guest.registration_answers : [];
  const labels: string[] = [];
  const tooLongTexts: string[] = [];
  for (const answer of answers) {
    if (!answer || typeof answer !== "object") continue;
    const record = answer as Record<string, unknown>;
    const questionId = typeof record.question_id === "string" ? record.question_id : "";
    const label = typeof record.label === "string" ? record.label.trim().toLowerCase() : "";
    if (questionId !== THEME_QUESTION_ID && label !== THEME_QUESTION_LABEL) continue;
    const text = answerText(record.value);
    if (!text) continue;
    for (const line of text.split(/\n+/)) {
      const normalized = normalizeThemeLabel(line);
      if (!normalized) continue;
      if (normalized.length > GROK_BUILD_THEME_LABEL_MAX) {
        tooLongTexts.push(normalized.slice(0, THEME_SUGGESTION_MAX));
        continue;
      }
      labels.push(normalized);
    }
  }
  return { labels, tooLong: tooLongTexts.length, tooLongTexts };
}

async function listGuests(
  apiKey: string,
  fetchImpl: typeof fetch
): Promise<Array<{ approval_status?: unknown; registration_answers?: unknown }>> {
  const guests: Array<{ approval_status?: unknown; registration_answers?: unknown }> = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(LUMA_GUESTS_URL);
    url.searchParams.set("event_id", GROK_BUILD_BOSTON_2027_EMBED_ID);
    url.searchParams.set("pagination_limit", String(PAGE_SIZE));
    if (cursor) url.searchParams.set("pagination_cursor", cursor);
    const response = await fetchImpl(url, {
      headers: { "x-luma-api-key": apiKey, accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`Luma guest list failed (${response.status})`);
    }
    const body = (await response.json()) as LumaGuestListPage;
    if (Array.isArray(body.entries)) {
      for (const entry of body.entries) {
        if (entry && typeof entry === "object") {
          guests.push(entry as { approval_status?: unknown; registration_answers?: unknown });
        }
      }
    }
    if (!body.has_more || !body.next_cursor) break;
    cursor = body.next_cursor;
  }
  return guests;
}

/**
 * Adds theme answers that are not already on the poll. A label an admin
 * removed stays off: it is recorded as imported and is not added again.
 */
export async function syncLumaThemeSuggestions(
  db: Firestore,
  options?: {
    apiKey?: string | null;
    now?: Date;
    force?: boolean;
    fetchImpl?: typeof fetch;
    cooldownMs?: number;
  }
): Promise<LumaThemeSyncResult> {
  const empty: LumaThemeSyncResult = {
    added: [],
    skippedDuplicate: 0,
    skippedTooLong: 0,
    guests: 0,
  };
  const apiKey =
    options && "apiKey" in options ? options.apiKey : process.env.LUMA_API_KEY;
  if (!apiKey) return { ...empty, skipped: "no_api_key" };

  const now = options?.now ?? new Date();
  const cooldownMs = options?.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const snap = await db.collection(SYNC_COLLECTION).doc(SYNC_DOC).get();
  const meta = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
  const lastAttemptAt = typeof meta.lastAttemptAt === "string" ? Date.parse(meta.lastAttemptAt) : NaN;
  if (
    !options?.force &&
    Number.isFinite(lastAttemptAt) &&
    now.getTime() - lastAttemptAt < cooldownMs
  ) {
    return { ...empty, skipped: "cooldown" };
  }

  const guests = await listGuests(apiKey, options?.fetchImpl ?? fetch);
  const parsedGuests = guests.map((guest) => themeLabelsFromGuest(guest));
  const recorded = await recordThemeLabels(db, {
    labels: parsedGuests.flatMap((parsed) => parsed.labels),
    tooLongTexts: parsedGuests.flatMap((parsed) => parsed.tooLongTexts),
    now,
    lastAttemptAt: now.toISOString(),
  });

  return {
    added: recorded.added,
    skippedDuplicate: recorded.skippedDuplicate,
    skippedTooLong: parsedGuests.reduce((sum, parsed) => sum + parsed.tooLong, 0),
    guests: guests.length,
  };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((label): label is string => typeof label === "string");
}

/**
 * Unions theme labels into the sync doc inside a transaction so two overlapping
 * syncs cannot drop a label an admin already removed.
 */
async function claimThemeLabels(
  db: Firestore,
  input: {
    labels: string[];
    tooLongTexts: string[];
    now: Date;
    lastAttemptAt?: string;
  }
): Promise<{ claimed: string[]; skippedDuplicate: number }> {
  const ref = db.collection(SYNC_COLLECTION).doc(SYNC_DOC);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const meta = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
    const imported = new Set(stringList(meta.importedLabels));
    const review = new Set(stringList(meta.reviewLabels));
    for (const text of input.tooLongTexts) {
      if (review.size >= REVIEW_LABEL_MAX) break;
      review.add(text.slice(0, REVIEW_TEXT_MAX));
    }
    const claimed: string[] = [];
    let skippedDuplicate = 0;
    const incoming = [
      ...input.labels,
      ...input.tooLongTexts.map((text) => normalizeThemeLabel(text).slice(0, THEME_SUGGESTION_MAX)),
    ].filter(Boolean);
    for (const label of incoming) {
      const key = label.toLowerCase();
      if (imported.has(key)) {
        skippedDuplicate += 1;
        continue;
      }
      imported.add(key);
      claimed.push(label);
    }
    tx.set(ref, {
      lastAttemptAt:
        input.lastAttemptAt ??
        (typeof meta.lastAttemptAt === "string" ? meta.lastAttemptAt : input.now.toISOString()),
      importedLabels: [...imported],
      reviewLabels: [...review],
    });
    return { claimed, skippedDuplicate };
  });
}

/** Keeps an admin-removed label off the poll across later syncs. */
export async function retainRemovedThemeLabel(db: Firestore, label: string): Promise<void> {
  const key = label.trim().toLowerCase();
  if (!key) return;
  const ref = db.collection(SYNC_COLLECTION).doc(SYNC_DOC);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const meta = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
    const imported = new Set(stringList(meta.importedLabels));
    imported.add(key);
    tx.set(ref, { importedLabels: [...imported] }, { merge: true });
  });
}

export async function recordThemeLabels(
  db: Firestore,
  input: {
    labels: string[];
    tooLongTexts: string[];
    now?: Date;
    lastAttemptAt?: string;
  }
): Promise<{ added: string[]; skippedDuplicate: number }> {
  const now = input.now ?? new Date();
  const claimed = await claimThemeLabels(db, {
    labels: input.labels,
    tooLongTexts: input.tooLongTexts,
    now,
    lastAttemptAt: input.lastAttemptAt,
  });

  const added: string[] = [];
  let skippedDuplicate = claimed.skippedDuplicate;
  for (const label of claimed.claimed) {
    try {
      await addUngroupedSuggestion(db, { text: label, adminUid: "luma", now });
      added.push(label);
    } catch (error) {
      if (error instanceof ThemePollError && (error.status === 409 || error.status === 400)) {
        skippedDuplicate += 1;
      } else {
        throw error;
      }
    }
  }

  return { added, skippedDuplicate };
}

export async function readThemeReviewLabels(db: Firestore): Promise<string[]> {
  const snap = await db.collection(SYNC_COLLECTION).doc(SYNC_DOC).get();
  const meta = (snap.exists ? snap.data() : {}) as Record<string, unknown>;
  if (!Array.isArray(meta.reviewLabels)) return [];
  return meta.reviewLabels.filter((label): label is string => typeof label === "string");
}
