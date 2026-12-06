/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";

export function GrokBuildLumaStatus() {
  const { user, loading } = useAuth();
  const [onList, setOnList] = useState<boolean | null>(null);

  useEffect(() => {
    if (loading || !user) return;
    let cancelled = false;
    (async () => {
      const { auth } = await import("@/lib/firebase");
      const token = await auth?.currentUser?.getIdToken();
      if (!token) return;
      const res = await fetch("/api/events/grok-build-boston-2027/luma-status", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await res.json()) as { onLumaList?: boolean };
      if (!cancelled && res.ok) setOnList(data.onLumaList === true);
    })().catch(() => {
      if (!cancelled) setOnList(null);
    });
    return () => {
      cancelled = true;
    };
  }, [loading, user]);

  if (!user || onList === null) return null;
  return (
    <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-300">
      {onList
        ? "You’re on the Luma list for this event."
        : "You’re not on the Luma list yet. Register below."}
    </p>
  );
}
