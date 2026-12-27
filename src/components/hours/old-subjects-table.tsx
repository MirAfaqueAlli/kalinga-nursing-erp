import Link from "next/link";

import { hoursText } from "@/lib/hours-sheet-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { enteredFor, enteredFrom, type OldStudent, type OldSubject } from "@/lib/old-hours-rules";

import h from "./hours.module.css";

/** The subjects of a year: which ones have their old hours, and which are still to be typed. */
export function OldSubjectsTable({
  subjects,
  students,
  href,
}: {
  subjects: readonly OldSubject[];
  students: readonly OldStudent[];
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
          <th scope="col">Old hours</th>
        </tr>
      </thead>
      {subjects.map((x) => {
        const from = enteredFrom(x, students)[0];
        const name = (
          <>
            <Link href={href(x.ccId)}>{x.title}</Link>
            {from ? <small>{[from.reason, from.by, from.on && formatIndiaDate(from.on)].filter(Boolean).join(" · ")}</small> : null}
          </>
        );
        return (
          <tbody key={x.ccId}>
            <tr className={h.above}>
              <th colSpan={4}>{name}</th>
            </tr>
            {x.parts.map((p, i) => {
              const n = enteredFor(students, x.ccId, p.componentId);
              return (
                <tr key={p.componentId}>
                  {i === 0 ? (
                    <th scope="rowgroup" rowSpan={x.parts.length} className={h.subject}>
                      {name}
                    </th>
                  ) : null}
                  <td className={h.part}>{p.label}</td>
                  <td>{hoursText(p.needed)}</td>
                  <td>
                    {n === 0 ? (
                      <span className={h.notYet}>Not entered yet</span>
                    ) : (
                      <span className={n < students.length ? h.someYet : h.allThere}>
                        {n} of {students.length} students
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        );
      })}
    </table>
  );
}
