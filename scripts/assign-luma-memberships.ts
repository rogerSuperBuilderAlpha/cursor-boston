#!/usr/bin/env node
/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Assign Regular, Contributor, or Maintainer on the SpaceXSI Boston calendar.
 * One tier per person: the highest they qualify for. Then approve it.
 *
 *   npx tsx scripts/assign-luma-memberships.ts --dry-run
 *   npx tsx scripts/assign-luma-memberships.ts --write
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { getAdminDb } from "../lib/firebase-admin";
import { attendedEventCount, isRsvpOnlyRegular } from "../lib/luma-event-contacts";
import { lumaRequest } from "../lib/luma-api";

const MAINTAINER_LOGINS = [
  "rogerSuperBuilderAlpha",
  "bradAGI",
  "nebullii",
  "AaronGrace978",
];

type TierName = "Maintainer" | "Contributor" | "Regular";

async function emailsForLogin(login: string): Promise<string[]> {
  const db = getAdminDb();
  if (!db) return [];
  const found = new Set<string>();
  for (const value of [login, login.toLowerCase()]) {
    const snap = await db.collection("users").where("github.login", "==", value).limit(5).get();
    for (const doc of snap.docs) {
      const email = doc.data().email;
      if (typeof email === "string" && email.includes("@")) found.add(email.trim().toLowerCase());
    }
  }
  return [...found];
}

async function badgeEmails(badgeId: string): Promise<Set<string>> {
  const db = getAdminDb();
  const emails = new Set<string>();
  if (!db) return emails;
  const snap = await db.collection("user_badges").where("badgeId", "==", badgeId).get();
  for (const doc of snap.docs) {
    const userId = doc.data().userId;
    if (typeof userId !== "string") continue;
    const user = await db.collection("users").doc(userId).get();
    const email = user.data()?.email;
    if (typeof email === "string" && email.includes("@")) emails.add(email.trim().toLowerCase());
  }
  return emails;
}

async function regularEmails(): Promise<{
  emails: Set<string>;
  fromAttendance: number;
  fromBadgeOnly: number;
  skippedRsvpOnly: number;
}> {
  const db = getAdminDb();
  const emails = new Set<string>();
  let fromAttendance = 0;
  let skippedRsvpOnly = 0;
  if (db) {
    const snap = await db.collection("eventContacts").get();
    for (const doc of snap.docs) {
      const data = doc.data();
      if (data.unsubscribed === true) continue;
      if (isRsvpOnlyRegular(data)) {
        skippedRsvpOnly += 1;
        continue;
      }
      if (attendedEventCount(data) < 3) continue;
      const email = typeof data.email === "string" ? data.email : doc.id;
      if (!email.includes("@")) continue;
      const normalized = email.trim().toLowerCase();
      if (!emails.has(normalized)) fromAttendance += 1;
      emails.add(normalized);
    }
  }
  const beforeBadge = emails.size;
  const fromBadge = await badgeEmails("regular");
  for (const email of fromBadge) emails.add(email);
  return {
    emails,
    fromAttendance,
    fromBadgeOnly: emails.size - beforeBadge,
    skippedRsvpOnly,
  };
}

async function tierIds(): Promise<Map<TierName, string>> {
  const result = await lumaRequest("/v1/memberships/tiers/list", { query: { pagination_limit: "50" } });
  if (result.status !== 200 || !result.body || typeof result.body !== "object") {
    throw new Error(`Could not list membership tiers (${result.status})`);
  }
  const ids = new Map<TierName, string>();
  const entries = (result.body as { entries?: unknown[] }).entries ?? [];
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const tier = entry as { id?: string; name?: string };
    if (tier.name === "Regular" || tier.name === "Contributor" || tier.name === "Maintainer") {
      if (tier.id) ids.set(tier.name, tier.id);
    }
  }
  return ids;
}

async function main() {
  const write = process.argv.includes("--write");
  const ids = await tierIds();
  for (const name of ["Maintainer", "Contributor", "Regular"] as const) {
    if (!ids.has(name)) throw new Error(`Missing Luma tier: ${name}`);
  }

  const assigned = new Map<string, TierName>();
  const missingMaintainers: string[] = [];
  for (const login of MAINTAINER_LOGINS) {
    const emails = await emailsForLogin(login);
    if (emails.length === 0) {
      missingMaintainers.push(login);
      continue;
    }
    for (const email of emails) assigned.set(email, "Maintainer");
  }
  for (const email of await badgeEmails("contributor")) {
    if (!assigned.has(email)) assigned.set(email, "Contributor");
  }
  const regular = await regularEmails();
  for (const email of regular.emails) {
    if (!assigned.has(email)) assigned.set(email, "Regular");
  }

  const counts = { Maintainer: 0, Contributor: 0, Regular: 0 };
  for (const tier of assigned.values()) counts[tier] += 1;
  console.log(
    JSON.stringify({
      counts,
      regular: {
        fromAttendance: regular.fromAttendance,
        fromBadgeOnly: regular.fromBadgeOnly,
        skippedRsvpOnly: regular.skippedRsvpOnly,
      },
      missingMaintainers,
      total: assigned.size,
    })
  )
  if (!write) {
    console.log("Dry run. Re-run with --write to assign and approve.");
    return;
  }

  let added = 0;
  let failed = 0;
  for (const [email, tier] of assigned) {
    let created = await lumaRequest("/v1/memberships/members/add", {
      method: "POST",
      body: { email, membership_tier_id: ids.get(tier) },
    });
    if (created.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      created = await lumaRequest("/v1/memberships/members/add", {
        method: "POST",
        body: { email, membership_tier_id: ids.get(tier) },
      });
    }
    let approved = await lumaRequest("/v1/memberships/members/update-status", {
      method: "POST",
      body: { user_id: email, status: "approved" },
    });
    if (approved.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      approved = await lumaRequest("/v1/memberships/members/update-status", {
        method: "POST",
        body: { user_id: email, status: "approved" },
      });
    }
    const message =
      created.body && typeof created.body === "object" && "message" in created.body
        ? String((created.body as { message?: unknown }).message)
        : "";
    const already =
      created.status === 409 || message.includes("already has an active membership");
    if (already && approved.status < 400) added += 1;
    else if (created.status >= 400 || approved.status >= 400) {
      failed += 1;
      console.log(`failed status add=${created.status} approve=${approved.status} ${message}`);
    }
    else added += 1;
    if ((added + failed) % 25 === 0) {
      console.log(`progress ${added + failed}/${assigned.size} failed ${failed}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  console.log(JSON.stringify({ added, failed }));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
