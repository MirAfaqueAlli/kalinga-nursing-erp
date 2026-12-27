import Link from "next/link";

import { ordinalYear } from "@/lib/batch-rules";
import { donePct, hoursText, type BatchSubject } from "@/lib/hours-sheet-rules";

import h from "./hours.module.css";
import { Track } from "./part-bars";

type Sum = { needed: number; held: number; extra: number; left: number };

function Numbers({ x, yearPassed }: { x: Sum; yearPassed: number | null }) {
  const pct = donePct(x);
  return (
    <>
      <td>{hoursText(x.needed)}</td>
      <td>
        {hoursText(x.held)}
        {x.extra > 0 ? <small className={h.extra}>+{hoursText(x.extra)} extra</small> : null}
      </td>
      <td>{hoursText(x.left)}</td>
      <td className={h.share}>
        {pct === null ? (
          "–"
        ) : (
          <div>
            <Track pct={pct} some={x.held > 0} yearPassed={yearPassed} />
            <b>{pct}%</b>
          </div>
        )}
      </td>
    </>
  );
}

/** Every subject of a batch: hours needed, held so far and not held yet. */
export function SubjectHoursTable({
  subjects,
  total,
  yearPassed,
  notMarked,
  showYear,
  href,
}: {
  subjects: readonly BatchSubject[];
  total: Sum;
  yearPassed: number | null;
  /** Classes without attendance, by subject. */
  notMarked: ReadonlyMap<number, number>;
  /** For the whole course. */
  showYear: boolean;
  /** The students in this subject. */
  href: (ccId: number) => string;
}) {
  return (
    <table className={`${h.table} ${h.bySubject}`}>
      <thead>
        <tr>
          <th scope="col" className={h.subject}>
            Subject
          </th>
          <th scope="col" className={h.part}>
            Part
          </th>
          <th scope="col">Needed</th>
          <th scope="col">Held so far</th>
          <th scope="col">Not held yet</th>
          <th scope="col" className={h.share}>
            Held %
          </th>
        </tr>
      </thead>
      {subjects.map((x) => {
        const open = notMarked.get(x.ccId) ?? 0;
        const name = (
          <>
            <Link href={href(x.ccId)}>{x.title}</Link>
            {showYear ? <small>{ordinalYear(x.yearNo).replace("year", "Year")}</small> : null}
            {open > 0 ? (
              <small className={h.wait}>
                {open} {open === 1 ? "class" : "classes"} not marked
              </small>
            ) : null}
          </>
        );
        return (
          <tbody key={x.ccId}>
            <tr className={h.above}>
              <th colSpan={6}>{name}</th>
            </tr>
            {x.parts.map((y, i) => (
              <tr key={y.part.valueId}>
                {i === 0 ? (
                  <th scope="rowgroup" rowSpan={x.parts.length} className={h.subject}>
                    {name}
                  </th>
                ) : null}
                <td className={h.part}>{y.part.label}</td>
                <Numbers x={y} yearPassed={yearPassed} />
              </tr>
            ))}
          </tbody>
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
          <td className={h.part} />
          <Numbers x={total} yearPassed={yearPassed} />
        </tr>
      </tfoot>
    </table>
  );
}
