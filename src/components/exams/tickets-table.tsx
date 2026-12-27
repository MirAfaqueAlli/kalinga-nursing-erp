"use client";

import { Printer, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { overrideHallTicketAction } from "@/app/(app)/exams/actions";
import a from "@/components/admissions/admissions.module.css";
import { SkyCancel, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { findsStudent } from "@/lib/attendance-records-rules";
import type { TicketState } from "@/lib/exam-paper-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import x from "./exams.module.css";

export type TicketRow = {
  enrollmentId: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  ticketId: number | null;
  state: TicketState;
  /** Why it is held back; for a given one, what was short later or is still short. */
  reason: string | null;
  givenBecause: string | null;
  issuedOn: string | null;
};

const PILL: Record<TicketState, [string, string]> = { given: ["Given", "pillGreen"], held: ["Held back", "pillRed"], open: ["Not checked", "pillGrey"] };

/** Every student with their hall ticket. Held back ones can be ticked and given together. */
export function TicketsTable({ examId, rows, canGive, returnTo }: { examId: number; rows: TicketRow[]; canGive: boolean; returnTo: string }) {
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<TicketState | "all">("all");
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [giving, setGiving] = useState<TicketRow[] | null>(null);

  const of = (key: TicketState | "all") => (key === "all" ? rows : rows.filter((r) => r.state === key));
  const shown = of(show).filter((r) => findsStudent(search.trim(), { name: r.name, numbers: [r.rollNo, r.admissionNo] }));
  const held = shown.filter((r) => r.state === "held");
  const ticks = canGive && of("held").length > 0;
  // A tick counts only while the ticket is still held back and on the screen.
  const picked = held.filter((r) => chosen.has(r.enrollmentId));
  const pill = (key: TicketState | "all", label: string) =>
    key === "all" || show === key || of(key).length > 0 ? (
      <button key={key} type="button" aria-pressed={show === key} onClick={() => setShow(key)}>
        {label} {of(key).length}
      </button>
    ) : null;
  const tick = (ids: number[], on: boolean) => setChosen((was) => new Set(on ? [...was, ...ids] : [...was].filter((id) => !ids.includes(id))));

  return (
    <section className={`${s.card} ${s.rise}`}>
      <div className={x.sheetBar}>
        <div className={a.search}>
          <Search size={15} aria-hidden />
          <input type="search" className={s.input} value={search} placeholder="Find a student: name or number" aria-label="Find a student" onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className={x.pair} role="group" aria-label="Show">
          {pill("all", "All")}
          {pill("held", "Held back")}
          {pill("open", "Not checked")}
          {pill("given", "Given")}
        </div>
        {picked.length > 0 ? (
          <button type="button" className={`${s.button} ${s.primary}`} onClick={() => setGiving(picked)}>
            Give {picked.length} anyway
          </button>
        ) : null}
      </div>
      <div className={`${s.tableWrap} ${x.flat}`}>
        <table className={`${s.table} ${x.tickets}`}>
          <thead>
            <tr>
              {ticks ? (
                <th className={x.tickCell}>
                  <input
                    type="checkbox"
                    aria-label="All held back"
                    disabled={held.length === 0}
                    checked={held.length > 0 && picked.length === held.length}
                    onChange={(e) => tick(held.map((r) => r.enrollmentId), e.target.checked)}
                  />
                </th>
              ) : null}
              <th>Student</th>
              <th>Hall ticket</th>
              <th>Reason</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.enrollmentId}>
                {ticks ? (
                  <td className={x.tickCell}>
                    {r.state === "held" ? (
                      <input type="checkbox" aria-label={r.name} checked={chosen.has(r.enrollmentId)} onChange={(e) => tick([r.enrollmentId], e.target.checked)} />
                    ) : null}
                  </td>
                ) : null}
                <td className={x.subject}>
                  <strong>{r.name}</strong>
                  <small>{r.rollNo ?? r.admissionNo}</small>
                </td>
                <td className={x.day}>
                  <span className={`${s.pill} ${s[PILL[r.state][1]]}`}>{PILL[r.state][0]}</span>
                  {r.state === "given" && r.issuedOn ? <small>{formatIndiaDate(r.issuedOn)}</small> : null}
                </td>
                <td className={x.reason}>
                  {r.reason}
                  {r.givenBecause ? <small>Given anyway: {r.givenBecause}</small> : null}
                </td>
                <td>
                  <div className={x.rowActions}>
                    {r.state === "given" ? (
                      <Link href={`/exams/hall-ticket/${examId}?enrollment=${r.enrollmentId}`} prefetch={false} className={`${s.button} ${s.ghost} ${s.small}`}>
                        <Printer size={14} aria-hidden /> Print
                      </Link>
                    ) : r.state === "held" && canGive ? (
                      <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => setGiving([r])}>
                        Give anyway
                      </button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {shown.length === 0 ? (
              <tr>
                <td colSpan={ticks ? 5 : 4}>Nobody found.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      {giving ? (
        <SkyDialog title={giving.length === 1 ? "Give this hall ticket anyway?" : `Give ${giving.length} hall tickets anyway?`} onClose={() => setGiving(null)}>
          <form action={overrideHallTicketAction} onSubmit={() => setChosen(new Set())}>
            <input type="hidden" name="returnTo" value={returnTo} />
            <ul className={x.one}>
              {giving.map((r) => (
                <li key={r.enrollmentId}>
                  <span>
                    {r.ticketId ? <input type="hidden" name="ticketId" value={r.ticketId} /> : null}
                    {r.name}
                    {r.reason ? <small>{r.reason}</small> : null}
                  </span>
                </li>
              ))}
            </ul>
            <label>
              <span className={s.label}>Why {giving.length === 1 ? "the student" : "they"} may write the exam</span>
              <input name="reason" className={s.input} required minLength={5} maxLength={255} />
            </label>
            <div className={s.dialogActions}>
              <SkyCancel />
              <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Giving…">
                {giving.length === 1 ? "Give hall ticket" : "Give hall tickets"}
              </SkySubmit>
            </div>
          </form>
        </SkyDialog>
      ) : null}
    </section>
  );
}
