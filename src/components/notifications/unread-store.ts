"use client";

import { useSyncExternalStore } from "react";

/**
 * The live unread-notice count, shared by the bell (which loads it) and the
 * sidebar (which shows it). The layout's count is only worked out on a full
 * page load, so on its own the sidebar would go stale as you move around.
 */
let live: number | null = null;
const listeners = new Set<() => void>();

export function setLiveUnread(n: number): void {
  if (live === n) return;
  live = n;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The bell's latest count once it has loaded, else the server's `initial`. */
export function useLiveUnread(initial: number): number {
  const v = useSyncExternalStore(
    subscribe,
    () => live,
    () => null,
  );
  return v ?? initial;
}
