"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { flushSync } from "react-dom";

import { Download, Printer } from "lucide-react";
import Link from "next/link";

import { cancelReceiptAction, printReceiptAction, returnChequeAction } from "@/app/(app)/fees/receipts/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import type { ReceiptPrintDTO } from "@/lib/billing";
import { clock, receiptLines } from "@/lib/counter-rules";
import { formatInrAmount } from "@/lib/fee-calc";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { buildLetterhead } from "@/lib/letterhead-rules";
import { receiptFacts, VOID_LABEL } from "@/lib/receipt-rules";

import f from "./fees.module.css";
import r from "./receipt.module.css";

const ghost = `${sky.button} ${sky.ghost}`;

export function ReceiptView({
  receipt,
  office,
  backHref,
  nextHref,
  autoPrint,
  notice,
  rights,
  today,
}: {
  receipt: ReceiptPrintDTO;
  /** False for the student's own copy, which is not counted. */
  office: boolean;
  backHref: string;
  /** Right after a payment: on to the next student. */
  nextHref: string | null;
  autoPrint: boolean;
  notice?: string;
  rights: { cancel: boolean; chequeBack: boolean; why: string | null };
  today: string;
}) {
  const [roll, setRoll] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string>();
  // What the paper says it is; printed any other way than with the button, it is only a copy.
  const [label, setLabel] = useState("Copy");
  const v = receipt.voided;
  const counted = office && !v;

  const print = useCallback(async () => {
    setError(undefined);
    if (counted) {
      setPrinting(true);
      const res = await printReceiptAction(receipt.receiptId).catch(() => ({ error: "The ERP could not be reached. Check the internet and try again." }));
      setPrinting(false);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      flushSync(() => setLabel(res.copy === 0 ? "Original" : `Duplicate ${res.copy}`));
    }
    window.addEventListener("afterprint", () => setLabel("Copy"), { once: true });
    window.print();
  }, [counted, receipt.receiptId]);

  const started = useRef(false);
  useEffect(() => {
    if (!autoPrint || started.current) return;
    started.current = true;
    // Loading the page again must not print again.
    window.history.replaceState(null, "", window.location.pathname);
    void print();
  }, [autoPrint, print]);

  // A roll has no pages: the "page" is as long as this receipt.
  const sheet = useRef<HTMLElement>(null);
  const [length, setLength] = useState(200);
  useEffect(() => {
    if (roll && sheet.current) setLength(Math.ceil((sheet.current.offsetHeight * 25.4) / 96) + 8);
  }, [roll, receipt]);

  const again = receipt.reprintCount > 0 || receipt.lastReprintedAt !== null;
  return (
    <div>
      <style>{`@media print { @page { size: ${roll ? `80mm ${length}mm` : "A5 portrait"}; margin: ${roll ? "3mm" : "9mm"}; } }`}</style>
      <div className={r.screen}>
        <SkyPage>
          <SkyHero
            back={{ href: backHref }}
            badge="Fees"
            title={`Receipt ${receipt.receiptNo}`}
            text={
              office ? (
                <Link href={`/fees/students/${receipt.student.enrollmentId}`} className={sky.link}>
                  {receipt.student.name}
                </Link>
              ) : null
            }
            actions={
              <>
                {rights.chequeBack ? <ChequeBack receipt={receipt} today={today} /> : null}
                {rights.cancel ? <CancelReceipt receipt={receipt} /> : null}
                <a href={`/fees/receipts/${receipt.receiptId}/pdf`} target="_blank" rel="noreferrer" className={ghost}>
                  <Download size={16} aria-hidden />
                  PDF
                </a>
                <button type="button" onClick={print} disabled={printing} className={nextHref ? ghost : `${sky.button} ${sky.primary}`}>
                  <Printer size={16} aria-hidden />
                  {counted && again ? "Print again" : "Print"}
                </button>
                {nextHref ? (
                  <Link href={nextHref} className={`${sky.button} ${sky.primary}`}>
                    Next student
                  </Link>
                ) : null}
              </>
            }
          />
          <SkyBanner tone="ok" message={notice} />
          <SkyBanner tone="error" message={error} />
          {v ? (
            <SkyBanner
              tone="error"
              message={`${VOID_LABEL[v.kind]} on ${formatIndiaDate(v.on)}${office && v.by ? ` by ${v.by}` : ""}${v.reason ? `: ${v.reason}` : ""}`}
            />
          ) : null}
          {rights.why && !v ? <p className={sky.hint}>{rights.why}</p> : null}
          <div className={`${sky.chips} ${r.sizes}`} role="group" aria-label="Paper">
            {[false, true].map((x) => (
              <button key={String(x)} type="button" aria-pressed={roll === x} onClick={() => setRoll(x)} className={`${sky.chip} ${roll === x ? sky.chipActive : ""}`}>
                {x ? "80 mm roll" : "A5 paper"}
              </button>
            ))}
          </div>
        </SkyPage>
      </div>
      <Sheet ref={sheet} receipt={receipt} roll={roll} label={v ? null : office ? label : "Student's copy"} />
    </div>
  );
}

function Sheet({ ref, receipt, roll, label }: { ref: Ref<HTMLElement>; receipt: ReceiptPrintDTO; roll: boolean; label: string | null }) {
  const i = receipt.institution;
  const l = buildLetterhead({ ...i, councilRegNo: i.councilCode });
  const v = receipt.voided;
  return (
    <article ref={ref} className={`${r.sheet} ${roll ? r.roll : ""}`}>
      <header className={r.head}>
        {l.logoUrl && !roll ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={l.logoUrl} alt="" />
        ) : null}
        <div>
          <strong>{l.name}</strong>
          {[l.address, l.contactLine, l.registrationLine].map((x) => (x ? <span key={x}>{x}</span> : null))}
        </div>
      </header>
      <div className={r.title}>
        <h2>Fee Receipt</h2>
        {label ? <span className={r.paper}>{label}</span> : null}
      </div>
      <dl className={r.facts}>
        {receiptFacts({ ...receipt, time: clock(receipt.paidOn) }).map(([k, x]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{x}</dd>
          </div>
        ))}
      </dl>
      <table className={r.lines}>
        <thead>
          <tr>
            <th scope="col">Paid for</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {receiptLines(receipt).map((x) => (
            <tr key={x.text}>
              <td>{x.text}</td>
              <td>{formatInrAmount(x.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Amount paid</td>
            <td>{formatInrAmount(receipt.amount)}</td>
          </tr>
        </tfoot>
      </table>
      <p className={r.words}>{receipt.amountInWords}</p>
      {v ? (
        <>
          <p className={r.note}>
            {v.kind === "cheque_returned" ? `The cheque came back from the bank on ${formatIndiaDate(v.on)}.` : `Cancelled on ${formatIndiaDate(v.on)}.`} This receipt is not valid.
          </p>
          <span className={r.stamp}>{VOID_LABEL[v.kind]}</span>
        </>
      ) : (
        <p className={r.left}>
          Left to pay after this: <b>{formatInrAmount(receipt.balanceAfter)}</b>
        </p>
      )}
      {receipt.givenBack ? (
        <p className={r.note}>
          {formatInrAmount(receipt.givenBack.amount)} of this was given back on {formatIndiaDate(receipt.givenBack.on)}.
        </p>
      ) : null}
      <footer className={r.signs}>
        <span>Received by: {receipt.receivedByName}</span>
        <span>Signature</span>
      </footer>
    </article>
  );
}

function Reason({ id }: { id: string }) {
  return (
    <div>
      <label className={sky.label} htmlFor={id}>
        Reason
      </label>
      <input id={id} name="reason" className={sky.input} autoComplete="off" maxLength={200} />
    </div>
  );
}

function CancelReceipt({ receipt }: { receipt: ReceiptPrintDTO }) {
  return (
    <SkyDialogButton label="Cancel receipt" title="Cancel this receipt?" className={ghost}>
      <KeepForm action={cancelReceiptAction} submitLabel="Cancel the receipt" pendingLabel="Saving…" cancelLabel="Keep it" danger>
        <p>
          For a receipt typed by mistake. {rupees(receipt.amount)} will be to pay again. If the money was really taken, ask for a refund instead. This can&apos;t be undone.
        </p>
        <div className={f.fields}>
          <input type="hidden" name="receiptId" value={receipt.receiptId} />
          <Reason id="cancel-reason" />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

function ChequeBack({ receipt, today }: { receipt: ReceiptPrintDTO; today: string }) {
  return (
    <SkyDialogButton label="Cheque returned" title="The bank returned this cheque?" className={ghost}>
      <KeepForm action={returnChequeAction} submitLabel="Save" pendingLabel="Saving…" danger>
        <p>{rupees(receipt.amount)} will be to pay again, and the student gets a message. This can&apos;t be undone.</p>
        <div className={f.fields}>
          <input type="hidden" name="receiptId" value={receipt.receiptId} />
          <div>
            <label className={sky.label} htmlFor="returnedOn">
              Returned on
            </label>
            <input id="returnedOn" name="returnedOn" type="date" min={receipt.paidOn.slice(0, 10)} max={today} className={sky.input} />
          </div>
          <Reason id="cheque-reason" />
          <div>
            <label className={sky.label} htmlFor="charge">
              Bank charge, added to the student&apos;s fees <span className={sky.optional}>(optional)</span>
            </label>
            <input id="charge" name="charge" className={sky.input} inputMode="decimal" autoComplete="off" placeholder="₹" />
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
