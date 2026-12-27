import Link from "next/link";

import { PART_LABELS, type YearCell, type YearColumn } from "@/lib/attendance-year-rules";
import { pctText } from "@/lib/low-attendance-rules";

import g from "./register.module.css";

export type YearRow = {
  enrollmentId: number;
  name: string;
  number: string;
  regNo: string | null;
  href: string;
  cells: Array<YearCell & { href: string }>;
  overall: number | null;
  overallLow: boolean;
};

/** Students against theory and practical of every subject. Names, subjects and the overall % stay in view. */
export function YearTable({ caption, legend, columns, rows }: { caption: string; legend: string; columns: YearColumn[]; rows: YearRow[] }) {
  const subjects = columns.filter((c, i) => c.offeringId !== columns[i - 1]?.offeringId);
  const starts = new Set(subjects.map((c) => columns.indexOf(c)));
  const width = columns.length + 3;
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
            {subjects.map((c) => (
              <th
                key={c.offeringId}
                scope="colgroup"
                colSpan={columns.filter((x) => x.offeringId === c.offeringId).length}
                className={`${g.subject} ${c.open > 0 ? g.open : ""}`}
                title={c.open > 0 ? `${c.title}: ${c.open} ${c.open === 1 ? "class" : "classes"} not marked` : c.title}
              >
                <span>
                  {c.title}
                  {c.open > 0 ? " !" : ""}
                </span>
              </th>
            ))}
            <th scope="col" rowSpan={2} className={g.pct}>
              Overall
            </th>
          </tr>
          <tr>
            {columns.map((c, i) => (
              <th key={`${c.offeringId}-${c.part}`} scope="col" className={`${g.part} ${starts.has(i) ? g.start : ""}`}>
                {PART_LABELS[c.part]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.enrollmentId}>
              <th scope="row" className={g.who}>
                <Link href={x.href} title={x.name}>
                  {x.name}
                </Link>
                <small>{x.number}</small>
              </th>
              <td className={g.reg}>{x.regNo}</td>
              {x.cells.map((cell, i) => {
                const c = columns[i];
                const tone = cell.tone ? g[cell.tone] : "";
                return (
                  <td key={`${c.offeringId}-${c.part}`} className={`${tone} ${starts.has(i) ? g.start : ""}`}>
                    {cell.percentage === null ? (
                      "–"
                    ) : (
                      <Link
                        href={cell.href}
                        title={`${c.title}, ${c.part}: ${cell.attended} of ${cell.held} ${cell.held === 1 ? "class" : "classes"}`}
                        aria-label={`${x.name}, ${c.title}, ${c.part}: ${pctText(cell.percentage)}`}
                      >
                        {pctText(cell.percentage)}
                      </Link>
                    )}
                  </td>
                );
              })}
              <td className={`${g.sum} ${g.pct} ${x.overallLow ? g.low : ""}`}>{pctText(x.overall)}</td>
            </tr>
          ))}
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
