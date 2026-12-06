/**
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Cursor Boston
 * This file is part of Cursor Boston, licensed under GPL-3.0.
 * See LICENSE file for details.
 */

"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";

interface DoorGuest {
  name: string;
  email: string;
  approvalStatus: string;
  checkedInAt: string | null;
}

export default function GrokBuildDoorPage() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const isAdmin = Boolean((userProfile as { isAdmin?: boolean } | null)?.isAdmin);
  const [guests, setGuests] = useState<DoorGuest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user || !isAdmin) router.push("/");
  }, [loading, user, isAdmin, router]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    let cancelled = false;
    (async () => {
      const token = await user.getIdToken();
      const res = await fetch("/api/events/grok-build-boston-2027/door", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await res.json()) as { guests?: DoorGuest[]; error?: string };
      if (cancelled) return;
      if (!res.ok) {
        setError(data.error || "Could not load the door list");
        return;
      }
      setGuests(data.guests ?? []);
    })().catch(() => {
      if (!cancelled) setError("Could not load the door list");
    });
    return () => {
      cancelled = true;
    };
  }, [user, isAdmin]);

  if (loading || !user || !isAdmin) return <p className="text-zinc-400">Loading…</p>;

  const checkedIn = guests?.filter((guest) => guest.checkedInAt).length ?? 0;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-white">Grok Build door list</h1>
      <p className="text-sm text-zinc-400">
        Check-in stays in the Luma host app. {guests ? `${checkedIn} checked in of ${guests.length}.` : ""}
      </p>
      {error ? <p className="text-red-400">{error}</p> : null}
      {!guests && !error ? <p className="text-zinc-400">Loading guests…</p> : null}
      {guests ? (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
          {guests.map((guest) => (
            <li key={guest.email} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
              <span>
                <span className="font-medium text-white">{guest.name || guest.email}</span>
                <span className="ml-2 text-zinc-500">{guest.email}</span>
              </span>
              <span className="text-zinc-400">
                {guest.checkedInAt ? "Checked in" : guest.approvalStatus.replaceAll("_", " ")}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
