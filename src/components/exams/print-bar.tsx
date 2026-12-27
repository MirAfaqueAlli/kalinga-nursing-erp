"use client";

import { Printer } from "lucide-react";

import { BackButton } from "@/components/back-button";

export function ExamPrintBar({ title, subtitle, backHref }: { title: string; subtitle: string; backHref: string }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
      <div className="sky-tokens flex items-center gap-3">
        <BackButton href={backHref} />
        <div>
          <div className="text-sm font-semibold text-slate-900">{title}</div>
          <div className="text-xs text-slate-500">{subtitle}</div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
        >
          <Printer className="h-4 w-4" /> Print (A4)
        </button>
      </div>
    </div>
  );
}
