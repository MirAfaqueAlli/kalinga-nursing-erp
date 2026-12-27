"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Reads the page again after some minutes, for what depends on the time of day.
 * `at` is the time it was made, so every new reading sets a new clock.
 */
export function RefreshIn({ minutes, at }: { minutes: number; at: string }) {
  const router = useRouter();
  useEffect(() => {
    // A few seconds late, so the minute has surely passed on the server.
    const due = Date.now() + minutes * 60_000 + 3_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      // Hidden pages wait until someone looks at them again; a sleeping computer stops the clock too.
      if (document.visibilityState === "hidden") return;
      if (Date.now() >= due) router.refresh();
      else timer = setTimeout(check, due - Date.now());
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router, minutes, at]);
  return null;
}
