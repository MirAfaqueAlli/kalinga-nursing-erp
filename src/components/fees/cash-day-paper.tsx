import { amountToIndianWords } from "@/lib/billing-math";
import type { CashDay } from "@/lib/day-close";
import { DENOMINATIONS, differenceText } from "@/lib/day-close-rules";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { buildLetterhead, type LetterheadSource } from "@/lib/letterhead-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import r from "./receipt.module.css";

/** The closed day on one page, to sign. Seen only on paper: the page shows the same. */
export function CashDayPaper({ x, institution }: { x: CashDay; institution: LetterheadSource | null }) {
  const c = x.close!;
  const l = buildLetterhead(institution);
  const numbers = x.entries.flatMap((e) => (e.receiptNo && !e.cancelled ? [e.receiptNo] : []));
  const papers = x.entries.filter((e) => (e.mode === "cheque" || e.mode === "dd") && e.amount > 0 && !e.cancelled);
  const table = (head: [string, string], rows: Array<[string, string]>, foot: [string, string] | null) => (
    <table className={r.lines}>
      <thead>
        <tr>
          <th scope="col">{head[0]}</th>
          <th scope="col">{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([k, v], i) => (
          <tr key={i}>
            <td>{k}</td>
            <td>{v}</td>
          </tr>
        ))}
      </tbody>
      {foot ? (
        <tfoot>
          <tr>
            <td>{foot[0]}</td>
            <td>{foot[1]}</td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
  return (
    <>
      <style>{"@media print { @page { size: A4 portrait; margin: 14mm; } }"}</style>
      <article className={`${r.sheet} ${r.onlyPaper}`}>
        <header className={r.head}>
          {l.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={l.logoUrl} alt="" />
          ) : null}
          <div>
            <strong>{l.name}</strong>
            {[l.address, l.contactLine, l.registrationLine].map((t) => (t ? <span key={t}>{t}</span> : null))}
          </div>
        </header>
        <div className={r.title}>
          <h2>Day Close</h2>
          <span>{formatIndiaDate(x.day)}</span>
        </div>
        <dl className={r.facts}>
          <dt>Cash of</dt>
          <dd>{x.name}</dd>
          <dt>Closed by</dt>
          <dd>
            {c.byName}, {formatIstDateTime(c.at)}
          </dd>
          {numbers.length > 0 ? (
            <>
              <dt>Receipts</dt>
              <dd>
                {numbers.length}: {numbers[0]}
                {numbers.length > 1 ? ` to ${numbers.at(-1)}` : ""}
              </dd>
            </>
          ) : null}
        </dl>
        {table(["Money of the day", "Amount"], x.modes.map((m) => [m.label, formatInrAmount(m.netPaise / 100)]), null)}
        {table(
          ["Cash", "Amount"],
          [
            ["There from before", formatInrAmount(x.before)],
            ["Taken", formatInrAmount(x.taken)],
            ...(x.givenBack > 0 ? ([["Given back to students", `− ${formatInrAmount(x.givenBack)}`]] as Array<[string, string]>) : []),
            ...(x.banked > 0 ? ([["Put in the bank", `− ${formatInrAmount(x.banked)}`]] as Array<[string, string]>) : []),
            ["There should be", formatInrAmount(x.expected)],
          ],
          ["Counted", formatInrAmount(c.counted)],
        )}
        {c.counted > 0 ? <p className={r.words}>{amountToIndianWords(c.counted)}</p> : null}
        <p className={r.left}>
          Difference: <b>{differenceText(c.difference) ?? "none"}</b>
          {c.reason ? `. ${c.reason}` : ""}
        </p>
        {Object.keys(c.notes).length > 0 ? (
          <p className={r.left}>
            Notes and coins: {DENOMINATIONS.filter((d) => c.notes[d] > 0).map((d) => `₹${d} × ${c.notes[d]}`).join(", ")}
            {x.later !== 0 ? `. Of this ${formatInrAmount(x.later)} is from after ${formatIndiaDate(x.day)}` : ""}
          </p>
        ) : null}
        {papers.length > 0 ? table(["Cheques and drafts for the bank", "Amount"], papers.map((p) => [`${p.modeLabel} ${p.number ?? ""}, ${p.name}`, formatInrAmount(p.amount)]), null) : null}
        <footer className={r.signs}>
          <span className={r.sign}>Signature of {x.name}</span>
          <span>Signature of the Principal</span>
        </footer>
      </article>
    </>
  );
}
