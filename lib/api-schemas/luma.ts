/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 *
 * Luma webhook receiver. The body is HMAC-verified before contract parsing.
 */

import { initContract } from "@ts-rest/core";
import { z } from "zod";

import { ApiErrorSchema } from "./common";

const c = initContract();
const PassthroughOk = z.object({}).loose();

export const lumaContract = c.router(
  {
    webhook: {
      method: "POST",
      path: "/api/webhooks/luma",
      summary: "Luma webhook receiver (HMAC-signed guest.updated)",
      description:
        "Body is verified via Webhook-Signature before any contract validation.",
      body: PassthroughOk,
      responses: {
        200: PassthroughOk,
        400: ApiErrorSchema,
        401: ApiErrorSchema.openapi({ description: "Invalid signature" }),
        413: ApiErrorSchema.openapi({ description: "Payload too large" }),
        500: ApiErrorSchema,
      },
      metadata: {
        errorCodes: ["UNAUTHORIZED", "VALIDATION_ERROR", "SERVER_ERROR"] as const,
      },
    },
  },
  { pathPrefix: "", strictStatusCodes: true }
);
