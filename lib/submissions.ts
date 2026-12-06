/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { auth, db } from "./firebase";

export interface TalkSubmission {
  // Submitter info
  name: string;
  email: string;
  // Talk details
  title: string;
  description: string;
  category: string;
  duration: string; // "5-10 min", "15-20 min", "30+ min"
  experience: string; // "beginner", "intermediate", "advanced"
  // Optional
  bio?: string;
  linkedIn?: string;
  twitter?: string;
  previousTalks?: string;
}

export interface EventRequest {
  // Requester info
  name: string;
  email: string;
  organization?: string;
  // Event details
  eventType: string; // "workshop", "meetup", "hackathon", "university-session"
  title: string;
  description: string;
  proposedDate?: string;
  expectedAttendees: string;
  venue?: string;
  // Additional info
  additionalInfo?: string;
}

async function postNotify(path: string, body: Record<string, unknown>): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = await auth?.currentUser?.getIdToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

/**
 * Submit a talk proposal to Firestore
 * Also creates an email document for Firebase Trigger Email extension
 */
export async function submitTalkProposal(submission: TalkSubmission, userId?: string): Promise<string> {
  if (!db) {
    throw new Error("Firebase is not configured");
  }

  // Store the submission
  const submissionRef = await addDoc(collection(db, "talkSubmissions"), {
    ...submission,
    userId: userId || null,
    status: "pending",
    createdAt: serverTimestamp(),
  });

  try {
    await postNotify("/api/notify-admin/talk", {
      ...submission,
      submissionId: submissionRef.id,
      ...(userId ? { userId } : {}),
    });
  } catch {
    // Ignore; submission is saved
  }

  return submissionRef.id;
}

/**
 * Submit an event request to Firestore
 * Also creates an email document for Firebase Trigger Email extension
 */
export async function submitEventRequest(request: EventRequest, userId?: string): Promise<string> {
  if (!db) {
    throw new Error("Firebase is not configured");
  }

  // Store the request
  const requestRef = await addDoc(collection(db, "eventRequests"), {
    ...request,
    userId: userId || null,
    status: "pending",
    createdAt: serverTimestamp(),
  });

  try {
    await postNotify("/api/notify-admin/event", {
      ...request,
      requestId: requestRef.id,
      ...(userId ? { userId } : {}),
    });
  } catch {
    // Ignore; request is saved
  }

  return requestRef.id;
}
