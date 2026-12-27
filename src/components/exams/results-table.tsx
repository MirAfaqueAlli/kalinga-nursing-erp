"use client";

import { ArrowDown, FileText, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { releaseResultAction, withholdResultAction } from "@/app/(app)/exams/actions";
import a from "@/components/admissions/admissions.module.css";
import { SkyCancel, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { findsStudent } from "@/lib/attendance-records-rules";
import { markText, paperSummary } from "@/lib/exam-marks-rules";
import type { ResultRow } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";

import x from "./exams.module.css";
import { OutcomePill } from "./outcome";

export type ResultPaper = { scheduleId: number; code: string; title: string; type: string | null; max: number; pass: number; note: string | null };
type Show = "all" | "pass" | "fail" | "absent" | "kept" | "held" | "open";

const num = (n: number) => String(Number(n.toFixed(2)));
const isHeld = (r: ResultRow) => r.withheldAt !== null;
const isOpen = (r: ResultRow) => r.pendingPapers > 0;
const wrote = (r: ResultRow) => r.status !== "not_permitted";

/** Every student with the marks of each subject, total and percentage. A click opens one student. */
export function ResultsTable({
  papers,
  rows,
  canWithhold,
  returnTo,
  passNote,
}: {
  papers: ResultPaper[];
  rows: ResultRow[];
  canWithhold: boolean;
  returnTo: string;
  /** Which categories pass with less. */
  passNote: string | null;
}) {
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [best, setBest] = useState(false);
  const [opened, setOpened] = useState<number | null>(null);

  const groups: Record<Show, ResultRow[]> = {
    all: rows,
    pass: rows.filter((r) => r.status === "pass" && !isOpen(r)),
    fail: rows.filter((r) => r.status === "fail" && !isOpen(r)),
    absent: rows.filter((r) => r.status === "absent" && !isOpen(r)),
    kept: rows.filter((r) => !wrote(r)),
    held: rows.filter(isHeld),
    open: rows.filter(isOpen),
  };
  const shown = groups[show].filter((r) => findsStudent(search.trim(), { name: r.name, numbers: [r.rollNo, r.admissionNo] }));
  if (best) shown.sort((p, q) => q.pct - p.pct);
  const graded = rows.some((r) => r.grade && !isOpen(r));
  const sums = papers.map((p) => paperSummary(rows.map((r) => r.marks[p.scheduleId])));
  const one = rows.find((r) => r.enrollmentId === opened) ?? null;
  const pill = (key: Show, label: string) =>
    key === "all" || show === key || (groups[key].length > 0 && !(key === "open" && groups.open.length === rows.length)) ? (
      <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}>
        {label} {groups[key].length}
      </button>
    ) : null;

  return (
    <section className={`${s.card} ${s.rise}`}>
      <div className={x.sheetBar}>
        <div className={a.search}>
          <Search size={15} aria-hidden />
          <input type="search" className={s.input} value={search} placeholder="Find a student: name or number" aria-label="Find a student" onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className={x.pair} role="group" aria-label="Show">
          {pill("all", "All")}
          {pill("pass", "Passed")}
          {pill("fail", "Not passed")}
          {pill("absent", "Absent")}
          {pill("kept", "Not permitted")}
          {pill("held", "On hold")}
          {pill("open", "Marks missing")}
        </div>
      </div>
      <div className={s.tableWrap}>
        <table className={x.results}>
          <thead>
            <tr>
              <th scope="col">Student</th>
              {papers.map((p) => (
                <th key={p.scheduleId} scope="col" data-paper="" title={p.type ? `${p.title}, ${p.type}` : p.title}>
                  {p.code}
                  <small>{p.type ?? p.title}</small>
                  <small>of {p.max}</small>
                  {p.note ? <small className={x.look}>{p.note}</small> : null}
                </th>
              ))}
              <th scope="col">Total</th>
              <th scope="col">
                <button type="button" aria-pressed={best} onClick={() => setBest(!best)} title={best ? "In roll order" : "Highest first"}>
                  % <ArrowDown size={13} aria-hidden />
                </button>
              </th>
              {graded ? <th scope="col">Grade</th> : null}
              <th scope="col" data-result="">Result</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.enrollmentId}>
                <th scope="row">
                  <button type="button" onClick={() => setOpened(r.enrollmentId)}>
                    {r.name}
                    <small>{r.rollNo ?? r.admissionNo}</small>
                  </button>
                </th>
                {papers.map((p) => {
                  const m = r.marks[p.scheduleId];
                  return (
                    <td key={p.scheduleId} data-paper="" className={m && (m.outcome === "fail" || m.outcome === "absent") ? x.bad : undefined}>
                      {m ? markText(m) || "–" : "–"}
                    </td>
                  );
                })}
                <td data-total="">{wrote(r) ? `${num(r.total)}${isOpen(r) ? "" : ` / ${num(r.max)}`}` : "–"}</td>
                <td data-pct={wrote(r) && !isOpen(r) ? "full" : ""}>{wrote(r) && !isOpen(r) ? num(r.pct) : "–"}</td>
                {graded ? <td data-grade="">{isOpen(r) ? "–" : (r.grade ?? "–")}</td> : null}
                <td data-result="">
                  <Outcome r={r} />
                </td>
              </tr>
            ))}
            {shown.length === 0 ? (
              <tr>
                <td colSpan={papers.length + 4 + (graded ? 1 : 0)}>No student found</td>
              </tr>
            ) : null}
          </tbody>
          {rows.length > 1 ? (
            <tfoot>
              <tr>
                <th scope="row">Average</th>
                {papers.map((p, i) => (
                  <td key={p.scheduleId} data-paper="">
                    {sums[i].average ?? "–"}
                  </td>
                ))}
                <td colSpan={graded ? 4 : 3} />
              </tr>
              <tr>
                <th scope="row">Not passed</th>
                {papers.map((p, i) => (
                  <td key={p.scheduleId} data-paper="">
                    {sums[i].average === null && sums[i].notPassed === 0 ? "–" : sums[i].notPassed}
                  </td>
                ))}
                <td colSpan={graded ? 4 : 3} />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {passNote ? <p className={x.note}>{passNote}</p> : null}
      {one ? (
        <SkyDialog title={one.name} onClose={() => setOpened(null)}>
          <p className={x.oneHead}>
            {one.rollNo ?? one.admissionNo} <Outcome r={one} />
          </p>
          <ul className={x.one}>
            {papers
              .filter((p) => one.marks[p.scheduleId] || isOpen(one))
              .map((p) => {
                const m = one.marks[p.scheduleId];
                return (
                  <li key={p.scheduleId}>
                    <span>
                      {p.title}
                      {p.type ? <small>{p.type}</small> : null}
                    </span>
                    <span className={m && (m.outcome === "fail" || m.outcome === "absent") ? x.bad : undefined}>
                      <b>{m ? markText(m) || "–" : "–"}</b> / {p.max}
                      <small>pass {m?.passMarks ?? p.pass}</small>
                    </span>
                  </li>
                );
              })}
            {wrote(one) && !isOpen(one) ? (
              <li>
                <strong>Total</strong>
                <span>
                  <b>{num(one.total)}</b> / {num(one.max)}
                  <small>
                    {num(one.pct)}%{one.grade ? `, grade ${one.grade}` : ""}
                  </small>
                </span>
              </li>
            ) : null}
          </ul>
          {isHeld(one) ? <p className={x.warn}>On hold: {one.withheldReason}</p> : null}
          {one.marksheetId ? (
            <p>
              <Link href={`/exams/marksheet/${one.marksheetId}`} className={s.link}>
                <FileText size={14} aria-hidden /> Marksheet {one.marksheetSerial}
              </Link>
              {one.revisedOn ? ` Revised ${formatIndiaDate(one.revisedOn)}.` : ""}
              {isHeld(one) ? " Don't hand it over while the result is on hold." : ""}
            </p>
          ) : null}
          {canWithhold && one.resultId !== null && wrote(one) ? (
            <form action={isHeld(one) ? releaseResultAction : withholdResultAction} className={x.hold}>
              <input type="hidden" name="resultId" value={one.resultId} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <label>
                <span className={s.label}>{isHeld(one) ? "Why the result can be released" : "Hold back this result: reason"}</span>
                <input name="reason" className={s.input} required minLength={5} maxLength={255} />
              </label>
              <div className={s.dialogActions}>
                <SkyCancel label="Close" />
                <SkySubmit className={`${s.button} ${isHeld(one) ? s.primary : s.ghost}`} pendingLabel="Saving…">
                  {isHeld(one) ? "Release" : "Hold back"}
                </SkySubmit>
              </div>
            </form>
          ) : (
            <div className={s.dialogActions}>
              <SkyCancel label="Close" />
            </div>
          )}
        </SkyDialog>
      ) : null}
    </section>
  );
}

function Outcome({ r }: { r: ResultRow }) {
  return (
    <>
      {isOpen(r) ? (
        <span className={`${s.pill} ${s.pillGrey}`}>
          {r.pendingPapers} {r.pendingPapers === 1 ? "mark" : "marks"} missing
        </span>
      ) : (
        <OutcomePill outcome={r.status} label={r.status === "fail" ? `${r.failedPapers} not passed` : undefined} />
      )}
      {isHeld(r) ? <OutcomePill outcome="withheld" /> : null}
    </>
  );
}
