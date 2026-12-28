import { Clock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import t from "@/components/attendance/attendance.module.css";
import g from "@/components/attendance/records.module.css";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBand, SkyEmpty, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { longDate } from "@/lib/attendance-day";
import { WHOLE_COURSE, yearTitle, type OneStudentHours } from "@/lib/hours-sheet";
import { donePct, hoursText, unmarkedText, type Hours } from "@/lib/hours-sheet-rules";

import { NotMarkedNotice } from "./batch-bar";
import h from "./hours.module.css";
import { PartBars } from "./part-bars";

type Line = { key: string; label: string; hours: Hours; reason: string | null; missed: ReactNode };

function Rows({ title, lines, href, notMarked }: { title: string; lines: Line[]; href: string | null; notMarked: number }) {
  const name = (
    <>
      {href ? <Link href={href}>{title}</Link> : title}
      {notMarked > 0 ? (
        <small className={h.wait}>
          {notMarked} {notMarked === 1 ? "class" : "classes"} not marked
        </small>
      ) : null}
    </>
  );
  return (
    <tbody>
      <tr className={h.above}>
        <th colSpan={6}>{name}</th>
      </tr>
      {lines.map((x, i) => (
        <tr key={x.key}>
          {i === 0 ? (
            <th scope="rowgroup" rowSpan={lines.length} className={h.subject}>
              {name}
            </th>
          ) : null}
          <td className={h.part}>
            {x.label}
            <Before x={x.hours} reason={x.reason} />
          </td>
          <Numbers x={x.hours} missed={x.missed} />
        </tr>
      ))}
    </tbody>
  );
}

function Before({ x, reason }: { x: Hours; reason: string | null }) {
  if (x.before === 0) return null;
  return (
    <small>
      {hoursText(x.before)} h from before the ERP{reason ? `: ${reason}` : ""}
    </small>
  );
}

function Numbers({ x, missed }: { x: Hours; missed: ReactNode }): ReactNode {
  return (
    <>
      <td>{hoursText(x.needed)}</td>
      <td className={h.held}>{hoursText(x.held)}</td>
      <td>
        {hoursText(x.done)}
        {x.extra > 0 ? <small className={h.extra}>+{hoursText(x.extra)} extra</small> : null}
      </td>
      <td>{missed}</td>
      <td>{hoursText(x.left)}</td>
    </>
  );
}

/** Missed hours; a click lists the classes and hospital days behind them. */
function Missed({
  hours,
  title,
  items,
  withSubject,
  all,
}: {
  hours: number;
  title: string;
  items: OneStudentHours["missed"];
  /** The list holds more than one subject. */
  withSubject: boolean;
  /** Every class of the subject. */
  all: string | null;
}) {
  if (hours === 0) return "0";
  const list = withSubject ? [...items].sort((x, y) => y.date.localeCompare(x.date)) : items;
  return (
    <SkyDialogButton
      label={hoursText(hours)}
      icon={<span className={h.srOnly}>Show what was missed, {title}:</span>}
      className={h.missedButton}
      title={`Missed: ${title}`}
    >
      <ul className={`${t.away} ${h.missedList}`}>
        {list.map((x, i) => (
          <li key={i}>
            <span>
              {longDate(x.date)}
              {x.time ? `, ${x.time}` : ""}
              <small>{[withSubject ? x.title : null, x.place ? `Hospital duty, ${x.place}` : null, x.status].filter(Boolean).join(" · ")}</small>
            </span>
            <b>{hoursText(x.hours)} h</b>
          </li>
        ))}
      </ul>
      <div className={h.missedFoot}>
        {all ? (
          <Link href={all} className={`${sky.button} ${sky.ghost}`}>
            All classes
          </Link>
        ) : null}
        <SkyCancel label="Close" />
      </div>
    </SkyDialogButton>
  );
}

/** One student's hours: the year, the figures, by part and every subject. For staff and the student. */
export function StudentHours({
  own,
  path,
  subjectHref,
  notMarkedHref,
}: {
  own: OneStudentHours;
  /** The page itself, for the switch of years. */
  path: string;
  /** Where a subject's classes are; null: no link. */
  subjectHref: ((enrollmentId: number, offeringId: number) => string) | null;
  /** Where the student's unmarked classes are; null: no link. Left out: nothing is said about them (the student's own page). */
  notMarkedHref?: string | null;
}) {
  const { sum, whole, yearNo } = own;
  const pct = donePct(sum.total);
  const missedOf = (of: (x: OneStudentHours["missed"][number]) => boolean) => own.missed.filter(of);
  const tabs = [...own.yearNos.map((n) => ({ key: String(n), label: yearTitle(n), on: !whole && n === yearNo })), { key: WHOLE_COURSE, label: "Whole course", on: whole }];
  const heading = whole ? "By year" : "By subject";
  return (
    <>
      <nav className={`${g.switch} ${st.noPrint}`} aria-label="Year of study">
        {tabs.map((x) => (
          <Link key={x.key} href={`${path}?year=${x.key}`} aria-current={x.on ? "page" : undefined}>
            {x.label}
          </Link>
        ))}
      </nav>
      <p className={st.printTitle}>
        {own.student.name}, {own.student.rollNo ?? own.student.admissionNo}, {own.student.programme}: hours,{" "}
        {whole ? "whole course" : [yearTitle(yearNo), own.yearLabel].filter(Boolean).join(", ")}
      </p>

      {notMarkedHref === undefined ? null : (
        <div className={st.noPrint}>
          <NotMarkedNotice text={unmarkedText(own.notMarked)} href={notMarkedHref} link="See them" />
        </div>
      )}
      {sum.byPart.length === 0 ? (
        <SkyEmpty icon={<Clock size={22} aria-hidden />} title="No hours in the Curriculum for this year yet" />
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise} ${st.noPrint}`}>
            <SkyBand
              label="Hours"
              items={[
                { label: "Hours needed", value: hoursText(sum.total.needed) },
                { label: pct === null ? "Done" : `Done (${pct}%)`, value: hoursText(sum.total.done) },
                { label: "Missed", value: hoursText(sum.total.missed) },
                { label: "Still to do", value: hoursText(sum.total.left) },
              ]}
            />
          </div>
          <section className={`${sky.card} ${sky.rise} ${h.byPart}`}>
            <PartBars
              word="done"
              yearPassed={own.yearPassed}
              bars={sum.byPart.map((x) => ({
                id: x.part.valueId,
                label: x.part.label,
                value: x.hours.done,
                needed: x.hours.needed,
                missed: x.hours.missed,
              }))}
            />
          </section>
          <section className={`${sky.card} ${sky.rise} ${h.card}`}>
            <div className={st.head}>
              <h2>{heading}</h2>
            </div>
            <table className={h.table}>
              <thead>
                <tr>
                  <th scope="col" className={h.subject}>
                    {whole ? "Year" : "Subject"}
                  </th>
                  <th scope="col" className={h.part}>
                    Part
                  </th>
                  <th scope="col">Needed</th>
                  <th scope="col" className={h.held}>
                    Held
                  </th>
                  <th scope="col">Done</th>
                  <th scope="col">Missed</th>
                  <th scope="col">Still to do</th>
                </tr>
              </thead>
              {whole
                ? own.byYear.map((x) => (
                    <Rows
                      key={x.yearNo}
                      title={yearTitle(x.yearNo)}
                      href={own.yearNos.includes(x.yearNo) ? `${path}?year=${x.yearNo}` : null}
                      notMarked={0}
                      lines={x.byPart.map((y) => ({
                        key: String(y.part.valueId),
                        label: y.part.label,
                        hours: y.hours,
                        reason: null,
                        missed: (
                          <Missed
                            hours={y.hours.missed}
                            title={`${yearTitle(x.yearNo)}, ${y.part.label}`}
                            items={missedOf((m) => m.yearNo === x.yearNo && m.componentId === y.part.valueId)}
                            withSubject
                            all={null}
                          />
                        ),
                      }))}
                    />
                  ))
                : own.subjects.map((x) => {
                    const href = subjectHref && own.enrollmentId && x.offeringId ? subjectHref(own.enrollmentId, x.offeringId) : null;
                    return (
                      <Rows
                        key={x.ccId}
                        title={x.title}
                        href={href}
                        notMarked={x.notMarked}
                        lines={x.parts.map((y) => {
                          const items = missedOf((m) => m.ccId === x.ccId && m.componentId === y.part.valueId);
                          return {
                            key: String(y.part.valueId),
                            label: y.part.label,
                            hours: y.hours,
                            reason: y.reason,
                            missed: (
                              <Missed
                                hours={y.hours.missed}
                                title={`${x.title}, ${y.part.label}`}
                                items={items}
                                withSubject={false}
                                // Hospital days are not among the classes.
                                all={items.some((m) => m.place === null) ? href : null}
                              />
                            ),
                          };
                        })}
                      />
                    );
                  })}
              <tfoot>
                <tr className={h.above}>
                  <th colSpan={6}>All</th>
                </tr>
                <tr>
                  <th scope="row" className={h.subject}>
                    All
                  </th>
                  <td className={h.part}>
                    <Before x={sum.total} reason={null} />
                  </td>
                  <Numbers
                    x={sum.total}
                    missed={
                      <Missed
                        hours={sum.total.missed}
                        title={whole ? "whole course" : yearTitle(yearNo)}
                        items={own.missed}
                        withSubject
                        all={null}
                      />
                    }
                  />
                </tr>
              </tfoot>
            </table>
            {own.without.length > 0 ? <p className={h.note}>No hours in the Curriculum yet: {own.without.join(", ")}</p> : null}
          </section>
        </>
      )}
    </>
  );
}
