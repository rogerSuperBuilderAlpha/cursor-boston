/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

const LUMA_API = "https://public-api.luma.com";

export async function lumaRequest(
  path: string,
  init: { method?: "GET" | "POST"; query?: Record<string, string>; body?: unknown; apiKey?: string | null } = {}
): Promise<{ status: number; body: unknown }> {
  const apiKey = init.apiKey === undefined ? process.env.LUMA_API_KEY : init.apiKey;
  if (!apiKey) throw new Error("LUMA_API_KEY is not set");
  const url = new URL(LUMA_API + path);
  if (init.query) {
    for (const [key, value] of Object.entries(init.query)) url.searchParams.set(key, value);
  }
  const response = await fetch(url, {
    method: init.method ?? "GET",
    headers: {
      "x-luma-api-key": apiKey,
      accept: "application/json",
      ...(init.body ? { "content-type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = { message: `Luma returned a non-JSON body (${response.status})` };
    }
  }
  return { status: response.status, body };
}
