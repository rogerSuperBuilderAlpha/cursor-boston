/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { getCurrentVirtualHackathonId, isVirtualHackathonId } from "@/lib/hackathons";
import { hackathonsContract } from "@/lib/api-schemas/hackathons";
import { fetchWithTimeout } from "@/lib/http-fetch";
import { secretsEqual } from "@/lib/secret-compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const CRON_SECRET = process.env.CRON_SECRET;
const GITHUB_FETCH_TIMEOUT_MS = 8_000;

function parseRepoUrl(repoUrl: string): { owner: string; repo: string } | null {
  try {
    const u = new URL(repoUrl);
    if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return null;
    const parts = u.pathname.replace(/^\/+/, "").split("/").filter(Boolean);
    if (parts.length >= 2) return { owner: parts[0], repo: parts[1].replace(/\.git$/, "") };
    return null;
  } catch {
    return null;
  }
}

/**
 * GET /api/hackathons/submissions/check-disqualified?hackathonId=virtual-2025-01
 * Intended for cron or manual run after the 1st of the month.
 * Fetches submissions for the hackathon that have been submitted, checks GitHub for commits after cutoff; marks disqualified if any.
 * 
 * SECURITY: Requires CRON_SECRET to be set and provided via x-cron-secret header or Authorization header.
 */
export async function GET(request: NextRequest) {
  try {
    // Verify cron secret for authentication
    const cronSecret = request.headers.get("x-cron-secret") || 
                       request.headers.get("authorization")?.replace("Bearer ", "");
    
    if (!CRON_SECRET) {
      return NextResponse.json(
        { error: "Server not configured: CRON_SECRET not set" },
        { status: 500 }
      );
    }
    
    if (!cronSecret || !secretsEqual(cronSecret, CRON_SECRET)) {
      return NextResponse.json(
        { error: "Unauthorized: Invalid or missing cron secret" },
        { status: 401 }
      );
    }

    const db = getAdminDb();
    if (!db) {
      return NextResponse.json({ error: "Server not configured" }, { status: 500 });
    }

    const parsedQuery = hackathonsContract.submissionsCheckDisqualified.query.safeParse({
      hackathonId: request.nextUrl.searchParams.get("hackathonId") ?? undefined,
    });
    if (!parsedQuery.success) {
      return NextResponse.json(
        { error: parsedQuery.error.issues[0]?.message ?? "Invalid query" },
        { status: 400 }
      );
    }
    const hackathonId = parsedQuery.data.hackathonId || getCurrentVirtualHackathonId();

    if (!isVirtualHackathonId(hackathonId)) {
      return NextResponse.json(
        { error: "check-disqualified is only for virtual hackathons" },
        { status: 400 }
      );
    }

    const submissionsSnap = await db
      .collection("hackathonSubmissions")
      .where("hackathonId", "==", hackathonId)
      .get();

    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
    };
    if (GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${GITHUB_TOKEN}`;
    }

    const scannedCount = submissionsSnap.docs.length;
    let checkedCount = 0;
    let skippedCount = 0;
    let githubErrorCount = 0;
    let disqualifiedCount = 0;

    for (const docSnap of submissionsSnap.docs) {
      const data = docSnap.data();
      if (data.disqualified || !data.submittedAt || !data.repoUrl || !data.cutoffAt) {
        skippedCount++;
        continue;
      }

      const cutoffAt = data.cutoffAt?.toDate ? data.cutoffAt.toDate() : new Date(data.cutoffAt);
      const since = cutoffAt.toISOString();

      const parsed = parseRepoUrl(data.repoUrl);
      if (!parsed) {
        skippedCount++;
        continue;
      }

      try {
        checkedCount++;
        const commitsRes = await fetchWithTimeout(
          `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits?since=${encodeURIComponent(since)}`,
          { headers },
          GITHUB_FETCH_TIMEOUT_MS
        );

        if (!commitsRes.ok) {
          githubErrorCount++;
          continue;
        }

        const commits = (await commitsRes.json()) as unknown[];
        const hasCommitAfterCutoff = Array.isArray(commits) && commits.length > 0;

        if (hasCommitAfterCutoff) {
          await docSnap.ref.update({
            disqualified: true,
            disqualifiedReason: "Commit after cutoff",
            updatedAt: FieldValue.serverTimestamp(),
          });
          disqualifiedCount++;
        }
      } catch {
        githubErrorCount++;
        // Skip on error (timeout, rate limit, repo gone, etc.)
      }
    }

    return NextResponse.json({
      hackathonId,
      scannedCount,
      checkedCount,
      skippedCount,
      githubErrorCount,
      disqualifiedCount,
      message: `Checked submissions for ${hackathonId}; disqualified ${disqualifiedCount}.`,
    });
  } catch (e) {
    console.error("[hackathons/submissions/check-disqualified]", e);
    return NextResponse.json({ error: "Failed to check disqualifications" }, { status: 500 });
  }
}
