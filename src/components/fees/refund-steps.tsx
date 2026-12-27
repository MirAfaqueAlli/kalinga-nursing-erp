"use client";

import { useState } from "react";

import { Printer } from "lucide-react";

import { approveRefundAction, payRefundAction, refuseRefundAction, withdrawRefundAction } from "@/app/(app)/fees/refunds/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { numberLabel } from "@/lib/counter-rules";

import f from "./fees.module.css";

const ghost = `${s.button} ${s.ghost}`;
const primary = `${s.button} ${s.primary}`;

export const PrintPaper = () => (
  <button type="button" onClick={() => window.print()} className={primary}>
    <Printer size={16} aria-hidden />
    Print
  </button>
);

/** `line`: whose money and how much, `effect`: what else approving does. */
export function ApproveRefund({ requestId, line, effect }: { requestId: number; line: string; effect: string | null }) {
  return (
    <SkyDialogButton label="Approve" title="Approve this refund?" className={primary}>
      <KeepForm action={approveRefundAction} submitLabel="Approve" pendingLabel="Saving…">
        <p>{line}</p>
        {effect ? <p>{effect}</p> : null}
        <input type="hidden" name="requestId" value={requestId} />
      </KeepForm>
    </SkyDialogButton>
  );
}

export function RefuseRefund({ requestId, line }: { requestId: number; line: string }) {
  return (
    <SkyDialogButton label="Refuse" title="Refuse this refund?" className={ghost}>
      <KeepForm action={refuseRefundAction} submitLabel="Refuse" pendingLabel="Saving…" danger>
        <p>{line}</p>
        <div className={f.fields}>
          <input type="hidden" name="requestId" value={requestId} />
          <div>
            <label className={s.label} htmlFor="note">
              Why?
            </label>
            <input id="note" name="note" className={s.input} autoComplete="off" maxLength={200} />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function TakeBackRefund({ requestId, line }: { requestId: number; line: string }) {
  return (
    <SkyDialogButton label="Take back" title="Take this request back?" className={ghost}>
      <KeepForm action={withdrawRefundAction} submitLabel="Take back" pendingLabel="Saving…" cancelLabel="Keep it">
        <p>{line}</p>
        <input type="hidden" name="requestId" value={requestId} />
      </KeepForm>
    </SkyDialogButton>
  );
}

export function PayRefund({ requestId, line, modes }: { requestId: number; line: string; modes: Array<{ code: string; label: string }> }) {
  const [mode, setMode] = useState("");
  const label = mode ? numberLabel(mode) : null;
  return (
    <SkyDialogButton label="Mark as paid" title="Money given back?" className={primary}>
      <KeepForm action={payRefundAction} submitLabel="Save" pendingLabel="Saving…">
        <p>{line}</p>
        <div className={f.fields}>
          <input type="hidden" name="requestId" value={requestId} />
          <fieldset className={f.plainSet}>
            <legend className={s.label}>Paid by</legend>
            <div className={s.chips}>
              {modes.map((m) => (
                <label key={m.code} className={`${s.chip} ${f.mode} ${mode === m.code ? s.chipActive : ""}`}>
                  <input type="radio" name="mode" value={m.code} checked={mode === m.code} onChange={() => setMode(m.code)} />
                  {m.label}
                </label>
              ))}
            </div>
          </fieldset>
          {label ? (
            <div key={mode}>
              <label className={s.label} htmlFor="refund-number">
                {label}
              </label>
              <input id="refund-number" name="number" className={s.input} autoComplete="off" maxLength={60} />
            </div>
          ) : null}
          <p>It goes in your own Day Close of today and can&apos;t be undone.</p>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
