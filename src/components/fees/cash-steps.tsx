"use client";

import { Landmark, LockKeyholeOpen, Undo2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";

import { addDepositAction, cancelDepositAction, closeDayAction, reopenDayAction, seenInBankAction } from "@/app/(app)/fees/day-close/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { DENOMINATIONS, differenceText } from "@/lib/day-close-rules";
import { rupees } from "@/lib/fees-overview-rules";

import f from "./fees.module.css";

const ghost = `${s.button} ${s.ghost}`;

/** The notes and coins in the drawer, against what should be there. */
export function CountCash({ userId, day, shouldBe }: { userId: number; day: string; shouldBe: number }) {
  const [state, run] = useActionState(closeDayAction, null);
  const [pending, startTransition] = useTransition();
  const [notes, setNotes] = useState<Record<number, string>>({});
  // What the last answer said about the count no longer holds once the count changes.
  const [changed, setChanged] = useState(false);
  const counted = DENOMINATIONS.reduce((n, d) => n + d * (Number(notes[d]) || 0), 0);
  const off = differenceText(Math.round((counted - shouldBe) * 100) / 100);
  const started = Object.values(notes).some((v) => v !== "");
  return (
    <form
      className={f.pad}
      // Not `action=`: React would empty the form after a refusal.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        setChanged(false);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="day" value={day} />
      <div className={f.notes}>
        {DENOMINATIONS.map((d) => (
          <label key={d}>
            <span>₹{d}</span>
            <input
              name={`n${d}`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={notes[d] ?? ""}
              onChange={(e) => {
                setNotes({ ...notes, [d]: e.target.value.replace(/\D/g, "") });
                setChanged(true);
              }}
              className={s.input}
              aria-label={`How many of ₹${d}`}
            />
          </label>
        ))}
      </div>
      <dl className={f.facts} style={{ margin: 0 }} aria-live="polite">
        <dt>There should be</dt>
        <dd>{rupees(shouldBe)}</dd>
        <dt>Counted</dt>
        <dd>{rupees(counted)}</dd>
        {started || shouldBe === 0 ? (
          <>
            <dt>Difference</dt>
            <dd className={off ? f.late : f.good}>{off ?? "None, it matches"}</dd>
          </>
        ) : null}
      </dl>
      {started && off ? (
        <div>
          <label className={s.label} htmlFor="count-reason">
            Why is it {off}?
          </label>
          <input id="count-reason" name="reason" className={s.input} autoComplete="off" maxLength={255} />
        </div>
      ) : null}
      {state?.error && !pending && !changed ? (
        <div className={`${s.banner} ${s.bannerError} ${f.message}`} role="alert">
          {state.error}
        </div>
      ) : null}
      <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
        {pending ? "Saving…" : "Close the day"}
      </button>
    </form>
  );
}

export function OpenAgain({ userId, day, name }: { userId: number; day: string; name: string }) {
  return (
    <SkyDialogButton label="Open again" title="Open this day again?" className={ghost} icon={<LockKeyholeOpen size={16} aria-hidden />}>
      <KeepForm action={reopenDayAction} submitLabel="Open again" pendingLabel="Saving…">
        <p>{name} has to count the cash once more. This count stays on the page.</p>
        <div className={f.fields}>
          <input type="hidden" name="userId" value={userId} />
          <input type="hidden" name="day" value={day} />
          <div>
            <label className={s.label} htmlFor="open-reason">
              Why?
            </label>
            <input id="open-reason" name="reason" className={s.input} autoComplete="off" maxLength={255} />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function PutInBank({ userId, name, inHand, today, from, small }: { userId: number; name: string | null; inHand: number; today: string; from?: string; small?: boolean }) {
  const id = `bank-${userId}`;
  return (
    <SkyDialogButton
      label="Put in bank"
      title={name ? `${name}'s cash put in the bank` : "Cash put in the bank"}
      className={small ? `${ghost} ${s.small}` : `${s.button} ${s.primary}`}
      icon={<Landmark size={small ? 14 : 16} aria-hidden />}
    >
      <KeepForm action={addDepositAction} submitLabel="Save" pendingLabel="Saving…">
        <p>In hand: {rupees(inHand)}</p>
        <div className={f.fields}>
          <input type="hidden" name="userId" value={userId} />
          <div>
            <label className={s.label} htmlFor={`${id}-amount`}>
              Amount (₹)
            </label>
            <input id={`${id}-amount`} name="amount" inputMode="decimal" className={s.input} autoComplete="off" maxLength={14} />
          </div>
          <div>
            <label className={s.label} htmlFor={`${id}-day`}>
              Day
            </label>
            <input id={`${id}-day`} type="date" name="day" defaultValue={today} min={from} max={today} className={s.input} />
          </div>
          <div>
            <label className={s.label} htmlFor={`${id}-slip`}>
              Number on the bank slip
            </label>
            <input id={`${id}-slip`} name="slipNo" className={s.input} autoComplete="off" maxLength={100} />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function TakeBackDeposit({ depositId, line }: { depositId: number; line: string }) {
  return (
    <SkyDialogButton label="Take back" title="Entered by mistake?" className={`${ghost} ${s.small}`} icon={<Undo2 size={14} aria-hidden />}>
      <KeepForm action={cancelDepositAction} submitLabel="Take back" pendingLabel="Saving…" cancelLabel="Keep it" danger>
        <p>{line}</p>
        <div className={f.fields}>
          <input type="hidden" name="depositId" value={depositId} />
          <div>
            <label className={s.label} htmlFor={`off-${depositId}`}>
              What was wrong?
            </label>
            <input id={`off-${depositId}`} name="reason" className={s.input} autoComplete="off" maxLength={255} />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** One tick: this payment was seen in the bank. Saves at once. */
export function SeenTick({ paymentId, seen, who, label }: { paymentId: number; seen: boolean; who: string | null; label: string }) {
  const [on, setOn] = useState(seen);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <>
      <label className={f.seen}>
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          aria-label={label}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            setError(null);
            startTransition(async () => {
              const r = await seenInBankAction(paymentId, next).catch(() => ({ error: "It could not be saved. Please try again." }));
              if (r?.error) {
                setOn(!next);
                setError(r.error);
              }
            });
          }}
        />
        <span>{on ? "Seen" : "Not yet"}</span>
      </label>
      {on && seen && who ? <small className={f.sub}>{who}</small> : null}
      {error ? (
        <small className={f.late} role="alert">
          {error}
        </small>
      ) : null}
    </>
  );
}
