"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function RefreshButton({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        router.refresh();
        window.setTimeout(() => setBusy(false), 600);
      }}
    >
      ↻ &nbsp;{busy ? "Refreshing…" : "Refresh"}
    </button>
  );
}
