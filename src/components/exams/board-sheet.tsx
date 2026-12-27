"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ClipboardEvent, type KeyboardEvent } from "react";

import { saveBoardAction } from "@/app/(app)/exams/board-actions";
import a from "@/components/admissions/admissions.module.css";
import { closeDialog, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { findsStudent } from "@/lib/attendance-records-rules";
import { ABSENT, doubleRolls, examRollError, pastedTable, readMark, sameMark, totalDoubt } from "@/lib/exam-marks-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import x from "./exams.module.css";
import { OutcomePill } from "./outcome";

export type SheetPaper = {
  scheduleId: number;
  code: string;
  title: string;
  /** Exam type, when the exam has several. */
  type: string | null;
  maxMarks: number;
  passMarks: number;
  /** Full marks of the paper without its internal marks. */
  paperMax: number;
  examDate: string | null;
  submitted: boolean;
  open: boolean;
};
export type SheetStudent = {
  enrollmentId: number;
  name: string;
  number: string;
  admissionNo: string;
  roll: string;
  kept: string | null;
  cells: Record<number, { mark: string; note: string; internal: number | null; passMarks: number }>;
};
type Show = "all" | "open" | "below";
/** A column: the exam roll no., or a paper. */
type Column = "roll" | number;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const num = (n: number) => String(Number(n.toFixed(2)));
const key = (enrollmentId: number, column: Column) => `${enrollmentId}:${column}`;

/** All marks of an exam in one table, as they stand on the result of the board. */
export function BoardSheet({
  examId,
  papers,
  rows,
  resultDate,
  startDate,
  today,
  canType,
  passNote,
}: {
  examId: number;
  papers: SheetPaper[];
  rows: SheetStudent[];
  resultDate: string;
  startDate: string | null;
  today: string;
  /** Roll numbers and the date can be put right as long as the exam is on, also after publishing. */
  canType: boolean;
  /** Which categories pass with less. */
  passNote: string | null;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [date, setDate] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  /** Who was in the chosen group when it was chosen: a row stays while its marks are typed. */
  const [group, setGroup] = useState<ReadonlySet<number> | null>(null);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const twice = doubleRolls(rows.map((r) => ({ enrollmentId: r.enrollmentId, roll: typed[key(r.enrollmentId, "roll")] ?? r.roll })));
  const list = rows.map((r) => {
    const roll = typed[key(r.enrollmentId, "roll")] ?? r.roll;
    const boxes = papers.flatMap((p) => {
      const cell = r.cells[p.scheduleId];
      if (!cell) return [];
      const mark = typed[key(r.enrollmentId, p.scheduleId)] ?? cell.mark;
      const read = readMark(mark, { maxMarks: p.maxMarks, passMarks: cell.passMarks });
      const value = read.error === null && read.outcome !== "absent" && mark.trim() !== "" ? Number(mark) : null;
      return [
        {
          paper: p,
          mark,
          was: cell.mark,
          note: cell.note,
          value,
          ...read,
          // Marks left from before a hall ticket was held back can still be taken out.
          editable: p.open && (r.kept === null || cell.mark !== ""),
          changed: !sameMark(mark, cell.mark),
          doubt: totalDoubt(value, cell.internal, p.paperMax),
        },
      ];
    });
    const due = r.kept === null ? boxes : [];
    const max = boxes.reduce((sum, b) => sum + b.paper.maxMarks, 0);
    const total = boxes.reduce((sum, b) => sum + (b.value ?? 0), 0);
    const left = due.filter((b) => b.outcome === "pending").length;
    const outcome = r.kept ? "not_permitted" : left > 0 ? "pending" : due.every((b) => b.outcome === "absent") ? "absent" : due.every((b) => b.outcome === "pass") ? "pass" : "fail";
    return {
      ...r,
      roll,
      rollWas: r.roll,
      rollError: examRollError(roll) ?? (twice.has(r.enrollmentId) ? "Stands twice" : null),
      boxes,
      total,
      max,
      left,
      outcome,
      missing: due.filter((b) => b.paper.open && b.outcome === "pending").length,
    };
  });
  const groups: Record<Show, typeof list> = {
    all: list,
    open: list.filter((r) => r.missing > 0),
    below: list.filter((r) => r.boxes.some((b) => b.outcome === "fail" || b.outcome === "absent")),
  };
  const shown = list.filter(
    (r) => (group === null || group.has(r.enrollmentId)) && findsStudent(search.trim(), { name: r.name, numbers: [r.number, r.admissionNo, r.roll] }),
  );
  const rollChanges = list.filter((r) => r.roll.trim() !== r.rollWas);
  const markChanges = list.flatMap((r) => r.boxes.filter((b) => b.changed).map((b) => ({ r, b })));
  const dateNow = date ?? resultDate;
  const dateError = dateNow && dateNow > today ? "Still to come" : dateNow && startDate && dateNow < startDate ? "Before the exam" : null;
  const changes = rollChanges.length + markChanges.length + (dateNow === resultDate ? 0 : 1);
  const wrong = [
    ...(dateError ? [`Result date: ${dateError.toLowerCase()}`] : []),
    ...list.flatMap((r) => [
      ...(r.rollError ? [`${r.name}, exam roll no.: ${r.rollError.toLowerCase()}`] : []),
      ...r.boxes.flatMap((b) => (b.error ? [`${r.name}, ${b.paper.title}: ${b.error}`] : [])),
    ]),
  ];
  const openPapers = papers.filter((p) => p.open && rows.some((r) => r.cells[p.scheduleId]));
  const editable = canType || openPapers.length > 0;
  const boxesDue = list.reduce((sum, r) => sum + (r.kept === null ? r.boxes.length : 0), 0);
  const boxesDone = boxesDue - list.reduce((sum, r) => sum + r.left, 0);
  useLeaveWarning(changes > 0 && !pending, "What you typed is not saved. Leave without saving?");

  const type = (next: Record<string, string>) => {
    setResult(null);
    setTyped((old) => ({ ...old, ...next }));
  };
  const choose = (next: Show) => {
    setShow(next);
    setGroup(next === "all" ? null : new Set(groups[next].map((r) => r.enrollmentId)));
  };

  /** Enter and the arrows go down and up a column; Tab goes along a student. */
  const move = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const own = e.currentTarget;
    const column = [...own.closest("table")!.querySelectorAll<HTMLInputElement>(`input[data-col="${own.dataset.col}"]`)];
    const next = column[column.indexOf(own) + step];
    next?.focus();
    next?.select();
  };
  /** A table copied from Excel goes in from the box it is pasted in, down and to the right. */
  const paste = (e: ClipboardEvent<HTMLInputElement>, enrollmentId: number, column: Column) => {
    const table = pastedTable(e.clipboardData.getData("text"));
    if (!table) return;
    e.preventDefault();
    const columns: Column[] = ["roll", ...papers.map((p) => p.scheduleId)];
    const right = columns.slice(columns.indexOf(column));
    const down = shown.slice(shown.findIndex((r) => r.enrollmentId === enrollmentId));
    const next: Record<string, string> = {};
    let lost = 0;
    table.forEach((line, i) =>
      line.forEach((text, j) => {
        const r = down[i];
        const col = right[j];
        const fits = r && col !== undefined && (col === "roll" ? canType : r.boxes.some((b) => b.paper.scheduleId === col && b.editable));
        if (fits) next[key(r.enrollmentId, col)] = text;
        else if (text !== "") lost += 1;
      }),
    );
    type(next);
    if (lost > 0) setResult({ ok: false, text: `${plural(lost, "value")} did not fit into the table.` });
  };

  const save = (submit: boolean) =>
    start(async () => {
      const sent = { typed, date };
      const res = await saveBoardAction(
        {
          examId,
          resultDate: dateNow === resultDate ? null : { value: dateNow, was: resultDate },
          rolls: rollChanges.map((r) => ({ enrollmentId: r.enrollmentId, roll: r.roll, was: r.rollWas })),
          papers: papers.flatMap((p) => {
            const entries = markChanges.filter((c) => c.b.paper.scheduleId === p.scheduleId).map(({ r, b }) => ({ enrollmentId: r.enrollmentId, mark: b.mark, note: b.note, was: b.was }));
            return entries.length ? [{ scheduleId: p.scheduleId, entries }] : [];
          }),
        },
        submit,
      );
      setAsking(false);
      if (res.ok && submit) choose("all");
      setResult({ ok: res.ok, text: res.error ?? (submit ? `Marks submitted: ${plural(res.submitted, "paper")}.` : "Saved.") });
      // Also after a mistake: what somebody else saved meanwhile comes in, what is typed stays.
      start(() => {
        router.refresh();
        if (!res.saved) return;
        setTyped((now) => Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== sent.typed[k])));
        setDate((now) => (now === sent.date ? null : now));
      });
    });
  const submit = () => {
    if (wrong.length) return setResult({ ok: false, text: `Correct first: ${wrong[0]}` });
    if (groups.open.length) {
      choose("open");
      setSearch("");
      return setResult({ ok: false, text: `${plural(groups.open.length, "student")} with marks missing. Type the marks, or ${ABSENT} for absent.` });
    }
    setResult(null);
    setAsking(true);
  };
  const pill = (which: Show, label: string) =>
    which === "all" || groups[which].length > 0 || show === which ? (
      <button key={which} type="button" aria-pressed={show === which} onClick={() => choose(which)}>
        {label} {groups[which].length}
      </button>
    ) : null;

  return (
    <div className={s.stack}>
      <section className={`${s.card} ${s.rise}`}>
        <div className={x.boardBar}>
          <label className={x.boardDate}>
            <span className={s.label}>Result date</span>
            {canType ? (
              <input
                type="date"
                className={s.input}
                value={dateNow}
                min={startDate ?? undefined}
                max={today}
                aria-invalid={dateError !== null || undefined}
                onChange={(e) => {
                  setResult(null);
                  setDate(e.target.value);
                }}
              />
            ) : (
              <span className={x.still}>{resultDate ? formatIndiaDate(resultDate) : "–"}</span>
            )}
            {dateError ? <small>{dateError}</small> : null}
          </label>
          <div className={a.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              className={s.input}
              value={search}
              placeholder="Find a student: name or number"
              aria-label="Find a student"
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className={x.pair} role="group" aria-label="Show">
            {pill("all", "All")}
            {pill("open", "Marks missing")}
            {pill("below", "Below pass")}
          </div>
        </div>
        <div className={x.boardWrap}>
          <table className={`${x.results} ${x.board}`}>
            <thead>
              <tr>
                <th scope="col">Student</th>
                <th scope="col" data-roll="">
                  Exam roll no.
                </th>
                {papers.map((p) => (
                  <th key={p.scheduleId} scope="col" data-paper="">
                    <Link href={`/exams/${examId}/papers/${p.scheduleId}`} prefetch={false} title="Notes, print and Excel">
                      {p.title}
                    </Link>
                    {p.type ? <small>{p.type}</small> : null}
                    <small>
                      of {p.maxMarks}, pass {p.passMarks}
                    </small>
                    {p.submitted ? <small>Submitted</small> : p.open ? null : p.examDate && p.examDate > today ? <small>On {formatIndiaDate(p.examDate)}</small> : null}
                  </th>
                ))}
                <th scope="col" data-total="">
                  Total
                </th>
                <th scope="col" data-result="">
                  Result
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.enrollmentId}>
                  <th scope="row">
                    {r.name}
                    <small>{r.number}</small>
                    {r.kept ? <small className={x.look}>{r.kept}</small> : null}
                  </th>
                  <td data-label="Exam roll no.">
                    {canType ? (
                      <input
                        className={s.input}
                        maxLength={40}
                        autoComplete="off"
                        value={r.roll}
                        data-col="roll"
                        data-changed={r.roll.trim() === r.rollWas ? undefined : ""}
                        aria-invalid={r.rollError !== null || undefined}
                        aria-label={`Exam roll no., ${r.name}`}
                        onChange={(e) => type({ [key(r.enrollmentId, "roll")]: e.target.value })}
                        onKeyDown={move}
                        onPaste={(e) => paste(e, r.enrollmentId, "roll")}
                      />
                    ) : (
                      r.roll || "–"
                    )}
                    {r.rollError ? <small className={x.bad}>{r.rollError}</small> : null}
                  </td>
                  {papers.map((p) => {
                    const b = r.boxes.find((o) => o.paper.scheduleId === p.scheduleId);
                    return (
                      <td key={p.scheduleId} data-paper="" data-label={p.type ? `${p.title}, ${p.type}` : p.title} data-none={b ? undefined : ""}>
                        {!b ? null : b.editable ? (
                          <input
                            className={s.input}
                            inputMode="decimal"
                            maxLength={6}
                            autoComplete="off"
                            value={b.mark}
                            data-col={p.scheduleId}
                            data-changed={b.changed ? "" : undefined}
                            data-below={b.outcome === "fail" || b.outcome === "absent" ? "" : undefined}
                            aria-invalid={b.error !== null || undefined}
                            aria-label={`${p.title}, ${r.name}`}
                            onChange={(e) => type({ [key(r.enrollmentId, p.scheduleId)]: e.target.value })}
                            onBlur={() => b.outcome === "absent" && b.mark !== ABSENT && type({ [key(r.enrollmentId, p.scheduleId)]: ABSENT })}
                            onKeyDown={move}
                            onPaste={(e) => paste(e, r.enrollmentId, p.scheduleId)}
                          />
                        ) : (
                          <b data-below={b.outcome === "fail" || b.outcome === "absent" ? "" : undefined}>{b.mark || "–"}</b>
                        )}
                        {b?.error ? <small className={x.bad}>{b.error}</small> : b?.doubt ? <small className={x.look}>{b.doubt}</small> : null}
                      </td>
                    );
                  })}
                  <td data-label="Total" data-total="">
                    {r.boxes.some((b) => b.outcome !== "pending") ? (
                      <>
                        {num(r.total)} of {r.max}
                        {r.left === 0 && r.max > 0 ? <small>{num((r.total / r.max) * 100)}%</small> : null}
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td data-label="Result" data-result="">
                    {r.outcome === "pending" ? <span className={x.left}>{r.left} missing</span> : <OutcomePill outcome={r.outcome} />}
                  </td>
                </tr>
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={papers.length + 4}>No student found</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {openPapers.length > 0 || passNote ? (
          <p className={x.note}>{[...(openPapers.length > 0 ? [`${ABSENT} for absent. You can paste a whole table from Excel.`] : []), ...(passNote ? [passNote] : [])].join(" ")}</p>
        ) : null}
      </section>

      {editable || result ? (
        <div className={x.saveBar}>
          {result ? (
            <div className={`${s.banner} ${result.ok ? s.bannerOk : s.bannerError}`} role={result.ok ? "status" : "alert"}>
              {result.text}
            </div>
          ) : null}
          {editable ? (
            <div>
              <span>
                {[
                  `${boxesDone} of ${boxesDue} marks entered`,
                  ...(wrong.length ? [`${wrong.length} to correct`] : []),
                  ...(changes ? [`${plural(changes, "change")} not saved`] : []),
                ].join(" · ")}
              </span>
              <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending || changes === 0 || wrong.length > 0} onClick={() => save(false)}>
                {pending && !asking ? "Saving…" : "Save"}
              </button>
              {openPapers.length > 0 ? (
                <button type="button" className={`${s.button} ${s.primary}`} disabled={pending} onClick={submit}>
                  Submit marks
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {asking ? (
        <SkyDialog title="Submit these marks?" onClose={() => setAsking(false)}>
          <p>
            {plural(openPapers.length, "paper")}, {plural(list.filter((r) => r.kept === null).length, "student")}. Then check the Results tab and publish.
          </p>
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog} disabled={pending}>
              Back
            </button>
            <button type="button" className={`${s.button} ${s.primary}`} onClick={() => save(true)} disabled={pending} aria-busy={pending}>
              {pending ? "Submitting…" : "Submit"}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </div>
  );
}
