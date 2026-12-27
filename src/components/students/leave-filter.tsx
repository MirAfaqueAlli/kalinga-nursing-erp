"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { useEffect, useRef } from "react";

import a from "@/components/admissions/admissions.module.css";
import s from "@/components/sky/sky.module.css";

/** Search (Enter) and dropdowns that apply as soon as they change, for the student and staff pages. */
export function LeaveFilter({
  action,
  hidden,
  q,
  searchPlaceholder = "Name, admission no. or roll no.",
  searchLabel = "Search students",
  selects,
  dates = [],
  clearHref,
  scroll = true,
}: {
  action: string;
  /** Kept as they are, e.g. the open tab. */
  hidden: Record<string, string>;
  /** Leave out for a filter without a search box. */
  q?: string;
  searchPlaceholder?: string;
  searchLabel?: string;
  selects: Array<{
    name: string;
    label: string;
    value: string;
    options: Array<{ value: string; label: string }>;
  }>;
  /** Days to choose, after the dropdowns. */
  dates?: Array<{ name: string; label: string; value: string; max?: string }>;
  clearHref: string | null;
  /** False for a filter further down a page: the page stays where it is. */
  scroll?: boolean;
}) {
  return (
    <Form action={action} replace scroll={scroll} className={a.filters} data-leaves="">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {q !== undefined ? (
        <div className={a.search}>
          <Search size={15} aria-hidden />
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder={searchPlaceholder}
            aria-label={searchLabel}
            className={s.input}
          />
        </div>
      ) : null}
      {selects.map((x) => (
        <select
          key={x.name}
          name={x.name}
          defaultValue={x.value}
          onChange={(e) => e.currentTarget.form?.requestSubmit()}
          aria-label={x.label}
          className={s.select}
        >
          {x.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ))}
      {dates.length > 0 ? (
        <div className={a.dates}>
          {dates.map((x) => (
            <label key={x.name}>
              {x.label}
              <DateBox {...x} />
            </label>
          ))}
        </div>
      ) : null}
      {clearHref ? (
        <Link href={clearHref} scroll={scroll} className={a.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}

/** Applies a moment after the last change: a typed date changes with every number. */
function DateBox({ name, value, max }: { name: string; value: string; max?: string }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <input
      type="date"
      name={name}
      defaultValue={value}
      min="2000-01-01"
      max={max}
      className={s.input}
      onChange={(e) => {
        const box = e.currentTarget;
        clearTimeout(timer.current);
        if (box.validity.valid) timer.current = setTimeout(() => box.form?.requestSubmit(), 700);
      }}
    />
  );
}
