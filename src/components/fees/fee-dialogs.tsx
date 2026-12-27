import { X } from "lucide-react";
import type { ReactNode } from "react";

import {
  addChargeAction,
  askCreditAction,
  askRefundAction,
  removeChargeAction,
  returnDepositAction,
  savePlanAction,
} from "@/app/(app)/fees/students/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { sky } from "@/components/sky/kit";
import type { PlanOption } from "@/lib/give-fees";
import { rupees } from "@/lib/fees-overview-rules";

import f from "./fees.module.css";
import { PlanFields } from "./plan-fields";

const small = `${sky.button} ${sky.ghost} ${sky.small}`;

function Field({ name, label, children, optional }: { name: string; label: string; children: ReactNode; optional?: boolean }) {
  return (
    <div>
      <label className={sky.label} htmlFor={name}>
        {label} {optional ? <span className={sky.optional}>(optional)</span> : null}
      </label>
      {children}
    </div>
  );
}

const Amount = ({ id, value, hint }: { id: string; value?: number; hint?: string }) => (
  <Field name={id} label="Amount">
    <input id={id} name="amount" className={sky.input} inputMode="decimal" autoComplete="off" placeholder="₹" defaultValue={value || undefined} />
    {hint ? <p className={sky.hint}>{hint}</p> : null}
  </Field>
);

const Reason = ({ id, label = "Reason" }: { id: string; label?: string }) => (
  <Field name={id} label={label}>
    <input id={id} name="reason" className={sky.input} autoComplete="off" maxLength={200} />
  </Field>
);

export function PlanButton({ enrollmentId, plans, today, first, note }: { enrollmentId: number; plans: PlanOption[]; today: string; first: boolean; note?: string }) {
  return (
    <SkyDialogButton
      label={first ? "Give the fees" : "Change instalments"}
      title={first ? "Give the fees" : "Change instalments"}
      className={first ? `${sky.button} ${sky.primary}` : small}
    >
      <KeepForm action={savePlanAction} submitLabel="Save" pendingLabel="Saving…">
        {note ? <p>{note}</p> : null}
        <PlanFields enrollmentId={enrollmentId} plans={plans} today={today} />
      </KeepForm>
    </SkyDialogButton>
  );
}

export function ChargeButton({ enrollmentId, today }: { enrollmentId: number; today: string }) {
  return (
    <SkyDialogButton label="Add a charge" title="Add a charge" className={small}>
      <KeepForm action={addChargeAction} submitLabel="Add" pendingLabel="Adding…">
        <div className={f.fields}>
          <input type="hidden" name="enrollmentId" value={enrollmentId} />
          <Field name="what" label="What is it for?">
            <input id="what" name="what" className={sky.input} autoComplete="off" maxLength={150} />
          </Field>
          <Amount id="charge-amount" />
          <Field name="charge-date" label="Last date">
            <input id="charge-date" name="dueDate" type="date" min={today} className={sky.input} />
          </Field>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** The small cross at the end of a line of the bill. */
function Remove({ title, line, action, hidden }: { title: string; line: string; action: typeof removeChargeAction; hidden: Record<string, string | number> }) {
  return (
    <SkyDialogButton label="Remove" icon={<X size={14} aria-hidden />} title={title} className={small}>
      <KeepForm action={action} submitLabel="Remove" pendingLabel="Removing…" danger>
        <p>{line}</p>
        <div className={f.fields}>
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <Reason id={`remove-${Object.values(hidden).join("-")}`} label="Why?" />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export const RemoveCharge = ({ lineId, line }: { lineId: number; line: string }) => (
  <Remove title="Remove this charge?" line={line} action={removeChargeAction} hidden={{ lineId }} />
);
/** Only when a student leaves: the rest of the bill goes too. */
const LeftTick = () => (
  <label className={sky.check}>
    <input type="checkbox" name="studentLeft" value="1" />
    Student left, nothing more to pay
  </label>
);

export function RefundButton({ enrollmentId, paymentId, receiptNo, left }: { enrollmentId: number; paymentId: number; receiptNo: string | null; left: number }) {
  return (
    <SkyDialogButton label="Ask for a refund" title="Ask for a refund" className={small}>
      <KeepForm action={askRefundAction} submitLabel="Ask" pendingLabel="Saving…">
        {receiptNo ? <p>Receipt {receiptNo}</p> : null}
        <div className={f.fields}>
          <input type="hidden" name="enrollmentId" value={enrollmentId} />
          <input type="hidden" name="paymentId" value={paymentId} />
          <Amount id={`refund-${paymentId}`} hint={`Up to ${rupees(left)}.`} />
          <Reason id={`refund-reason-${paymentId}`} />
          <LeftTick />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function CreditButton({
  enrollmentId,
  available,
  years,
}: {
  enrollmentId: number;
  available: number;
  years: Array<{ enrollmentId: number; label: string; due: number }>;
}) {
  return (
    <SkyDialogButton label="Give it back" title="Money paid too much" className={small}>
      <KeepForm action={askCreditAction} submitLabel="Ask" pendingLabel="Saving…">
        <div className={f.fields}>
          <input type="hidden" name="enrollmentId" value={enrollmentId} />
          {years.length > 0 ? (
            <Field name="target" label="Where does it go?">
              <select id="target" name="target" className={sky.select} defaultValue="">
                <option value="">Back to the student</option>
                {years.map((y) => (
                  <option key={y.enrollmentId} value={y.enrollmentId}>
                    To {y.label}, {rupees(y.due)} left to pay
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <Amount id="credit-amount" value={available} />
          <Reason id="credit-reason" />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function DepositButton({ enrollmentId, held, left }: { enrollmentId: number; held: number; left: number }) {
  return (
    <SkyDialogButton label="Give it back" title="Give the caution deposit back?" className={small}>
      <KeepForm action={returnDepositAction} submitLabel="Ask" pendingLabel="Saving…">
        <p>
          {rupees(held)}, when the student leaves the college.
          {left > 0 ? ` It first pays what is left on the bill (${rupees(left)}), unless nothing more is to be paid.` : ""}
        </p>
        <div className={f.fields}>
          <input type="hidden" name="enrollmentId" value={enrollmentId} />
          <Reason id="deposit-reason" />
          {left > 0 ? <LeftTick /> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
