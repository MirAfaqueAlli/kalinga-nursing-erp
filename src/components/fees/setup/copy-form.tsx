"use client";

import { useActionState, useState, useTransition } from "react";

import { copyFeesAction } from "@/app/(app)/fees/setup/actions";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import { yearLabel } from "@/lib/counter-rules";
import type { Course, SetFee } from "@/lib/fee-setup";
import { feeTotals, readFeeLines, WHO_PAYS } from "@/lib/fee-setup-rules";
import { rupees } from "@/lib/fees-overview-rules";

import f from "../fees.module.css";

/** Every fee of the old year side by side: a table for each course, a column for each year of study. */
export function CopyForm({ from, to, courses }: { from: number; to: { ayId: number; label: string }; courses: Array<{ course: Course; fees: SetFee[] }> }) {
  const [state, run] = useActionState(copyFeesAction, null);
  const [pending, start] = useTransition();
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(courses.flatMap((c) => c.fees.flatMap((x) => x.lines.map((l) => [`amount-${x.structureId}-${l.headId}`, String(l.amount)])))),
  );
  const [touched, setTouched] = useState(false);
  useLeaveWarning(touched && !pending, "The fees are not saved yet. Leave without saving?");
  const number = courses.reduce((n, c) => n + c.fees.length, 0);

  return (
    <form
      className={f.stack}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(() => run(data));
      }}
    >
      <input type="hidden" name="from" value={from} />
      <input type="hidden" name="to" value={to.ayId} />
      {courses.map(({ course, fees }) => {
        const types = [...new Map(fees.flatMap((x) => x.types.map((t) => [t.headId, t]))).values()].sort((a, b) => a.headId - b.headId);
        const totals = fees.map((x) => {
          const r = readFeeLines((name) => typed[name] ?? "", x.types, `${x.structureId}-`);
          return "lines" in r ? feeTotals(r.lines, x.types) : null;
        });
        return (
          <section key={course.programmeId} className={`${s.card} ${s.rise}`}>
            <div className={st.head}>
              <h2>{course.name}</h2>
            </div>
            <div className={f.grid}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Fee</th>
                    {fees.map((x) => (
                      <th key={x.structureId} scope="col">
                        {yearLabel(x.yearNo)}
                        <input type="hidden" name={`has-${x.structureId}`} value="1" />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {types.map((t) => (
                    <tr key={t.headId}>
                      <th scope="row">
                        {t.name}
                        {t.appliesTo !== "all" ? <small>{WHO_PAYS[t.appliesTo]} only</small> : null}
                      </th>
                      {fees.map((x) => {
                        const line = x.lines.find((l) => l.headId === t.headId);
                        const name = `amount-${x.structureId}-${t.headId}`;
                        return (
                          <td key={x.structureId}>
                            {line ? (
                              <>
                                <input
                                  name={name}
                                  aria-label={`${t.name}, ${yearLabel(x.yearNo)}`}
                                  inputMode="decimal"
                                  autoComplete="off"
                                  className={s.input}
                                  value={typed[name]}
                                  onChange={(e) => {
                                    setTouched(true);
                                    setTyped((old) => ({ ...old, [name]: e.target.value }));
                                  }}
                                />
                                <input type="hidden" name={`first-${x.structureId}-${t.headId}`} value={line.first ? "1" : ""} />
                              </>
                            ) : (
                              "–"
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {(["day", "hostel"] as const).map((k) => (
                    <tr key={k}>
                      <th scope="row">{k === "day" ? "Day student" : "Hostel student"}</th>
                      {totals.map((t, i) => (
                        <td key={fees[i].structureId}>{t ? rupees(t[k]) : "–"}</td>
                      ))}
                    </tr>
                  ))}
                </tfoot>
              </table>
            </div>
          </section>
        );
      })}
      {state?.error && !pending ? (
        <p role="alert" className={`${s.banner} ${s.bannerError}`}>
          {state.error}
        </p>
      ) : null}
      <div>
        <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending}>
          {pending ? "Saving…" : `Save ${number === 1 ? "this fee" : `these ${number} fees`} for ${to.label}`}
        </button>
      </div>
    </form>
  );
}
