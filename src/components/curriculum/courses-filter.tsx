"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import s from "@/components/sky/sky.module.css";

import c from "./curriculum.module.css";

/** Search (Enter) and a course-type dropdown that applies as soon as it changes. */
export function CoursesFilter({
  q,
  type,
  courseTypes,
}: {
  q: string;
  type: string;
  courseTypes: Array<{ valueId: number; label: string }>;
}) {
  return (
    <Form action="/curriculum/courses" replace className={c.filters}>
      <div className={c.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Code or title"
          aria-label="Search courses"
          className={s.input}
        />
      </div>
      <select
        name="type"
        defaultValue={type}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        aria-label="Course type"
        className={s.select}
      >
        <option value="">All types</option>
        {courseTypes.map((t) => (
          <option key={t.valueId} value={t.valueId}>
            {t.label}
          </option>
        ))}
      </select>
      {q || type ? (
        <Link href="/curriculum/courses" className={c.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
