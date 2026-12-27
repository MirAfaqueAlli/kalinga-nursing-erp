"use client";

import { useState } from "react";

import type { SheetReviewDTO } from "@/lib/attendance-sheets";

const COLOURS = {
  absent: { stroke: "#dc2626", fill: "rgba(220,38,38,0.18)" },
  check: { stroke: "#d97706", fill: "rgba(217,119,6,0.28)" },
  present: { stroke: "#059669", fill: "rgba(5,150,105,0.06)" },
} as const;

/**
 * The photos with the box of every student outlined: red = absent, amber = to check,
 * green = present. Clicking a box jumps to the student's row.
 */
export function SheetScanPhotos({ pages, onPick }: { pages: SheetReviewDTO["pages"]; onPick: (enrollmentId: number) => void }) {
  const [index, setIndex] = useState(0);
  const page = pages[Math.min(index, pages.length - 1)];
  if (!page) return null;
  return (
    <div className="space-y-2">
      {pages.length > 1 ? (
        <div className="flex flex-wrap gap-1.5">
          {pages.map((p, i) => (
            <button
              key={p.scanId}
              type="button"
              onClick={() => setIndex(i)}
              className={`rounded-md border px-2 py-1 text-xs ${i === index ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-slate-700"}`}
            >
              Page {p.page + 1}
            </button>
          ))}
        </div>
      ) : null}
      <div className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={page.imageUrl} alt={`Scanned sheet, page ${page.page + 1}`} className="block h-auto w-full" />
        <svg viewBox={`0 0 ${page.width} ${page.height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          {page.boxes.map((b, i) => {
            const c = COLOURS[b.state];
            const pad = 0.35; // grow the outline a little past the printed box
            const cx = b.corners.reduce((s, p) => s + p[0], 0) / 4;
            const cy = b.corners.reduce((s, p) => s + p[1], 0) / 4;
            const pts = b.corners.map(([x, y]) => `${cx + (x - cx) * (1 + pad)},${cy + (y - cy) * (1 + pad)}`).join(" ");
            return (
              <polygon
                key={i}
                points={pts}
                fill={c.fill}
                stroke={c.stroke}
                strokeWidth={Math.max(2, page.width / 500)}
                className="cursor-pointer"
                onClick={() => onPick(b.enrollmentId)}
              >
                <title>{b.state === "absent" ? "Absent" : b.state === "check" ? "To check" : "Present"}</title>
              </polygon>
            );
          })}
        </svg>
      </div>
      <p className="!m-0 !text-xs text-slate-600">Red: absent. Yellow: to check. Tap a box to go to the student.</p>
    </div>
  );
}
