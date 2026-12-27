"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { openDayAction } from "@/app/(app)/attendance/register/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import type { RegisterCell } from "@/lib/attendance-day-rules";

import g from "./register.module.css";
import { StudentClasses, type ClassRow } from "./student-classes";

export type RegisterColumn = {
  date: string;
  /** "Mon, 14/12/2026" */
  long: string;
  day: number;
  weekday: string;
  off: string | null;
  /** Classes nobody marked. */
  open: number;
  /** Students who came. */
  came: number | null;
  /** The classes of that day; null where there is nothing to open. */
  href: string | null;
};
export type RegisterRow = {
  studentId: number;
  name: string;
  number: string;
  href: string;
  cells: Array<(RegisterCell & { enrollmentId: number }) | null>;
  attended: number;
  held: number;
  absent: number;
  leave: number;
  percentage: string;
};

type Asked = { enrollmentId: number; name: string; date: string; long: string };

/** The register itself. Dates, names and totals stay in view; a box opens that day's classes. */
export function RegisterTable({
  caption,
  legend,
  columns,
  rows,
  offeringId,
  query,
}: {
  /** On paper it is on top of every page. */
  caption: string;
  legend: string;
  columns: RegisterColumn[];
  rows: RegisterRow[];
  offeringId: number | null;
  /** The open register, to come back to after a change. */
  query: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [answer, setAnswer] = useState<{ for: Asked; classes: ClassRow[] | null } | null>(null);
  const latest = columns.findLastIndex((d) => d.came !== null || d.open > 0);

  // Where the month doesn't fit (a phone), start at the latest day with a class.
  useEffect(() => {
    const day = box.current?.querySelector<HTMLElement>("[data-latest]");
    if (box.current && day) box.current.scrollLeft = day.offsetLeft + day.offsetWidth - box.current.clientWidth;
  }, []);

  async function open(x: Asked) {
    setAsked(x);
    const classes = await openDayAction({ enrollmentId: x.enrollmentId, date: x.date, offeringId }).catch(() => null);
    setAnswer({ for: x, classes });
  }
  const classes = answer !== null && answer.for === asked ? answer.classes : undefined;
  const width = columns.length + 5;

  return (
    <>
      <div ref={box} className={g.box}>
        <table className={g.register}>
          <thead>
            <tr className={g.onPaper}>
              <th colSpan={width} className={g.caption}>
                {caption}
              </th>
            </tr>
            <tr>
              <th scope="col" className={g.who}>
                Student
              </th>
              {columns.map((d, i) => {
                const text = (
                  <>
                    {d.day}
                    <small>
                      {d.weekday}
                      {d.open > 0 ? " !" : ""}
                    </small>
                  </>
                );
                const title = d.open > 0 ? `${d.open} ${d.open === 1 ? "class" : "classes"} not marked` : (d.off ?? undefined);
                return (
                  <th
                    key={d.date}
                    scope="col"
                    className={d.open > 0 ? g.open : d.off ? g.off : undefined}
                    title={title}
                    data-latest={i === latest ? "" : undefined}
                  >
                    {d.href ? (
                      <Link href={d.href} aria-label={[d.long, title].filter(Boolean).join(", ")}>
                        {text}
                      </Link>
                    ) : (
                      text
                    )}
                  </th>
                );
              })}
              <th scope="col">Attended</th>
              <th scope="col">Absent</th>
              <th scope="col">Leave</th>
              <th scope="col" className={g.pct}>
                %
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.studentId}>
                <th scope="row" className={g.who}>
                  <Link href={x.href} title={x.name}>
                    {x.name}
                  </Link>
                  <small>{x.number}</small>
                </th>
                {x.cells.map((cell, i) => {
                  const d = columns[i];
                  return cell ? (
                    <td key={d.date} className={cell.tone === "present" ? undefined : g[cell.tone]}>
                      <button
                        type="button"
                        aria-label={`${x.name}, ${d.long}: ${cell.text}`}
                        onClick={() => open({ enrollmentId: cell.enrollmentId, name: x.name, date: d.date, long: d.long })}
                      >
                        {cell.text}
                      </button>
                    </td>
                  ) : (
                    <td key={d.date} className={d.open > 0 ? g.open : d.off ? g.off : undefined} />
                  );
                })}
                <td className={g.sum}>
                  {x.attended}/{x.held}
                </td>
                <td className={g.sum}>{x.absent}</td>
                <td className={g.sum}>{x.leave}</td>
                <td className={`${g.sum} ${g.pct}`}>{x.percentage}</td>
              </tr>
            ))}
            <tr className={g.total}>
              <th scope="row" className={g.who}>
                Students present
              </th>
              {columns.map((d) => (
                <td key={d.date} className={d.came === null && d.off ? g.off : undefined}>
                  {d.came}
                </td>
              ))}
              <td colSpan={4} />
            </tr>
          </tbody>
          <tfoot className={g.onPaper}>
            <tr>
              <td colSpan={width} className={g.legend}>
                {legend}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {asked ? (
        <SkyDialog title={asked.name} onClose={() => setAsked(null)} dialogClassName={g.dayDialog}>
          <p className={g.dayOf}>{asked.long}</p>
          {classes === undefined ? (
            <p className={g.wait} role="status">
              <span className={s.spinner} aria-hidden /> Opening…
            </p>
          ) : classes === null ? (
            <div className={`${s.banner} ${s.bannerError}`} role="alert">
              This day could not be opened. Try again.
            </div>
          ) : (
            <StudentClasses classes={classes} query={query} oneDay />
          )}
        </SkyDialog>
      ) : null}
    </>
  );
}
