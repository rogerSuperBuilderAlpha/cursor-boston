/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Group ungrouped Grok Build theme suggestions into named types.
 * Suggestions that do not match a type stay on their own rows.
 * Run again later to fold in suggestions that arrived after the last run.
 *
 *   npx tsx scripts/consolidate-grok-build-themes.ts
 *   npx tsx scripts/consolidate-grok-build-themes.ts --write
 */

import { readFileSync } from "fs";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { themeTypeFor } from "../lib/grok-build-boston-theme-groups";
import { syncLumaThemeSuggestions } from "../lib/grok-build-boston-luma-sync";
import { rebuildThemeGroups } from "../lib/grok-build-boston-theme-poll";

function loadEnv(name: string): string {
  const prefix = `${name}=`;
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    if (!line.startsWith(prefix)) continue;
    let value = line.slice(prefix.length).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  throw new Error(`Missing ${name}`);
}

async function main() {
  const write = process.argv.includes("--write");
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = loadEnv("FIREBASE_SERVICE_ACCOUNT_JSON");
  process.env.LUMA_API_KEY = loadEnv("LUMA_API_KEY");

  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const app = getApps()[0] ?? initializeApp({ credential: cert(serviceAccount) });
  const db = getFirestore(app);

  const imported = await syncLumaThemeSuggestions(db, { force: true });
  console.log(
    `sync added ${imported?.added.length ?? 0}, long answers seen ${imported?.skippedTooLong ?? 0}`
  );

  const snap = await db.collection("grokBuildBoston2027Themes").get();
  const counts = new Map<string, number>();
  let leftOut = 0;
  snap.forEach((doc) => {
    const data = doc.data();
    const submissions = Array.isArray(data.submissions) ? data.submissions : [];
    const texts =
      submissions.length > 0
        ? submissions
            .map((item: { text?: unknown }) => (typeof item?.text === "string" ? item.text : ""))
            .filter(Boolean)
        : typeof data.label === "string"
          ? [data.label]
          : [];
    for (const text of texts) {
      const type = themeTypeFor(text);
      if (!type) {
        leftOut += 1;
        continue;
      }
      counts.set(type, (counts.get(type) ?? 0) + 1);
    }
  });
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  for (const [label, count] of ranked) console.log(`${count}  ${label}`);
  const kept = ranked.reduce((sum, [, count]) => sum + count, 0);
  console.log(`ideas ${ranked.length}, suggestions ${kept}, left off ${leftOut}`);

  if (!write) {
    console.log("Dry run. Pass --write to save.");
    return;
  }
  const result = await rebuildThemeGroups(db, themeTypeFor, new Date());
  console.log(
    `ideas ${result.groups}, suggestions ${result.submissions}, votes moved ${result.votesMoved}`
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "consolidation failed");
  process.exit(1);
});
