"use client";

import Form from "next/form";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { BatchOptions } from "@/components/batch-options";
import s from "@/components/sky/sky.module.css";
import type { LowShow } from "@/lib/low-attendance-rules";

type Option = { value: number; label: string };

/** Applies as soon as something is chosen. */
export function LowAttendanceFilter({
  batches,
  batchId,
  sections,
  sectionId,
  subjects,
  offeringId,
  years,
  ayId,
  show,
  shows,
  clearHref,
}: {
  batches: ReadonlyArray<{ batchId: number; name: string; passedOut?: boolean }>;
  batchId?: number;
  sections: Option[];
  sectionId?: number;
  subjects: Option[];
  offeringId?: number;
  years: Option[];
  ayId?: number;
  show: LowShow;
  shows: Record<LowShow, string>;
  clearHref: string | null;
}) {
  const apply = (e: { currentTarget: { form: HTMLFormElement | null } }) => e.currentTarget.form?.requestSubmit();
  const select = (name: string, label: string, none: string, options: Option[], value?: number) => (
    <select name={name} defaultValue={value ?? ""} onChange={apply} aria-label={label} className={s.select}>
      <option value="">{none}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
  return (
    <Form action="/attendance/shortage" replace className={a.filters}>
      <select name="show" defaultValue={show} onChange={apply} aria-label="Attendance" className={s.select}>
        {(["low", "close"] as const).map((x) => (
          <option key={x} value={x}>
            {shows[x]}
          </option>
        ))}
      </select>
      <select
        name="batchId"
        defaultValue={batchId ?? ""}
        onChange={(e) => {
          // The section and subject belong to the batch chosen before.
          const f = e.currentTarget.form!;
          for (const name of ["sectionId", "offeringId"]) {
            const x = f.elements.namedItem(name);
            if (x instanceof HTMLSelectElement) x.value = "";
          }
          f.requestSubmit();
        }}
        aria-label="Batch"
        className={s.select}
      >
        <option value="">All batches</option>
        <BatchOptions batches={batches} />
      </select>
      {batchId ? select("offeringId", "Subject", "All subjects", subjects, offeringId) : null}
      {batchId && sections.length > 0 ? select("sectionId", "Section", "All sections", sections, sectionId) : null}
      {years.length > 1 ? select("ayId", "Academic year", "All years", years, ayId) : null}
      {clearHref ? (
        <Link href={clearHref} className={a.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
