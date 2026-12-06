/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { timingSafeEqual } from "crypto";

/**
 * Compare two secret strings without leaking the first differing byte.
 * Different lengths do not match. `crypto.timingSafeEqual` throws in that
 * case, so the length check happens first.
 */
export function secretsEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
