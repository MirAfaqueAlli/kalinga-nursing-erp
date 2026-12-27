"use client";

import { useState } from "react";

import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";

import t from "./attendance.module.css";

type State = { error: string } | null;

/** Which classes of a batch were not held on a day, and why. */
export function NotHeldForm({
  action,
  date,
  all,
  classes,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  date: string;
  /** Come back to "All classes". */
  all: boolean;
  classes: Array<{ slotId: number; label: string }>;
}) {
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set(classes.length === 1 ? [classes[0].slotId] : []));
  const whole = chosen.size === classes.length;
  return (
    <KeepForm action={action} className={r.dialogForm} submitLabel="Save" pendingLabel="Saving…">
      <div className={t.ticks}>
        {classes.length > 1 ? (
          <label className={s.check}>
            <input
              type="checkbox"
              checked={whole}
              onChange={() => setChosen(new Set(whole ? [] : classes.map((x) => x.slotId)))}
            />
            <strong>All of them</strong>
          </label>
        ) : null}
        {classes.map((x) => (
          <label key={x.slotId} className={s.check}>
            <input
              type="checkbox"
              name="slotId"
              value={x.slotId}
              checked={chosen.has(x.slotId)}
              onChange={(e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(x.slotId);
                else next.delete(x.slotId);
                setChosen(next);
              }}
            />
            <span>{x.label}</span>
          </label>
        ))}
      </div>
      <div className={r.field}>
        <label className={s.label} htmlFor={`not-held-${classes[0].slotId}`}>
          Reason
        </label>
        <input id={`not-held-${classes[0].slotId}`} name="reason" required minLength={3} maxLength={200} className={s.input} />
      </div>
      <input type="hidden" name="date" value={date} />
      {all ? <input type="hidden" name="view" value="all" /> : null}
    </KeepForm>
  );
}
