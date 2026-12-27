"use client";

import { useState, useTransition } from "react";

import { previewPlanAction } from "@/app/(app)/fees/students/actions";
import s from "@/components/sky/sky.module.css";
import type { PlanOption, StudentPlanPreview } from "@/lib/give-fees";
import { rupees } from "@/lib/fees-overview-rules";

import f from "./fees.module.css";
import { planText } from "./plan-text";

/** How one student pays the year: choose, see the instalments, change the last dates. Sits in a KeepForm. */
export function PlanFields({ enrollmentId, plans, today }: { enrollmentId: number; plans: PlanOption[]; today: string }) {
  const [seen, setSeen] = useState<StudentPlanPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [pending, start] = useTransition();

  const choose = (planId: number) =>
    start(async () => {
      setError(null);
      setSeen(null);
      if (!planId) return;
      try {
        const r = await previewPlanAction(enrollmentId, planId);
        if ("error" in r) return setError(r.error);
        setSeen(r.plan);
        setDates(r.plan.rows.map((x) => x.due));
      } catch {
        setError("The ERP could not be reached. Check the internet and try again.");
      }
    });

  return (
    <div className={f.fields}>
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <div>
        <label className={s.label} htmlFor="planId">
          How the fees are paid
        </label>
        <select id="planId" name="planId" className={s.select} defaultValue="" onChange={(e) => choose(Number(e.target.value))}>
          <option value="">Choose</option>
          {plans.map((p) => (
            <option key={p.planId} value={p.planId}>
              {planText(p)}
            </option>
          ))}
        </select>
      </div>
      {pending ? <p>Working it out…</p> : null}
      {error ? (
        <p role="alert" className={`${s.banner} ${s.bannerError}`}>
          {error}
        </p>
      ) : null}
      {seen && !pending ? (
        <div className={f.dates}>
          {seen.rows.map((x, i) => (
            <DateLine
              key={i}
              no={i + 1}
              value={dates[i] ?? ""}
              today={today}
              late={x.amount > x.paid}
              onChange={(d) => setDates((old) => old.map((y, j) => (j === i ? d : y)))}
            >
              {rupees(x.amount)}
              {x.paid > 0 ? <small>{rupees(x.paid)} paid</small> : null}
            </DateLine>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** One instalment: its last date to change, and the amount beside it. */
export function DateLine({
  no,
  value,
  today,
  late,
  onChange,
  children,
}: {
  no: number;
  value: string;
  today: string;
  /** Still to pay, so a date that is over makes it overdue. */
  late: boolean;
  onChange: (date: string) => void;
  children: React.ReactNode;
}) {
  return (
    <>
      <input
        type="date"
        name="dueDate"
        aria-label={`Last date of instalment ${no}`}
        className={s.input}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <b>{children}</b>
      {late && value && value < today ? <small className={f.over}>This date is over, so it will be overdue at once.</small> : null}
    </>
  );
}
