"use client";

import Link from "next/link";
import { useState } from "react";

import { changeMarkAction } from "@/app/(app)/attendance/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import st from "@/components/students/students.module.css";
import type { Mark } from "@/lib/attendance-day-rules";

import t from "./attendance.module.css";
import g from "./records.module.css";
import take from "./take.module.css";

export type ClassRow = {
  key: string;
  recordId: number;
  day: string;
  time: string | null;
  title: string;
  teacher: string | null;
  /** "Practical"; theory isn't named. */
  kind: string | null;
  code: string;
  label: string;
  /** Null: nobody took attendance yet. */
  mark: Mark | null;
  remark: string | null;
  /** What was taught; only for the student. */
  topic?: string | null;
  /** "Was Absent. Changed by Mita Rao, 24/12/2026: she was there" */
  changes: string[];
  /** What it may be changed to; empty: not by this person. */
  choices: Array<{ code: string; label: string }>;
  /** Where this person can take the missing attendance. */
  takeHref: string | null;
};

const TONE: Record<Mark, string> = { present: s.pillGreen, on_duty: s.pillSky, hospital_duty: s.pillGrey, leave: s.pillSky, absent: s.pillRed };

/** Every class of a student; who may, changes a mark there with a reason. */
export function StudentClasses({
  classes,
  query,
  oneSubject = false,
  oneDay = false,
}: {
  classes: ClassRow[];
  query: string;
  /** The page is about one subject, so the rows don't repeat its name. */
  oneSubject?: boolean;
  /** All are of one day, so the rows show only the time. */
  oneDay?: boolean;
}) {
  const [open, setOpen] = useState<ClassRow | null>(null);
  return (
    <>
      <ul className={`${r.list} ${g.classes}`}>
        {classes.map((x) => (
          <li key={x.key} className={`${r.row} ${g.classRow}`}>
            <span className={g.when}>
              {oneDay ? (x.time ?? "No time") : x.day}
              {!oneDay && x.time ? <small>{x.time}</small> : null}
            </span>
            <div className={t.names}>
              <span className={r.name}>{oneSubject ? (x.teacher ?? "No teacher") : x.title}</span>
              {oneSubject ? (
                x.kind ? <span className={r.sub}>{x.kind}</span> : null
              ) : x.teacher || x.kind ? (
                <span className={r.sub}>{[x.teacher, x.kind].filter(Boolean).join(" · ")}</span>
              ) : null}
              {x.topic ? <span className={r.sub}>Taught: {x.topic}</span> : null}
              {x.remark ? <span className={r.sub}>{x.remark}</span> : null}
              {x.changes.map((line, i) => (
                <span key={i} className={`${r.sub} ${g.changed}`}>
                  {line}
                </span>
              ))}
            </div>
            <span className={`${s.pill} ${x.mark ? TONE[x.mark] : s.pillGrey}`}>{x.label}</span>
            {x.choices.length > 0 ? (
              <button type="button" className={`${s.button} ${s.small} ${s.ghost} ${st.noPrint}`} onClick={() => setOpen(x)}>
                Change
              </button>
            ) : x.takeHref ? (
              <Link href={x.takeHref} className={`${s.button} ${s.small} ${s.ghost} ${st.noPrint}`}>
                Mark
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {open ? (
        <SkyDialog title="Change attendance" onClose={() => setOpen(null)}>
          <KeepForm action={changeMarkAction} className={r.dialogForm} submitLabel="Change" pendingLabel="Changing…">
            <p style={{ marginBottom: 16 }}>
              {open.title}, {open.day}
              {open.time ? `, ${open.time}` : ""}. Now: <strong>{open.label}</strong>
            </p>
            <input type="hidden" name="recordId" value={open.recordId} />
            <input type="hidden" name="was" value={open.code} />
            <input type="hidden" name="query" value={query} />
            <div className={take.choices} role="radiogroup" aria-label="Change to">
              {open.choices.map((c, i) => (
                <label key={c.code} className={s.option}>
                  <input type="radio" name="to" value={c.code} defaultChecked={i === 0} />
                  <span className={s.optionTitle}>{c.label}</span>
                </label>
              ))}
            </div>
            <label className={s.label} htmlFor="mark-reason">
              Reason
            </label>
            <input id="mark-reason" name="reason" required minLength={3} maxLength={500} className={s.input} autoComplete="off" />
          </KeepForm>
        </SkyDialog>
      ) : null}
    </>
  );
}
