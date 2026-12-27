"use client";

import { useActionState, useState, useTransition } from "react";

import { giveFeesAction } from "@/app/(app)/fees/students/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import type { GiveStudent, PlanPreview } from "@/lib/give-fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import f from "./fees.module.css";
import { DateLine } from "./plan-fields";

/** The fees of one batch: the last dates to change, everybody ticked, a look, then Save. */
export function GiveForm({
  group,
  title,
  planId,
  students,
  preview,
  today,
}: {
  group: string;
  title: string;
  planId: number;
  students: GiveStudent[];
  preview: PlanPreview;
  today: string;
}) {
  const [state, run] = useActionState(giveFeesAction, null);
  const [pending, start] = useTransition();
  const [dates, setDates] = useState(preview.dates);
  const [out, setOut] = useState<ReadonlySet<number>>(new Set());
  const [asking, setAsking] = useState(false);
  const changed = out.size > 0 || dates.join() !== preview.dates.join();
  useLeaveWarning(changed && !pending, "The fees are not given yet. Leave without saving?");

  const can = students.filter((x) => x.structureId);
  const chosen = can.filter((x) => !out.has(x.enrollmentId));
  const sum = Math.round(chosen.reduce((n, x) => n + x.total, 0) * 100) / 100;
  const amounts = [...new Set(chosen.map((x) => x.total))];
  const several = preview.amounts.length > 1;
  const flip = (id: number) =>
    setOut((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <form
      className={f.counter}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (!asking) return setAsking(true);
        start(() => run(data));
      }}
    >
      <input type="hidden" name="group" value={group} />
      <input type="hidden" name="planId" value={planId} />
      <section className={`${s.card} ${s.rise}`}>
        <div className={st.head}>
          <h2>Instalments</h2>
        </div>
        <div className={f.pad}>
          <div className={f.dates}>
            {preview.dates.map((_, i) => (
              <DateLine
                key={i}
                no={i + 1}
                value={dates[i]}
                today={today}
                late
                onChange={(d) => setDates((old) => old.map((y, j) => (j === i ? d : y)))}
              >
                {preview.amounts.map((x, j) => (
                  <span key={j}>
                    {rupees(x.each[i])}
                    {several ? (
                      <small>
                        {x.students} {x.students === 1 ? "student" : "students"}
                      </small>
                    ) : null}
                  </span>
                ))}
              </DateLine>
            ))}
          </div>
        </div>
      </section>

      <section className={`${s.card} ${s.rise}`}>
        <div className={st.head}>
          <h2>
            {chosen.length} of {students.length} {students.length === 1 ? "student" : "students"}
          </h2>
          <label className={s.check}>
            <input
              type="checkbox"
              checked={chosen.length === can.length}
              onChange={(e) => setOut(e.target.checked ? new Set() : new Set(can.map((x) => x.enrollmentId)))}
            />
            All
          </label>
        </div>
        <ul className={f.names}>
          {students.map((x) => (
            <li key={x.enrollmentId}>
              <label className={s.check}>
                <input
                  type="checkbox"
                  name="student"
                  value={x.enrollmentId}
                  disabled={!x.structureId}
                  checked={Boolean(x.structureId) && !out.has(x.enrollmentId)}
                  onChange={() => flip(x.enrollmentId)}
                />
                <span>
                  {x.name} <small>{x.numberText}</small>
                </span>
                <small>{x.structureId ? rupees(x.total) : "No fee set"}</small>
              </label>
            </li>
          ))}
        </ul>
        <div className={f.pages}>
          <b>{rupees(sum)}</b>
          <button type="submit" className={`${s.button} ${s.primary}`} disabled={chosen.length === 0 || pending}>
            Give the fees
          </button>
        </div>
      </section>

      {asking ? (
        <SkyDialog title={`Give the fees to ${chosen.length} ${chosen.length === 1 ? "student" : "students"}?`} onClose={() => setAsking(false)}>
          <p>{title}</p>
          <dl className={f.facts}>
            <dt>Each student</dt>
            <dd>{amounts.length === 1 ? rupees(amounts[0]) : `${rupees(Math.min(...amounts))} to ${rupees(Math.max(...amounts))}`}</dd>
            <dt>Together</dt>
            <dd>{rupees(sum)}</dd>
            <dt>{dates.length === 1 ? "Last date" : "Last dates"}</dt>
            <dd>
              {dates.map((d, i) => (
                <span key={i}>{d ? formatIndiaDate(d) : "Not chosen"}</span>
              ))}
            </dd>
          </dl>
          {state?.error && !pending ? (
            <p role="alert" className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 16 }}>
              {state.error}
            </p>
          ) : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending} onClick={() => setAsking(false)}>
              Change
            </button>
            <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending}>
              {pending ? "Saving…" : "Give the fees"}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </form>
  );
}
