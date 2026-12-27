"use client";

import { useState } from "react";

import {
  defaultPlanAction,
  saveDueAction,
  saveFineAction,
  savePlanAction,
  saveTypeAction,
  stopFineAction,
  switchPlanAction,
  switchTypeAction,
} from "@/app/(app)/fees/setup/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import type { LateFineRule, Plan } from "@/lib/fee-set";
import type { PlanRow, TypeRow } from "@/lib/fee-setup";
import { readDueSettings, showInstalments, WHO_PAYS, type DueSettings } from "@/lib/fee-setup-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import f from "../fees.module.css";
import { planText } from "../plan-text";

const small = `${s.button} ${s.ghost} ${s.small}`;

export function TypeButton({ type }: { type?: TypeRow }) {
  const id = type?.headId ?? "new";
  return (
    <SkyDialogButton label={type ? "Change" : "Add a fee type"} title={type ? `Change ${type.name}` : "Add a fee type"} className={type ? small : `${s.button} ${s.primary}`}>
      <KeepForm action={saveTypeAction} submitLabel="Save" pendingLabel="Saving…">
        {type ? <input type="hidden" name="headId" value={type.headId} /> : null}
        <div className={f.fields}>
          <div>
            <label className={s.label} htmlFor={`name-${id}`}>
              Name
            </label>
            <input id={`name-${id}`} name="name" autoComplete="off" maxLength={100} className={s.input} defaultValue={type?.name} />
          </div>
          <div>
            <label className={s.label} htmlFor={`who-${id}`}>
              Who pays it
            </label>
            {type?.billed ? <input type="hidden" name="who" value={type.appliesTo} /> : null}
            <select id={`who-${id}`} name={type?.billed ? undefined : "who"} disabled={type?.billed} className={s.select} defaultValue={type?.appliesTo ?? "all"}>
              {Object.entries(WHO_PAYS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {type?.billed ? <p className={f.hint}>It is on bills already, so this can&rsquo;t change.</p> : null}
          </div>
          <label className={s.check}>
            <input type="checkbox" name="back" value="1" defaultChecked={type?.back} />
            Given back when the student leaves
          </label>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** Switches a fee type or a way of paying off (asks first) or on again. */
export function SwitchButton({ kind, id, name, on }: { kind: "type" | "plan"; id: number; name: string; on: boolean }) {
  return (
    <SkyDialogButton label={on ? "Switch off" : "Switch on"} title={`${on ? "Switch off" : "Switch on"} ${name}?`} className={small}>
      <KeepForm action={kind === "type" ? switchTypeAction : switchPlanAction} submitLabel={on ? "Switch off" : "Switch on"} pendingLabel="Saving…">
        <input type="hidden" name={kind === "type" ? "headId" : "planId"} value={id} />
        <input type="hidden" name="on" value={on ? "" : "1"} />
        <p>{on ? "It can't be chosen any more. Bills that have it stay as they are." : "It can be chosen again."}</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function PlanButton({ plan }: { plan?: PlanRow }) {
  const id = plan?.planId ?? "new";
  const [count, setCount] = useState(plan ? String(plan.count) : "");
  const fixed = (plan?.students ?? 0) > 0;
  return (
    <SkyDialogButton label={plan ? "Change" : "Add a way to pay"} title={plan ? `Change ${plan.name}` : "Add a way to pay"} className={small}>
      <KeepForm action={savePlanAction} submitLabel="Save" pendingLabel="Saving…">
        {plan ? <input type="hidden" name="planId" value={plan.planId} /> : null}
        <div className={f.fields}>
          <div>
            <label className={s.label} htmlFor={`plan-${id}`}>
              Name
            </label>
            <input id={`plan-${id}`} name="name" autoComplete="off" maxLength={100} className={s.input} defaultValue={plan?.name} />
          </div>
          <div className={f.two}>
            <div>
              <label className={s.label} htmlFor={`count-${id}`}>
                Instalments
              </label>
              <input id={`count-${id}`} name="count" inputMode="numeric" autoComplete="off" readOnly={fixed} className={s.input} value={count} onChange={(e) => setCount(e.target.value)} />
            </div>
            {count.trim() === "1" ? null : (
              <div>
                <label className={s.label} htmlFor={`months-${id}`}>
                  Months between two
                </label>
                <input id={`months-${id}`} name="months" inputMode="numeric" autoComplete="off" readOnly={fixed} className={s.input} defaultValue={plan && plan.count > 1 ? plan.months : ""} />
              </div>
            )}
          </div>
          {fixed ? <p className={f.hint}>Students pay this way already, so only the name can change.</p> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** Which way of paying students get by themselves. */
export function DefaultPlanButton({ plans, now }: { plans: PlanRow[]; now: number }) {
  return (
    <SkyDialogButton label="Choose for new students" title="How new students pay" className={small}>
      <KeepForm action={defaultPlanAction} submitLabel="Save" pendingLabel="Saving…">
        <div className={f.fields}>
          <select name="planId" aria-label="How new students pay" className={s.select} defaultValue={now}>
            {plans.map((p) => (
              <option key={p.planId} value={p.planId}>
                {planText(p)}
              </option>
            ))}
          </select>
          <p className={f.hint}>They get it when they are admitted or go up a year. Bills given already stay as they are.</p>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

const EXAMPLE = { lines: [{ headId: 1, amount: 12000, first: false }], types: [{ headId: 1, name: "", appliesTo: "all" as const }], hostel: false };

export function DueButton({ due, plan, year, today }: { due: DueSettings; plan: Plan | null; year: { startDate: string | null; endDate: string | null } | null; today: string }) {
  const [days, setDays] = useState(String(due.rule.offsetDays));
  const [from, setFrom] = useState<string>(due.rule.mode);
  const [day, setDay] = useState(String(due.day));
  const read = readDueSettings({ days, from, day });
  const dates = plan && year && !("error" in read) ? showInstalments({ ...EXAMPLE, plan, due: read, year, today }).map((x) => x.due) : [];
  return (
    <SkyDialogButton label="Change" title="Last dates" className={small}>
      <KeepForm action={saveDueAction} submitLabel="Save" pendingLabel="Saving…">
        <div className={f.fields}>
          <div className={f.two}>
            <div>
              <label className={s.label} htmlFor="due-days">
                First instalment, days
              </label>
              <input id="due-days" name="days" inputMode="numeric" autoComplete="off" className={s.input} value={days} onChange={(e) => setDays(e.target.value)} />
            </div>
            <div>
              <label className={s.label} htmlFor="due-from">
                Counted from
              </label>
              <select id="due-from" name="from" className={s.select} value={from} onChange={(e) => setFrom(e.target.value)}>
                <option value="admission_plus_days">The day the bill is given</option>
                <option value="academic_year_start">The start of the academic year</option>
              </select>
            </div>
          </div>
          <div>
            <label className={s.label} htmlFor="due-day">
              The next ones, day of the month
            </label>
            <input id="due-day" name="day" inputMode="numeric" autoComplete="off" className={s.input} value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          {dates.length > 0 ? <p className={f.hint}>A bill given today: {dates.map(formatIndiaDate).join(", ")}</p> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function FineButton({ rule }: { rule: LateFineRule | null }) {
  return (
    <SkyDialogButton label={rule ? "Change" : "Enter the rule"} title="Late fine" className={rule ? small : `${s.button} ${s.primary} ${s.small}`}>
      <KeepForm action={saveFineAction} submitLabel="Save" pendingLabel="Saving…">
        <div className={f.fields}>
          <div>
            <label className={s.label} htmlFor="fine-after">
              Days without a fine after the last date
            </label>
            <input id="fine-after" name="after" inputMode="numeric" autoComplete="off" className={s.input} defaultValue={rule?.afterDays} />
          </div>
          <div className={f.two}>
            <div>
              <label className={s.label} htmlFor="fine-day">
                Then each day, ₹
              </label>
              <input id="fine-day" name="perDay" inputMode="decimal" autoComplete="off" className={s.input} defaultValue={rule?.perDay} />
            </div>
            <div>
              <label className={s.label} htmlFor="fine-most">
                At most, ₹
              </label>
              <input id="fine-most" name="most" inputMode="decimal" autoComplete="off" className={s.input} defaultValue={rule?.most} />
            </div>
          </div>
          <p className={f.hint}>For each instalment. No day before today is fined.</p>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function StopFineButton() {
  return (
    <SkyDialogButton label="Switch off" title="Switch off the late fine?" className={small}>
      <KeepForm action={stopFineAction} submitLabel="Switch off" pendingLabel="Saving…" danger>
        <p>No more fines are added. Fines on the bills already stay.</p>
      </KeepForm>
    </SkyDialogButton>
  );
}
