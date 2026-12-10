/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import {
  GROK_BUILD_BOSTON_2027_EVENT_PATH,
  GROK_BUILD_BOSTON_2027_LUMA_URL,
  GROK_BUILD_THEME_LABEL_MAX,
} from "@/lib/grok-build-boston-2027";

interface ThemeSubmission {
  text: string;
  submittedAt: string;
}

interface ThemeOption {
  id: string;
  label: string;
  votes: number;
  suggestionVotes: number;
  accountVotes: number;
  grouped: boolean;
  submissions: ThemeSubmission[];
}

interface PollPayload {
  themes: ThemeOption[];
  myVote: string | null;
  closed: boolean;
  signedIn: boolean;
  isAdmin: boolean;
  reviewLabels?: string[];
  error?: string;
}

const POLL_PATH = "/api/events/grok-build-boston-2027/theme-poll";
const PAGE_SIZE = 10;

async function authHeader(): Promise<Record<string, string>> {
  const { auth } = await import("@/lib/firebase");
  const current = auth?.currentUser;
  if (!current) return {};
  const token = await current.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export function GrokBuildThemePoll() {
  const { user, loading: authLoading } = useAuth();
  const [poll, setPoll] = useState<PollPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    const headers = await authHeader();
    const res = await fetch(POLL_PATH, { headers, cache: "no-store" });
    const data = (await res.json()) as PollPayload;
    if (!res.ok) {
      throw new Error(data.error || "Could not load the poll");
    }
    setPoll(data);
    setLoadError(null);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount, state set inside async callback
    load().catch((error: unknown) => {
      if (cancelled) return;
      setLoadError(error instanceof Error ? error.message : "Could not load the poll");
    });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.uid, load]);

  async function vote(optionId: string) {
    setActionError(null);
    setBusyId(optionId);
    try {
      const headers = await authHeader();
      const res = await fetch(POLL_PATH, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ optionId }),
      });
      const data = (await res.json()) as PollPayload;
      if (!res.ok) {
        throw new Error(data.error || "Could not record that vote");
      }
      setPoll(data);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not record that vote");
    } finally {
      setBusyId(null);
    }
  }

  async function addTheme(event: FormEvent) {
    event.preventDefault();
    setActionError(null);
    setAdding(true);
    try {
      const headers = await authHeader();
      const res = await fetch(`${POLL_PATH}/options`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ label: draft }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not add that theme");
      }
      setDraft("");
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not add that theme");
    } finally {
      setAdding(false);
    }
  }

  async function removeTheme(optionId: string, label: string) {
    if (!window.confirm(`Remove “${label}” from the poll? Votes for it will no longer count.`)) {
      return;
    }
    setActionError(null);
    setBusyId(optionId);
    try {
      const headers = await authHeader();
      const res = await fetch(`${POLL_PATH}/options/${encodeURIComponent(optionId)}`, {
        method: "DELETE",
        headers,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Could not remove that theme");
      }
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not remove that theme");
    } finally {
      setBusyId(null);
    }
  }

  const themes = poll?.themes ?? [];
  const pageCount = Math.max(1, Math.ceil(themes.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageStart = safePage * PAGE_SIZE;
  const visibleThemes = themes.slice(pageStart, pageStart + PAGE_SIZE);
  const topVotes = themes.reduce((max, theme) => Math.max(max, theme.votes), 0);
  const voteIndex = themes.findIndex((theme) => theme.id === poll?.myVote);
  const votePage = voteIndex >= 0 ? Math.floor(voteIndex / PAGE_SIZE) : -1;
  const loginHref = `/login?redirect=${encodeURIComponent(GROK_BUILD_BOSTON_2027_EVENT_PATH)}`;

  return (
    <section id="theme-poll" className="py-16 px-6 border-b border-neutral-200 dark:border-neutral-800">
      <div className="max-w-3xl mx-auto">
        <h2 className="text-2xl md:text-3xl font-bold text-foreground mb-3">Theme poll</h2>
        <p className="text-neutral-600 dark:text-neutral-300 mb-6 leading-relaxed">
          Suggestions that name an idea are grouped here. Each one counts as a vote for
          that idea, and a signed-in vote adds one more. The leading idea is the group
          activity. Voting closes at 1:00 PM ET on January 27.
        </p>

        {loadError ? (
          <p className="text-red-600 dark:text-red-400" role="alert">
            {loadError}
          </p>
        ) : null}

        {!loadError && !poll ? (
          <p className="text-neutral-500">Loading the poll…</p>
        ) : null}

        {poll && themes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-neutral-700 p-6">
            <p className="text-neutral-700 dark:text-neutral-200 mb-3">
              No themes yet. They show up here as people register.
            </p>
            <a
              href={GROK_BUILD_BOSTON_2027_LUMA_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Suggest one on Luma
            </a>
          </div>
        ) : null}

        {themes.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {visibleThemes.map((theme) => {
              const mine = poll?.myVote === theme.id;
              const leading = topVotes > 0 && theme.votes === topVotes;
              return (
                <li
                  key={theme.id}
                  className="flex flex-col gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {theme.label}
                      {leading ? (
                        <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                          Leading
                        </span>
                      ) : null}
                    </p>
                    <p className="text-sm text-neutral-500">
                      {theme.votes} {theme.votes === 1 ? "vote" : "votes"}
                      {theme.grouped
                        ? ` · ${theme.suggestionVotes} from suggestions, ${theme.accountVotes} from people here`
                        : ""}
                      {mine ? " · Your vote" : ""}
                    </p>
                    {theme.grouped && theme.submissions.length > 0 ? (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-sm font-medium text-emerald-700 dark:text-emerald-400">
                          {theme.submissions.length}{" "}
                          {theme.submissions.length === 1 ? "suggestion" : "suggestions"}
                        </summary>
                        <ul className="mt-2 space-y-1 text-sm text-neutral-600 dark:text-neutral-300">
                          {theme.submissions.map((submission, index) => (
                            <li key={`${submission.submittedAt}-${index}`}>{submission.text}</li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    {poll?.isAdmin ? (
                      <button
                        type="button"
                        onClick={() => removeTheme(theme.id, theme.label)}
                        disabled={busyId === theme.id}
                        className="px-3 py-2 text-sm font-medium text-neutral-600 hover:text-red-600 dark:text-neutral-300"
                      >
                        Remove
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => vote(theme.id)}
                      disabled={Boolean(poll?.closed) || busyId === theme.id || authLoading}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {mine ? "Voted" : "Vote"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}

        {pageCount > 1 ? (
          <nav
            className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            aria-label="Theme pages"
          >
            <p className="text-sm text-neutral-500">
              {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, themes.length)} of {themes.length}
              {votePage >= 0 && votePage !== safePage ? (
                <>
                  {" "}
                  ·{" "}
                  <button
                    type="button"
                    onClick={() => setPage(votePage)}
                    className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    Your vote is on page {votePage + 1}
                  </button>
                </>
              ) : null}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage(safePage - 1)}
                disabled={safePage === 0}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-40 dark:border-neutral-700"
              >
                Previous
              </button>
              <span className="text-sm text-neutral-500">
                Page {safePage + 1} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setPage(safePage + 1)}
                disabled={safePage >= pageCount - 1}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-40 dark:border-neutral-700"
              >
                Next
              </button>
            </div>
          </nav>
        ) : null}

        {poll?.closed ? (
          <p className="mt-4 text-sm text-neutral-500">
            Voting is closed. The leading idea is the group activity.
          </p>
        ) : null}

        {!authLoading && poll && !poll.signedIn && !poll.closed && themes.length > 0 ? (
          <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-300">
            <Link href={loginHref} className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline">
              Sign in
            </Link>{" "}
            to vote. One vote per account, and you can change it until the event starts.
          </p>
        ) : null}

        {actionError ? (
          <p className="mt-4 text-red-600 dark:text-red-400" role="alert">
            {actionError}
          </p>
        ) : null}

        {poll?.isAdmin && (poll.reviewLabels?.length ?? 0) > 0 ? (
          <div className="mt-8 rounded-2xl border border-amber-300 dark:border-amber-800 p-4">
            <p className="text-sm font-semibold text-foreground mb-2">
              Suggestions too long for the poll
            </p>
            <ul className="space-y-2 text-sm text-neutral-700 dark:text-neutral-200">
              {poll.reviewLabels?.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {poll?.isAdmin ? (
          <form onSubmit={addTheme} className="mt-8 flex flex-col gap-3 sm:flex-row">
            <label className="flex-1 text-sm font-medium text-neutral-700 dark:text-neutral-200">
              Add a theme from a signup
              <input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={GROK_BUILD_THEME_LABEL_MAX}
                required
                className="mt-1 w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-base font-normal text-foreground"
                placeholder="What they suggested"
              />
            </label>
            <button
              type="submit"
              disabled={adding || !draft.trim()}
              className="sm:self-end px-4 py-2 rounded-lg bg-neutral-900 text-white text-sm font-semibold disabled:opacity-50 dark:bg-white dark:text-neutral-900"
            >
              {adding ? "Adding…" : "Add theme"}
            </button>
          </form>
        ) : null}
      </div>
    </section>
  );
}
