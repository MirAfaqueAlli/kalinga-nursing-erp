"use client";

import { Fragment, useActionState, useState, useTransition } from "react";

import { saveFeeAction } from "@/app/(app)/fees/setup/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import type { Plan } from "@/lib/fee-set";
import {
  billChange,
  feeTotals,
  readFeeLines,
  sameFee,
  showInstalments,
  WHO_PAYS,
  type DueSettings,
  type FeeBill,
  type FeeLine,
  type FeeType,
} from "@/lib/fee-setup-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import f from "../fees.module.css";
import { planText } from "../plan-text";

type Typed = Record<number, { amount: string; first: boolean }>;
const people = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

/** The amounts of a year, what a student would pay when, and who a change is for. */
export function FeeForm({
  slot,
  lines,
  types,
  bills,
  plans,
  defaultPlanId,
  due,
  year,
  today,
  canSave,
}: {
  slot: Record<string, number>;
  lines: FeeLine[];
  types: Array<FeeType & { back: boolean }>;
  bills: FeeBill[];
  plans: Plan[];
  defaultPlanId: number | null;
  due: DueSettings;
  year: { startDate: string | null; endDate: string | null };
  today: string;
  canSave: boolean;
}) {
  const [state, run] = useActionState(saveFeeAction, null);
  const [pending, start] = useTransition();
  const [typed, setTyped] = useState<Typed>(() =>
    Object.fromEntries(
      types.map((t) => {
        const l = lines.find((x) => x.headId === t.headId);
        return [t.headId, { amount: l ? String(l.amount) : "", first: l?.first ?? false }];
      }),
    ),
  );
  const [planId, setPlanId] = useState(defaultPlanId ?? plans[0]?.planId ?? 0);
  const [asking, setAsking] = useState(false);
  const [who, setWho] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);

  const read = readFeeLines((name) => {
    const [what, id] = name.split("-");
    const t = typed[Number(id)];
    return what === "amount" ? (t?.amount ?? "") : t?.first ? "1" : "";
  }, types);
  const now = "lines" in read ? read.lines : [];
  const totals = feeTotals(now, types);
  const changed = "error" in read ? types.some((t) => typed[t.headId].amount !== "") || lines.length > 0 : !sameFee(now, lines);
  useLeaveWarning(canSave && changed && !pending && !asking, "The amounts are not saved yet. Leave without saving?");

  const set = (headId: number, next: Partial<Typed[number]>) => {
    setWrong(null);
    setTyped((old) => ({ ...old, [headId]: { ...old[headId], ...next } }));
  };
  const plan = plans.find((p) => p.planId === planId);
  const shown = canSave ? types : types.filter((t) => lines.some((l) => l.headId === t.headId));
  const differ = totals.day !== totals.hostel;
  const change = billChange(bills, totals);
  const instalments = (hostel: boolean) => (plan && now.length > 0 ? showInstalments({ lines: now, types, hostel, plan, due, year, today }) : []);
  const [day, hostel] = [instalments(false), instalments(true)];
  const error = wrong ?? (!pending ? state?.error : null);

  return (
    <form
      className={f.counter}
      onSubmit={(e) => {
        e.preventDefault();
        if ("error" in read) return setWrong(read.error);
        setWrong(null);
        if (bills.length > 0 && !asking) return setAsking(true);
        const data = new FormData(e.currentTarget);
        start(() => run(data));
      }}
    >
      {Object.entries(slot).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <section className={`${s.card} ${s.rise}`}>
        <div className={st.head}>
          <h2>Amounts for the whole year</h2>
        </div>
        <ul className={f.amounts}>
          {shown.map((t) => (
            <li key={t.headId}>
              <label htmlFor={`amount-${t.headId}`}>
                {t.name}
                {t.appliesTo !== "all" || t.back ? <small>{[t.appliesTo !== "all" ? `${WHO_PAYS[t.appliesTo]} only` : null, t.back ? "Given back" : null].filter(Boolean).join(", ")}</small> : null}
              </label>
              {canSave ? (
                <>
                  <input
                    id={`amount-${t.headId}`}
                    name={`amount-${t.headId}`}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="₹"
                    className={s.input}
                    value={typed[t.headId].amount}
                    onChange={(e) => set(t.headId, { amount: e.target.value })}
                  />
                  {typed[t.headId].amount.trim() ? (
                    <select
                      name={`first-${t.headId}`}
                      aria-label={`When ${t.name} is paid`}
                      className={s.select}
                      value={typed[t.headId].first ? "1" : ""}
                      onChange={(e) => set(t.headId, { first: e.target.value === "1" })}
                    >
                      <option value="">In instalments</option>
                      <option value="1">All with the first</option>
                    </select>
                  ) : null}
                </>
              ) : (
                <>
                  <b>{rupees(Number(typed[t.headId].amount))}</b>
                  <span>{typed[t.headId].first ? "All with the first instalment" : "In instalments"}</span>
                </>
              )}
            </li>
          ))}
        </ul>
        <dl className={f.feeTotals}>
          <div>
            <dt>Day student</dt>
            <dd>{rupees(totals.day)}</dd>
          </div>
          <div>
            <dt>Hostel student</dt>
            <dd>{rupees(totals.hostel)}</dd>
          </div>
        </dl>
        {canSave ? (
          <div className={f.saveRow}>
            {error && !asking ? (
              <p role="alert" className={`${s.banner} ${s.bannerError}`}>
                {error}
              </p>
            ) : null}
            <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending || !changed}>
              {pending && !asking ? "Saving…" : "Save"}
            </button>
          </div>
        ) : null}
      </section>

      <section className={`${s.card} ${s.rise}`}>
        <div className={st.head}>
          <h2>Instalments</h2>
        </div>
        <div className={f.pad}>
          <select aria-label="How it is paid" className={s.select} value={planId} onChange={(e) => setPlanId(Number(e.target.value))}>
            {plans.map((p) => (
              <option key={p.planId} value={p.planId}>
                {planText(p)}
              </option>
            ))}
          </select>
          {day.length === 0 ? (
            <p className={f.quiet}>They show here when the amounts are entered.</p>
          ) : (
            <table className={f.small}>
              <thead>
                <tr>
                  <th scope="col">Last date</th>
                  <th scope="col">{differ ? "Day student" : "Amount"}</th>
                  {differ ? <th scope="col">Hostel student</th> : null}
                </tr>
              </thead>
              <tbody>
                {day.map((d, i) => (
                  <tr key={d.due}>
                    <td>{formatIndiaDate(d.due)}</td>
                    <td>{rupees(d.amount)}</td>
                    {differ ? <td>{rupees(hostel[i].amount)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className={f.quiet}>{year.startDate && year.startDate > today ? "If the bill is given on the first day of the year." : "If the bill is given today."}</p>
        </div>
      </section>

      {asking ? (
        <SkyDialog title="Who gets the new amounts?" onClose={() => setAsking(false)}>
          <div className={f.choices}>
            <label className={s.check}>
              <input type="radio" name="who" value="new" checked={who === "new"} onChange={() => setWho("new")} />
              <span>
                Only new students
                <small>{bills.length === 1 ? "1 student keeps the old amounts" : `${bills.length} students keep the old amounts`}</small>
              </span>
            </label>
            <label className={s.check}>
              <input type="radio" name="who" value="all" checked={who === "all"} onChange={() => setWho("all")} />
              <span>
                Everybody
                <small>The bills of {people(bills.length)} change too</small>
              </span>
            </label>
          </div>
          {who === "all" ? (
            <>
              <dl className={f.facts}>
                {change.groups.map((g) => (
                  <Fragment key={g.label}>
                    <dt>
                      {g.label} ({g.students})
                    </dt>
                    <dd>
                      {g.from === g.to ? rupees(g.from) : `${rupees(g.from)} to ${rupees(g.to)}`} → {rupees(g.next)}
                    </dd>
                  </Fragment>
                ))}
              </dl>
              {change.over > 0 ? (
                <p className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 14 }}>
                  {people(change.over)} already paid more than this. The rest is to be given back.
                </p>
              ) : null}
            </>
          ) : null}
          {error ? (
            <p role="alert" className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 14 }}>
              {error}
            </p>
          ) : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending} onClick={() => setAsking(false)}>
              Back
            </button>
            <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending || !who}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </form>
  );
}
