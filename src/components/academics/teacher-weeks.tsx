"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Avatar } from "@/components/departments/head-picker";
import s from "@/components/sky/sky.module.css";

import c from "./academics.module.css";

export type TeacherWeek = { staffId: number; name: string; note: string | null; left: boolean; classes: number; hours: number; href: string };

/** Everyone who teaches with their classes and hours a week, the busiest first. */
export function TeacherWeeks({ teachers }: { teachers: TeacherWeek[] }) {
  const [find, setFind] = useState("");
  const q = find.trim().toLowerCase();
  const shown = teachers.filter((t) => t.name.toLowerCase().includes(q));
  const most = Math.max(1, ...teachers.map((t) => t.hours));
  return (
    <section className={`${s.card} ${s.rise}`}>
      <label className={`${c.panelSearch} ${c.weekSearch}`}>
        <Search size={17} aria-hidden />
        <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a teacher" aria-label="Find a teacher" />
      </label>
      <div className={`${c.subjectHead} ${c.weekRow}`} aria-hidden>
        <span>Teacher</span>
        <span>Classes a week</span>
        <span>Hours a week</span>
      </div>
      <ul className={c.subjectList}>
        {shown.map((t) => (
          <li key={t.staffId}>
            <Link href={t.href} className={`${c.subjectRow} ${c.weekRow}`}>
              <span className={c.weekName}>
                <Avatar name={t.name} seed={t.staffId} />
                <span>
                  <strong>{t.name}</strong>
                  {t.left ? <small className={c.missing}>Left the college</small> : t.note ? <small>{t.note}</small> : null}
                </span>
              </span>
              <span className={c.weekNumber}>
                {t.classes || "–"}
                <em> {t.classes === 1 ? "class" : "classes"}</em>
              </span>
              <span className={c.weekHours}>
                <b>
                  {t.hours || "–"}
                  <em> {t.hours === 1 ? "hour" : "hours"}</em>
                </b>
                <i aria-hidden>
                  <i style={{ width: `${(t.hours / most) * 100}%` }} />
                </i>
              </span>
              <ChevronRight size={18} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {shown.length === 0 ? <p className={c.fillNote}>Nobody with that name</p> : null}
    </section>
  );
}
