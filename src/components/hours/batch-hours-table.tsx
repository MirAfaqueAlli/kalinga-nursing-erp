import Link from "next/link";

import g from "@/components/attendance/register.module.css";
import { donePct, hoursText, NO_HOURS, partOf, type SheetPart, type SheetStudent } from "@/lib/hours-sheet-rules";

import h from "./hours.module.css";

export type BatchHoursRow = SheetStudent & { href: string };

/** Students against theory, practical and clinical: done and missed. Names and the % stay in view. */
export function BatchHoursTable({
  caption,
  legend,
  parts,
  rows,
}: {
  caption: string;
  legend: string;
  parts: readonly SheetPart[];
  rows: readonly BatchHoursRow[];
}) {
  const width = parts.length * 2 + 6;
  const all = parts.reduce((n, x) => ({ needed: n.needed + x.needed, held: n.held + x.held }), { needed: 0, held: 0 });
  const two = (key: string, x = NO_HOURS) => [
    <td key={`${key}-done`} className={g.start}>
      {hoursText(x.done)}
      {x.extra > 0 ? <small className={h.extra}>+{hoursText(x.extra)} extra</small> : null}
    </td>,
    <td key={`${key}-missed`} className={x.missed > 0 ? g.absent : undefined}>
      {x.missed > 0 ? hoursText(x.missed) : "–"}
    </td>,
  ];
  const head = (label: string, x: { needed: number; held: number }) => (
    <span className={h.partHead}>
      {label}
      <small>
        {hoursText(x.held)} held of {hoursText(x.needed)} h
      </small>
    </span>
  );
  return (
    <div className={g.box}>
      <table className={`${g.register} ${g.year}`}>
        <thead>
          <tr className={g.onPaper}>
            <th colSpan={width} className={g.caption}>
              {caption}
            </th>
          </tr>
          <tr>
            <th scope="col" rowSpan={2} className={g.who}>
              Student
            </th>
            <th scope="col" rowSpan={2} className={g.reg}>
              Registration no.
            </th>
            {parts.map((x) => (
              <th key={x.valueId} scope="colgroup" colSpan={2} className={g.subject}>
                {head(x.label, x)}
              </th>
            ))}
            <th scope="colgroup" colSpan={3} className={g.subject}>
              {head("All", all)}
            </th>
            <th scope="col" rowSpan={2} className={g.pct}>
              Done %
            </th>
          </tr>
          <tr>
            {parts.flatMap((x) => [
              <th key={`${x.valueId}-done`} scope="col" className={`${g.part} ${g.start}`}>
                Done
              </th>,
              <th key={`${x.valueId}-missed`} scope="col" className={g.part}>
                Missed
              </th>,
            ])}
            <th scope="col" className={`${g.part} ${g.start}`}>
              Done
            </th>
            <th scope="col" className={g.part}>
              Missed
            </th>
            <th scope="col" className={g.part}>
              Still to do
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => {
            const pct = donePct(x.total);
            return (
              <tr key={x.studentId}>
                <th scope="row" className={g.who}>
                  <Link href={x.href} title={x.name}>
                    {x.name}
                  </Link>
                  <small>{x.rollNo ?? x.admissionNo}</small>
                </th>
                <td className={g.reg}>{x.regNo}</td>
                {parts.flatMap((p) => two(String(p.valueId), partOf(x, p.valueId)))}
                {two("all", x.total)}
                <td>{hoursText(x.total.left)}</td>
                <td className={`${g.sum} ${g.pct}`}>{pct === null ? "–" : `${pct}%`}</td>
              </tr>
            );
          })}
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
  );
}
