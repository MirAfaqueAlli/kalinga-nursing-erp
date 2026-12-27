"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import s from "@/components/sky/sky.module.css";

import a from "./admissions.module.css";

/** Search (Enter) and a programme dropdown that applies as soon as it changes. Keeps the status tab. */
export function ApplicationsFilter({
  q,
  programmeId,
  status,
  programmes,
}: {
  q: string;
  programmeId: string;
  status: string;
  programmes: Array<{ programmeId: number; name: string }>;
}) {
  return (
    <Form action="/admissions/applications" replace className={a.filters}>
      {status ? <input type="hidden" name="status" value={status} /> : null}
      <div className={a.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name, parent, phone or email"
          aria-label="Search applications"
          className={s.input}
        />
      </div>
      {programmes.length > 1 ? (
        <select
          name="programmeId"
          defaultValue={programmeId}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          aria-label="Programme"
          className={s.select}
        >
          <option value="">All programmes</option>
          {programmes.map((p) => (
            <option key={p.programmeId} value={p.programmeId}>
              {p.name}
            </option>
          ))}
        </select>
      ) : null}
      {q || programmeId ? (
        <Link href={status ? `/admissions/applications?status=${status}` : "/admissions/applications"} className={a.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
