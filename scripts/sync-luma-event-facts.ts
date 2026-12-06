#!/usr/bin/env node
/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Refresh date, time, place, and cover on events.json from the Luma calendar.
 * Agenda, FAQ, and other written copy are left alone.
 *
 *   npx tsx scripts/sync-luma-event-facts.ts --write
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

import { lumaRequest } from "../lib/luma-api";

interface Venue {
  name?: string;
  address?: string;
  mapUrl?: string;
  coordinates?: { lat: number; lng: number };
}

interface SiteEvent {
  lumaCheckoutEventId?: string;
  date?: string;
  time?: string;
  location?: string;
  image?: string;
  venue?: Venue;
}

function ymd(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function clock(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function addressOf(geo: unknown): { address?: string; city?: string } {
  if (!geo || typeof geo !== "object") return {};
  const record = geo as Record<string, unknown>;
  const address =
    (typeof record.full_address === "string" && record.full_address) ||
    (typeof record.address === "string" && record.address) ||
    undefined;
  const city = typeof record.city === "string" ? record.city : undefined;
  return { address, city };
}

async function main() {
  const write = process.argv.includes("--write");
  const result = await lumaRequest("/v1/calendars/events/list", {
    query: { pagination_limit: "50" },
  });
  if (result.status !== 200 || !result.body || typeof result.body !== "object") {
    throw new Error(`Luma event list failed (${result.status})`);
  }
  const entries = (result.body as { entries?: unknown[] }).entries ?? [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const entry of entries) {
    if (!entry || typeof entry !== "object") continue;
    const event = ((entry as { event?: unknown }).event ?? entry) as Record<string, unknown>;
    const id = typeof event.id === "string" ? event.id : typeof event.api_id === "string" ? event.api_id : "";
    if (id) byId.set(id, event);
  }

  const path = resolve("content/events.json");
  const data = JSON.parse(readFileSync(path, "utf8")) as {
    upcoming: SiteEvent[];
    past: SiteEvent[];
  };
  let changes = 0;
  for (const list of [data.upcoming, data.past]) {
    for (const siteEvent of list) {
      const id = siteEvent.lumaCheckoutEventId;
      if (!id || !byId.has(id)) continue;
      const luma = byId.get(id)!;
      const timeZone = typeof luma.timezone === "string" ? luma.timezone : "America/New_York";
      const start = typeof luma.start_at === "string" ? luma.start_at : "";
      const end = typeof luma.end_at === "string" ? luma.end_at : "";
      if (start) siteEvent.date = ymd(start, timeZone);
      if (start && end) siteEvent.time = `${clock(start, timeZone)} – ${clock(end, timeZone)} ET`;
      const geo = addressOf(luma.geo_address_json);
      if (geo.address) {
        siteEvent.venue = {
          ...(siteEvent.venue ?? {}),
          address: geo.address,
          ...(geo.city ? {} : {}),
        };
        if (geo.city && geo.city !== siteEvent.location && !siteEvent.location?.includes(geo.city)) {
          siteEvent.location = `${geo.city}, MA`;
        }
      }
      const lat = typeof luma.geo_latitude === "number" ? luma.geo_latitude : luma.coordinate && typeof luma.coordinate === "object" ? (luma.coordinate as { latitude?: number }).latitude : undefined;
      const lng = typeof luma.geo_longitude === "number" ? luma.geo_longitude : luma.coordinate && typeof luma.coordinate === "object" ? (luma.coordinate as { longitude?: number }).longitude : undefined;
      if (typeof lat === "number" && typeof lng === "number") {
        siteEvent.venue = {
          ...(siteEvent.venue ?? {}),
          coordinates: { lat, lng },
          mapUrl: `https://maps.google.com/?q=${lat},${lng}`,
        };
      }
      const cover = typeof luma.cover_url === "string" ? luma.cover_url : "";
      if (cover.startsWith("https://images.lumacdn.com/")) siteEvent.image = cover;
      changes += 1;
      console.log("updated", id, siteEvent.date, siteEvent.time);
    }
  }
  console.log(`${changes} event(s) matched`);
  if (write) {
    console.log("Refusing to rewrite content/events.json. Apply the logged date, place, and cover fields in place so the rest of the file stays formatted.");
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
