"use client";

import { CalendarDays, Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ChangeEvent } from "react";

import s from "@/components/sky/sky.module.css";

import u from "./audit.module.css";

/** Search (Enter), person and area (apply on change), and a Dates pop-out. */
export function AuditFilter({
  q,
  person,
  area,
  from,
  to,
  people,
  areas,
}: {
  q: string;
  person: string;
  area: string;
  from: string;
  to: string;
  people: Array<{ userId: number; username: string }>;
  areas: Array<{ id: string; label: string }>;
}) {
  const apply = (e: ChangeEvent<HTMLSelectElement>) =>
    e.currentTarget.form?.requestSubmit();
  const dated = Boolean(from || to);
  const fmt = (iso: string) => iso.split("-").reverse().join("/");
  return (
    <Form action="/core/audit-log" replace className={u.filters}>
      <div className={u.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name, receipt no., username, anything"
          aria-label="Search the audit log"
          className={s.input}
        />
      </div>
      <select
        name="person"
        defaultValue={person}
        onChange={apply}
        aria-label="Person"
        className={s.select}
      >
        <option value="">Everyone</option>
        {people.map((p) => (
          <option key={p.userId} value={String(p.userId)}>
            {p.username}
          </option>
        ))}
        <option value="system">System (automatic)</option>
      </select>
      <select
        name="area"
        defaultValue={area}
        onChange={apply}
        aria-label="Area"
        className={s.select}
      >
        <option value="">All areas</option>
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      <details className={u.dates}>
        <summary className={`${s.button} ${s.ghost} ${dated ? u.datesOn : ""}`}>
          <CalendarDays size={15} aria-hidden />
          {dated
            ? `${from ? fmt(from) : "…"} – ${to ? fmt(to) : "…"}`
            : "Dates"}
        </summary>
        <div className={u.datesPop}>
          <label className={s.label} htmlFor="audit-from">
            From
          </label>
          <input
            id="audit-from"
            name="from"
            type="date"
            defaultValue={from}
            className={s.input}
          />
          <label
            className={s.label}
            htmlFor="audit-to"
            style={{ marginTop: 10 }}
          >
            To
          </label>
          <input
            id="audit-to"
            name="to"
            type="date"
            defaultValue={to}
            className={s.input}
          />
          <button
            type="submit"
            className={`${s.button} ${s.primary} ${s.small}`}
            style={{ marginTop: 12 }}
          >
            Apply
          </button>
        </div>
      </details>
      {q || person || area || dated ? (
        <Link href="/core/audit-log" className={u.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
