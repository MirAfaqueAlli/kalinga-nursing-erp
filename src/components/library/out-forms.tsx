"use client";

import { ScrollText } from "lucide-react";
import { useId } from "react";

import { putOnFeesAction, saveFineRulesAction, takeOffAction, takeOffFeesAction } from "@/app/(app)/library/overdue/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";

import d from "./desk.module.css";

const ghost = `${s.button} ${s.ghost}`;
const small = `${ghost} ${s.small}`;

/** Who, for which book and how much: the line under a window's heading. */
type Amount = { fineId: number; about: string };

export function PutOnFees({ fineId, about }: Amount) {
  return (
    <SkyDialogButton label="Put on the fees" title="Put it on the student's fees?" className={small}>
      <KeepForm action={putOnFeesAction} submitLabel="Put on the fees" pendingLabel="Saving…">
        <input type="hidden" name="fineId" value={fineId} />
        <p>{about}</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** `billed`: it is on the fees already, so it comes off the bill as well. */
export function TakeOff({ fineId, about, billed = false }: Amount & { billed?: boolean }) {
  const id = useId();
  return (
    <SkyDialogButton label={billed ? "Take off the fees" : "Take off"} title={billed ? "Take it off the student's fees?" : "Take this amount off?"} className={small}>
      <KeepForm action={billed ? takeOffFeesAction : takeOffAction} submitLabel="Take off" pendingLabel="Saving…" danger>
        <input type="hidden" name="fineId" value={fineId} />
        <div className={d.form}>
          <p>
            {about}. {billed ? "If it was paid already, the money counts for the other fees, or waits in Refunds." : "Nothing has to be paid then."}
          </p>
          <div>
            <label className={s.label} htmlFor={id}>
              Reason
            </label>
            <input id={id} name="reason" required minLength={3} maxLength={255} autoComplete="off" className={s.input} />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export type FineRules = { perDay: number; graceDays: number; most: number; longMonths: number };

function Num({ label, note, name, value, ...box }: { label: string; note?: string; name: string; value: number; min: number; max: number; step?: string }) {
  const id = useId();
  return (
    <div>
      <label className={s.label} htmlFor={id}>
        {label} {note ? <span className={s.optional}>({note})</span> : null}
      </label>
      <input id={id} name={name} type="number" required defaultValue={value} className={s.input} {...box} />
    </div>
  );
}

export function FineRulesWindow({ rules, noDays }: { rules: FineRules; noDays: boolean }) {
  return (
    <SkyDialogButton label="Rules" icon={<ScrollText size={15} aria-hidden />} title="Late fine and long loans" className={ghost}>
      <KeepForm action={saveFineRulesAction} submitLabel="Save" pendingLabel="Saving…">
        <div className={d.form}>
          <Num label="Late fine for a day (₹)" note="0: no late fine" name="library.fine_per_day" value={rules.perDay} min={0} max={10000} step="0.01" />
          <Num label="Days after the due date without a fine" name="library.fine_grace_days" value={rules.graceDays} min={0} max={60} />
          <Num label="Most for one book (₹)" note="0: no limit" name="library.max_fine_per_book" value={rules.most} min={0} max={1000000} step="0.01" />
          <Num label="Out for long after (months)" note="books without a due date" name="library.long_out_months" value={rules.longMonths} min={1} max={36} />
          {noDays ? <p className={s.hint}>Books have no due date now, so nothing is late. The number of days is set under Issue &amp; Return, Rules.</p> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
