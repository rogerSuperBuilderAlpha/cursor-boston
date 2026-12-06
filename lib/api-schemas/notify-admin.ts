/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

/**
 * Notify-admin-area API contracts. Email-relay endpoints used after an
 * authenticated CFP, talk, or event-request write. The caller must send
 * a Firebase ID token, and `userId` must be that user.
 */

import { initContract } from "@ts-rest/core";
import { z } from "zod";

import { ApiErrorSchema, RateLimitedErrorSchema, REQUIRES_AUTH } from "./common";

const c = initContract();

const PassthroughOk = z.object({}).loose();

const CfpBody = z
  .object({
    name: z.string().min(1),
    email: z.string().min(1),
    school: z.string().optional(),
    department: z.string().optional(),
    advisor: z.string().optional(),
    thesisTitle: z.string().min(1),
    abstract: z.string().optional(),
    userId: z.string().min(1),
  })
  .loose()
  .openapi("NotifyAdminCfpBody");

const EventBody = z
  .object({
    name: z.string().min(1),
    email: z.string().min(1),
    organization: z.string().optional(),
    eventType: z.string().optional(),
    title: z.string().min(1),
    description: z.string().optional(),
    proposedDate: z.string().optional(),
    expectedAttendees: z.string().optional(),
    venue: z.string().optional(),
    additionalInfo: z.string().optional(),
    requestId: z.string().optional(),
    userId: z.string().min(1),
  })
  .loose()
  .openapi("NotifyAdminEventBody");

const TalkBody = z
  .object({
    name: z.string().min(1),
    email: z.string().min(1),
    title: z.string().min(1),
    description: z.string().optional(),
    category: z.string().optional(),
    duration: z.string().optional(),
    experience: z.string().optional(),
    bio: z.string().optional(),
    linkedIn: z.string().optional(),
    twitter: z.string().optional(),
    previousTalks: z.string().optional(),
    submissionId: z.string().optional(),
    userId: z.string().min(1),
  })
  .loose()
  .openapi("NotifyAdminTalkBody");

const writeErrors = {
  400: ApiErrorSchema,
  401: ApiErrorSchema,
  403: ApiErrorSchema,
  429: RateLimitedErrorSchema,
  500: ApiErrorSchema,
} as const;

export const notifyAdminContract = c.router(
  {
    cfp: {
      method: "POST",
      path: "/api/notify-admin/cfp",
      summary: "Email admin about a new CFP submission",
      body: CfpBody,
      responses: { 200: PassthroughOk, ...writeErrors },
      metadata: {
        security: REQUIRES_AUTH,
        errorCodes: ["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "RATE_LIMITED", "SERVER_ERROR"] as const,
      },
    },
    event: {
      method: "POST",
      path: "/api/notify-admin/event",
      summary: "Email admin about a new event request",
      body: EventBody,
      responses: { 200: PassthroughOk, ...writeErrors },
      metadata: {
        security: REQUIRES_AUTH,
        errorCodes: ["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "RATE_LIMITED", "SERVER_ERROR"] as const,
      },
    },
    talk: {
      method: "POST",
      path: "/api/notify-admin/talk",
      summary: "Email admin about a new talk submission",
      body: TalkBody,
      responses: { 200: PassthroughOk, ...writeErrors },
      metadata: {
        security: REQUIRES_AUTH,
        errorCodes: ["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "RATE_LIMITED", "SERVER_ERROR"] as const,
      },
    },
  },
  { pathPrefix: "", strictStatusCodes: true }
);
