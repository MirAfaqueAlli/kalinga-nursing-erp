import type { ReactNode } from "react";

import { formatIndiaDate } from "@/lib/leave-rules";
import { buildLetterhead, type LetterheadSource } from "@/lib/letterhead-rules";

import r from "./receipt.module.css";

/** A report on A4 with the letterhead, to sign. Seen only on paper: the page shows the same. A letter has its own date: `today` null. */
export function ReportPaper({ title, period, only, today, institution, signs = ["Signature of the Accountant", "Signature of the Principal"], children }: { title: string; period: string; only: string | null; today: string | null; institution: LetterheadSource | null; signs?: string[]; children: ReactNode }) {
  const l = buildLetterhead(institution);
  return (
    <>
      <style>{"@media print { @page { size: A4 portrait; margin: 14mm; } }"}</style>
      <article className={`${r.sheet} ${r.wide} ${r.onlyPaper}`}>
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
          <h2>{title}</h2>
          <span>{period}</span>
        </div>
        <dl className={r.facts}>
          {only ? (
            <>
              <dt>Only</dt>
              <dd>{only}</dd>
            </>
          ) : null}
          {today ? (
            <>
              <dt>Printed on</dt>
              <dd>{formatIndiaDate(today)}</dd>
            </>
          ) : null}
        </dl>
        {children}
        <footer className={`${r.signs} ${r.apart}`}>
          {signs.map((x, i) => (
            <span key={x} className={i < signs.length - 1 ? r.sign : undefined}>
              {x}
            </span>
          ))}
        </footer>
      </article>
    </>
  );
}

type Row = { key: string; cells: ReactNode[]; sum?: boolean };
/** One table of it: the first column is text, the others are money. */
export function PaperTable({ title, head, rows, foot }: { title: string; head: string[]; rows: Row[]; foot: ReactNode[] | null }) {
  return (
    <section className={r.report}>
      <h3>{title}</h3>
      <table className={r.lines}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.key} className={x.sum ? r.sum : undefined}>
              {x.cells.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot ? (
          <tfoot>
            <tr>
              {foot.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </section>
  );
}
