"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ClipboardEvent, type KeyboardEvent } from "react";

import { saveBatchRecordsAction, type RecordSaved } from "@/app/(app)/students/docbook-actions";
import a from "@/components/admissions/admissions.module.css";
import e from "@/components/exams/exams.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { findsStudent } from "@/lib/attendance-records-rules";
import { pastedTable } from "@/lib/exam-marks-rules";
import type { RecordField, RecordRow } from "@/lib/student-record";
import { readTypedDate, recordDateError, registrationNoError } from "@/lib/student-record-rules";

import x from "./docbook.module.css";

const COLUMNS: Array<{ field: RecordField; label: string }> = [
  { field: "registrationNo", label: "Registration no." },
  { field: "registeredOn", label: "Registration date" },
  { field: "completedOn", label: "Completion date" },
];
type DateField = Exclude<RecordField, "registrationNo">;

const key = (studentId: number, field: RecordField) => `${studentId}:${field}`;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Registration and completion of a whole batch in one table. */
export function BatchRecords({ batchId, rows, today, canEdit }: { batchId: number; rows: RecordRow[]; today: string; canEdit: boolean }) {
  const router = useRouter();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<ReadonlySet<number> | null>(null);
  const [fillField, setFillField] = useState<DateField>("completedOn");
  const [fillDate, setFillDate] = useState("");
  const [result, setResult] = useState<RecordSaved | null>(null);
  const [pending, start] = useTransition();

  const value = (r: RecordRow, field: RecordField) => typed[key(r.studentId, field)] ?? r[field];
  const numbers = new Map<string, number>();
  for (const r of rows) {
    const no = value(r, "registrationNo").trim().toUpperCase();
    if (no) numbers.set(no, (numbers.get(no) ?? 0) + 1);
  }
  const list = rows.map((r) => {
    const cells = COLUMNS.map(({ field, label }) => {
      const now = value(r, field);
      const error =
        field === "registrationNo"
          ? (registrationNoError(now) ?? ((numbers.get(now.trim().toUpperCase()) ?? 0) > 1 ? "Stands twice" : null))
          : recordDateError(now, { admittedOn: r.admittedOn, today });
      return { field, label, now, changed: now.trim() !== r[field], error };
    });
    return { ...r, cells, empty: cells.some((c) => c.now.trim() === "") };
  });
  const missing = list.filter((r) => r.empty && !r.dropped);
  const shown = list.filter((r) => (open === null || open.has(r.studentId)) && findsStudent(search.trim(), { name: r.name, numbers: [r.rollNo, r.admissionNo, r.registrationNo] }));
  const changes = list.flatMap((r) => r.cells.filter((c) => c.changed).map((c) => ({ studentId: r.studentId, field: c.field, value: c.now.trim(), was: r[c.field] })));
  const wrong = list.flatMap((r) => r.cells.filter((c) => c.error).map((c) => `${r.name}, ${c.label.toLowerCase()}: ${c.error}`));
  /** Who gets the date for everybody: those shown who study or finished, without a date yet. */
  const fillable = fillDate ? shown.filter((r) => !r.dropped && value(r, fillField) === "") : [];
  useLeaveWarning(changes.length > 0 && !pending, "What you typed is not saved. Leave without saving?");

  const type = (next: Record<string, string>) => {
    setResult(null);
    setTyped((old) => ({ ...old, ...next }));
  };
  /** Enter and the arrows go down and up a column. In a date the arrows change the day. */
  const move = (ev: KeyboardEvent<HTMLInputElement>, isDate: boolean) => {
    const step = ev.key === "Enter" ? (ev.shiftKey ? -1 : 1) : isDate ? 0 : ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    ev.preventDefault();
    const own = ev.currentTarget;
    const column = [...own.closest("table")!.querySelectorAll<HTMLInputElement>(`input[data-col="${own.dataset.col}"]`)];
    column[column.indexOf(own) + step]?.focus();
  };
  /** A table copied from Excel goes in from the box it is pasted in, down and to the right. */
  const paste = (ev: ClipboardEvent<HTMLInputElement>, studentId: number, field: RecordField) => {
    const text = ev.clipboardData.getData("text");
    // A single date is pasted here as well: a date box takes no text.
    const table = pastedTable(text) ?? (field === "registrationNo" ? null : [[text.trim()]]);
    if (!table) return;
    ev.preventDefault();
    const right = COLUMNS.slice(COLUMNS.findIndex((c) => c.field === field));
    const down = shown.slice(shown.findIndex((r) => r.studentId === studentId));
    const next: Record<string, string> = {};
    let lost = 0;
    let unread = 0;
    table.forEach((line, i) =>
      line.forEach((cell, j) => {
        const col = right[j]?.field;
        if (!down[i] || !col) lost += cell === "" ? 0 : 1;
        else if (col === "registrationNo") next[key(down[i].studentId, col)] = cell;
        else {
          const date = readTypedDate(cell);
          if (date !== "" && recordDateError(date, { admittedOn: null, today: "9999-12-31" })) unread += 1;
          else next[key(down[i].studentId, col)] = date;
        }
      }),
    );
    type(next);
    const said = [...(lost ? [`${plural(lost, "value")} did not fit into the table.`] : []), ...(unread ? [`${plural(unread, "value")} could not be read as a date (dd/mm/yyyy).`] : [])];
    if (said.length) setResult({ ok: false, text: said.join(" ") });
  };
  const save = () =>
    start(async () => {
      const sent = typed;
      const res = await saveBatchRecordsAction({ batchId, changes });
      setResult(res);
      // Also after a mistake: what somebody else saved meanwhile comes in, what is typed stays.
      start(() => {
        router.refresh();
        if (res.ok) setTyped((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== sent[k])));
      });
    });

  return (
    <div className={a.stack}>
      <section className={`${s.card} ${s.rise}`}>
        <div className={e.boardBar}>
          {canEdit ? (
            <div className={x.fill}>
              <label>
                <span className={s.label}>Same date for all</span>
                <select value={fillField} onChange={(ev) => setFillField(ev.target.value as DateField)} className={s.select}>
                  <option value="completedOn">Completion date</option>
                  <option value="registeredOn">Registration date</option>
                </select>
              </label>
              <input type="date" max={today} value={fillDate} onChange={(ev) => setFillDate(ev.target.value)} aria-label="The date" className={s.input} />
              <button
                type="button"
                className={`${s.button} ${s.ghost}`}
                disabled={fillable.length === 0 || fillDate > today}
                onClick={() => type(Object.fromEntries(fillable.map((r) => [key(r.studentId, fillField), fillDate])))}
              >
                {fillDate ? `Fill ${plural(fillable.length, "empty box").replace("boxs", "boxes")}` : "Fill empty boxes"}
              </button>
            </div>
          ) : null}
          <div className={a.search}>
            <Search size={15} aria-hidden />
            <input type="search" className={s.input} value={search} placeholder="Find a student: name or number" aria-label="Find a student" onChange={(ev) => setSearch(ev.target.value)} />
          </div>
          <div className={e.pair} role="group" aria-label="Show">
            <button type="button" aria-pressed={open === null} onClick={() => setOpen(null)}>
              All {list.length}
            </button>
            {missing.length > 0 || open ? (
              <button type="button" aria-pressed={open !== null} onClick={() => setOpen(new Set(missing.map((r) => r.studentId)))}>
                Something empty {missing.length}
              </button>
            ) : null}
          </div>
        </div>
        <div className={e.boardWrap}>
          <table className={`${e.results} ${e.board} ${x.records}`}>
            <thead>
              <tr>
                <th scope="col">Student</th>
                {COLUMNS.map((c) => (
                  <th key={c.field} scope="col">
                    {c.label}
                  </th>
                ))}
                <th scope="col">Docbook</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.studentId}>
                  <th scope="row">
                    {r.name}
                    <small>
                      {r.rollNo ?? r.admissionNo}
                      {r.dropped ? ", dropped" : ""}
                    </small>
                  </th>
                  {r.cells.map((c) => (
                    <td key={c.field} data-label={c.label}>
                      <input
                        type={c.field === "registrationNo" ? "text" : "date"}
                        max={c.field === "registrationNo" ? undefined : today}
                        maxLength={c.field === "registrationNo" ? 100 : undefined}
                        autoComplete="off"
                        value={c.now}
                        readOnly={!canEdit}
                        data-col={c.field}
                        data-changed={c.changed ? "" : undefined}
                        aria-invalid={c.error !== null || undefined}
                        aria-label={`${c.label}, ${r.name}`}
                        className={s.input}
                        onChange={(ev) => type({ [key(r.studentId, c.field)]: ev.target.value })}
                        onKeyDown={(ev) => move(ev, c.field !== "registrationNo")}
                        onPaste={canEdit ? (ev) => paste(ev, r.studentId, c.field) : undefined}
                      />
                      {c.error ? <small className={e.bad}>{c.error}</small> : null}
                    </td>
                  ))}
                  <td data-label="Docbook" className={x.links}>
                    <Link href={`/students/directory/${r.studentId}?tab=docbook`} prefetch={false} className={s.link}>
                      Details
                    </Link>
                    <Link href={`/students/${r.studentId}/docbook`} prefetch={false} className={s.link}>
                      Print
                    </Link>
                  </td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={5}>No student found</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {canEdit ? <p className={e.note}>You can paste a whole table from Excel, with dates as dd/mm/yyyy.</p> : null}
      </section>
      {canEdit ? (
        <div className={e.saveBar}>
          {result ? (
            <div className={`${s.banner} ${result.ok ? s.bannerOk : s.bannerError}`} role={result.ok ? "status" : "alert"}>
              {result.text}
            </div>
          ) : null}
          <div>
            <span>{[...(wrong.length ? [`Correct first: ${wrong[0]}`] : []), changes.length ? `${plural(changes.length, "change")} not saved` : "Nothing to save"].join(" · ")}</span>
            <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || changes.length === 0 || wrong.length > 0} aria-busy={pending} onClick={save}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
