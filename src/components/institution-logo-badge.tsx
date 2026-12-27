"use client";

import { useState } from "react";

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "N";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

export function InstitutionLogoBadge({
  name,
  logoUrl,
  className = "",
}: {
  name: string;
  logoUrl?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmedUrl = logoUrl?.trim() || null;
  const showImage = Boolean(trimmedUrl && failedUrl !== trimmedUrl);

  if (showImage && trimmedUrl) {
    return (
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-0.5 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={trimmedUrl}
          alt={name}
          onError={() => setFailedUrl(trimmedUrl)}
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-xs font-bold text-white ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
