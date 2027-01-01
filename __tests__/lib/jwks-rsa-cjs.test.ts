/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

/**
 * @jest-environment node
 */
import { spawnSync } from "child_process";

/**
 * Vercel's Node runtime loads CommonJS with require(esm) disabled.
 * firebase-admin 14 pulls in jwks-rsa, which require()s jose. jose 6 is
 * ESM-only, so that load throws ERR_REQUIRE_ESM and signed-in API routes
 * return 500. jwks-rsa must resolve a jose build that CommonJS can require.
 */
describe("jwks-rsa CommonJS load", () => {
  it("loads when require(esm) is disabled", () => {
    const result = spawnSync(
      process.execPath,
      ["--no-experimental-require-module", "-e", "require('jwks-rsa')"],
      { encoding: "utf8" }
    );

    expect(result.stderr).not.toContain("ERR_REQUIRE_ESM");
    expect(result.status).toBe(0);
  });
});
