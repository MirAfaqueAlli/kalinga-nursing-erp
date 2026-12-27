"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { checkPaymentAction, savePaymentAction, type CounterForm, type PaymentCheck } from "@/app/(app)/fees/counter/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { isBankPaper, numberLabel, partName, quickAmounts, type CounterInstallment } from "@/lib/counter-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import f from "./fees.module.css";

const NOT_REACHED = "The ERP could not be reached. Check the internet and press Save again: it will not be saved twice.";

/** Money from one student for one year. Give it a new `key` for every student and after every payment. */
export function CollectForm({
  enrollmentId,
  name,
  modes,
  installments,
  today,
  earliest,
  canRemoveFine,
}: {
  enrollmentId: number;
  name: string;
  modes: Array<{ code: string; label: string }>;
  installments: CounterInstallment[];
  today: string;
  earliest: string;
  canRemoveFine: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<Omit<CounterForm, "enrollmentId">>({
    amount: "",
    mode: "",
    number: "",
    bank: "",
    chequeDate: "",
    paidOn: today,
    note: "",
    removeFine: false,
    fineReason: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<PaymentCheck | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  /** One key for one content, so pressing Save again after a lost connection finds the first payment. */
  const sent = useRef({ content: "", key: "" });

  const set = (next: Partial<typeof form>) => {
    setError(null);
    setForm((old) => ({ ...old, ...next }));
  };
  const typed = Boolean(form.amount || form.number || form.bank || form.note);
  useLeaveWarning(typed && !pending && !saved, "This payment is not saved. Leave without saving?");

  const quick = quickAmounts(installments, form.removeFine);
  const fine = installments.reduce((n, i) => n + i.fineInside + i.fineToAdd, 0);
  const label = form.mode ? numberLabel(form.mode) : null;
  const paper = isBankPaper(form.mode);
  const what = form.mode === "dd" ? "draft" : "cheque";
  const modeLabel = (code: string) => modes.find((m) => m.code === code)?.label ?? code;

  const look = () =>
    start(async () => {
      try {
        const r = await checkPaymentAction({ enrollmentId, ...form });
        if ("error" in r) setError(r.error);
        else setCheck(r.check);
      } catch {
        setError("The ERP could not be reached. Check the internet and try again.");
      }
    });

  const save = () =>
    start(async () => {
      const content = JSON.stringify([enrollmentId, form]);
      if (sent.current.content !== content) {
        sent.current = { content, key: `cnt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14).padEnd(8, "0")}` };
      }
      try {
        const r = await savePaymentAction({ enrollmentId, ...form }, sent.current.key, (check?.usedBefore.length ?? 0) > 0);
        if ("error" in r) setError(r.error);
        else {
          setSaved(true);
          router.push(`/fees/receipts/${r.receiptId}?autoprint=1`);
        }
      } catch {
        setError(NOT_REACHED);
      }
    });

  const p = check?.payment;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending && !saved) look();
      }}
      className={f.collect}
    >
      <div>
        <label className={s.label} htmlFor="amount">
          Amount
        </label>
        <div className={f.amount}>
          <span aria-hidden>₹</span>
          <input
            id="amount"
            className={s.input}
            inputMode="decimal"
            autoComplete="off"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>
        <div className={f.quick}>
          {quick.next && quick.next.amount !== quick.all ? (
            <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => set({ amount: String(quick.next!.amount) })}>
              This instalment, {rupees(quick.next.amount)}
            </button>
          ) : null}
          <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => set({ amount: String(quick.all) })}>
            Everything, {rupees(quick.all)}
          </button>
        </div>
      </div>

      <fieldset>
        <legend className={s.label}>Paid by</legend>
        <div className={s.chips}>
          {modes.map((m) => (
            <label key={m.code} className={`${s.chip} ${f.mode} ${form.mode === m.code ? s.chipActive : ""}`}>
              <input
                type="radio"
                name="mode"
                value={m.code}
                checked={form.mode === m.code}
                onChange={() => set({ mode: m.code, number: "", bank: "", chequeDate: "" })}
              />
              {m.label}
            </label>
          ))}
        </div>
      </fieldset>

      {label ? (
        <div className={f.two}>
          <div className={paper ? undefined : s.spanAll}>
            <label className={s.label} htmlFor="number">
              {label}
            </label>
            <input id="number" className={s.input} autoComplete="off" value={form.number} onChange={(e) => set({ number: e.target.value })} />
          </div>
          {paper ? (
            <>
              <div>
                <label className={s.label} htmlFor="chequeDate">
                  Date on the {what}
                </label>
                <input id="chequeDate" type="date" className={s.input} value={form.chequeDate} max={form.paidOn} onChange={(e) => set({ chequeDate: e.target.value })} />
              </div>
              <div className={s.spanAll}>
                <label className={s.label} htmlFor="bank">
                  Bank
                </label>
                <input id="bank" className={s.input} autoComplete="off" value={form.bank} onChange={(e) => set({ bank: e.target.value })} />
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      <div className={f.two}>
        <div>
          <label className={s.label} htmlFor="paidOn">
            Paid on
          </label>
          <input id="paidOn" type="date" className={s.input} value={form.paidOn} min={earliest} max={today} onChange={(e) => set({ paidOn: e.target.value })} />
        </div>
        <div>
          <label className={s.label} htmlFor="note">
            Note <span className={s.optional}>(optional)</span>
          </label>
          <input id="note" className={s.input} autoComplete="off" maxLength={255} value={form.note} onChange={(e) => set({ note: e.target.value })} />
        </div>
      </div>

      {canRemoveFine && fine > 0 ? (
        <div>
          <label className={s.check}>
            <input type="checkbox" checked={form.removeFine} onChange={(e) => set({ removeFine: e.target.checked, fineReason: "", amount: "" })} />
            Remove the late fine of {rupees(fine)}
          </label>
          {form.removeFine ? (
            <input
              className={`${s.input} ${f.reason}`}
              aria-label="Why the fine is removed"
              placeholder="Why is it removed?"
              autoComplete="off"
              maxLength={255}
              value={form.fineReason}
              onChange={(e) => set({ fineReason: e.target.value })}
            />
          ) : null}
        </div>
      ) : null}

      {error && !check ? (
        <p role="alert" className={`${s.banner} ${s.bannerError} ${f.message}`}>
          {error}
        </p>
      ) : null}
      <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending || saved}>
        {pending && !check ? "Checking…" : "Collect"}
      </button>

      {check && p ? (
        <SkyDialog
          title="Save this payment?"
          onClose={() => {
            if (saved) return;
            setCheck(null);
            setError(null);
          }}
        >
          <p className={f.big}>
            {rupees(p.amount)} <span>from {name}</span>
          </p>
          <p>{check.words}</p>
          <dl className={f.facts}>
            <dt>Paid by</dt>
            <dd>{modeLabel(p.mode)}</dd>
            {p.number ? (
              <>
                <dt>{numberLabel(p.mode)}</dt>
                <dd>{p.number}</dd>
              </>
            ) : null}
            {p.bank && p.chequeDate ? (
              <>
                <dt>Bank</dt>
                <dd>
                  {p.bank}, dated {formatIndiaDate(p.chequeDate)}
                </dd>
              </>
            ) : null}
            <dt>Paid on</dt>
            <dd>{p.paidOn === today ? "Today" : formatIndiaDate(p.paidOn)}</dd>
            <dt>For</dt>
            <dd>
              {check.parts.map((x) => (
                <span key={x.no}>
                  {partName(x)}: {rupees(x.amount)}
                  {x.left > 0 ? ` (${rupees(x.left)} left)` : ""}
                </span>
              ))}
            </dd>
            {p.removeFine ? (
              <>
                <dt>Late fine</dt>
                <dd>Removed</dd>
              </>
            ) : null}
            <dt>Left to pay</dt>
            <dd>{rupees(check.balanceAfter)}</dd>
          </dl>
          {check.usedBefore.length > 0 ? (
            <div role="alert" className={`${s.banner} ${f.warn} ${f.message}`}>
              <div>
                This number was used before:
                {check.usedBefore.map((u, i) => (
                  <span key={i}>
                    {u.name}, {rupees(u.amount)}, {formatIndiaDate(u.paidOn.slice(0, 10))}
                    {u.receiptNo ? `, ${u.receiptNo}` : ""}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className={`${s.banner} ${s.bannerError} ${f.message}`}>
              {error}
            </p>
          ) : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending || saved} onClick={(e) => e.currentTarget.closest("dialog")?.close()}>
              Change
            </button>
            <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || saved} onClick={save}>
              {pending || saved ? "Saving…" : check.usedBefore.length > 0 ? "Save anyway" : "Save"}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </form>
  );
}
