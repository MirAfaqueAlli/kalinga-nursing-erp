"use client";

import { Search, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type ClipboardEvent, type KeyboardEvent } from "react";

import { saveMarksAction } from "@/app/(app)/exams/actions";
import a from "@/components/admissions/admissions.module.css";
import { closeDialog, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { findsStudent } from "@/lib/attendance-records-rules";
import { ABSENT, pastedMarks, readMark, sameMark } from "@/lib/exam-marks-rules";

import x from "./exams.module.css";
import { OutcomePill } from "./outcome";

export type SheetRow = {
  enrollmentId: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  /** What this student has to reach. */
  passMarks: number;
  mark: string;
  note: string;
  /** Why the student may not write the paper; null when they may. */
  kept: string | null;
  /** The mark worked out from the clinical records, and what it is made of. */
  clinical: { mark: number | null; about: string[]; warn: string | null } | null;
};
type Show = "all" | "empty" | "below" | "absent";
type Typed = { mark?: string; note?: string };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The marks of one paper: typed like a list on paper, saved together, submitted when all are there. */
export function MarkSheet({
  scheduleId,
  subject,
  paper,
  rows,
  editable,
  clinical,
}: {
  scheduleId: number;
  subject: string;
  paper: { maxMarks: number };
  rows: SheetRow[];
  editable: boolean;
  /** Whether marks can come from the clinical records. */
  clinical: boolean;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState<Record<number, Typed>>({});
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  /** Who was in the chosen group when it was chosen: a row stays while its mark is typed. */
  const [group, setGroup] = useState<ReadonlySet<number> | null>(null);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const saveButton = useRef<HTMLButtonElement>(null);

  const list = rows.map((r) => {
    const mark = typed[r.enrollmentId]?.mark ?? r.mark;
    const note = typed[r.enrollmentId]?.note ?? r.note;
    return { ...r, mark, note, was: r.mark, changed: !sameMark(mark, r.mark) || note.trim() !== r.note, ...readMark(mark, { maxMarks: paper.maxMarks, passMarks: r.passMarks }) };
  });
  const writes = list.filter((r) => r.kept === null);
  const groups: Record<Show, typeof list> = {
    all: list,
    empty: writes.filter((r) => r.outcome === "pending"),
    below: writes.filter((r) => r.outcome === "fail"),
    absent: writes.filter((r) => r.outcome === "absent"),
  };
  const notes = editable || rows.some((r) => r.note !== "");
  const changes = list.filter((r) => r.changed);
  const wrong = list.filter((r) => r.error !== null);
  const fillable = clinical ? groups.empty.filter((r) => r.error === null && r.clinical?.mark != null) : [];
  const shown = list.filter(
    (r) => (group === null || group.has(r.enrollmentId)) && findsStudent(search.trim(), { name: r.name, numbers: [r.rollNo, r.admissionNo] }),
  );
  useLeaveWarning(changes.length > 0 && !pending, "The marks you typed are not saved. Leave without saving?");

  const type = (next: Record<number, Typed>) => {
    setResult(null);
    setTyped((old) => ({ ...old, ...Object.fromEntries(Object.entries(next).map(([id, v]) => [id, { ...old[Number(id)], ...v }])) }));
  };
  const choose = (next: Show) => {
    setShow(next);
    setGroup(next === "all" ? null : new Set(groups[next].map((r) => r.enrollmentId)));
  };

  /** Enter and the arrows go down and up the marks, as on a paper list. */
  const move = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const own = e.currentTarget;
    const column = [...own.closest("table")!.querySelectorAll<HTMLInputElement>("input[data-mark]")];
    const next = column[column.indexOf(own) + step];
    if (next) {
      next.focus();
      next.select();
    } else if (e.key === "Enter" && step === 1) saveButton.current?.focus();
  };
  /** A column copied from Excel goes down from the box it is pasted in. */
  const paste = (e: ClipboardEvent<HTMLInputElement>, from: number) => {
    const marks = pastedMarks(e.clipboardData.getData("text"));
    if (!marks) return;
    e.preventDefault();
    const boxes = shown.filter((r) => r.kept === null || r.was !== "");
    const at = boxes.findIndex((r) => r.enrollmentId === from);
    const into = boxes.slice(at, at + marks.length);
    type(Object.fromEntries(into.map((r, i) => [r.enrollmentId, { mark: marks[i] }])));
    if (marks.length > into.length) setResult({ ok: false, text: `${plural(marks.length - into.length, "mark")} did not fit: the list ends before.` });
  };
  const fill = () => type(Object.fromEntries(fillable.map((r) => [r.enrollmentId, { mark: String(r.clinical!.mark), note: r.note || "From clinical records" }])));

  const save = (submit: boolean) =>
    start(async () => {
      const res = await saveMarksAction({
        scheduleId,
        submit,
        entries: changes.map((r) => ({ enrollmentId: r.enrollmentId, mark: r.mark, note: r.note.slice(0, 255), was: r.was })),
      });
      setAsking(false);
      setResult(res.ok ? { ok: true, text: submit ? "Marks submitted." : `${plural(res.saved, "student")} saved.` } : { ok: false, text: res.error });
      // Also after a mistake: what somebody else saved meanwhile comes in, what is typed stays.
      start(() => {
        router.refresh();
        // What is saved is no longer "typed"; anything typed meanwhile stays.
        if (res.ok) setTyped((now) => Object.fromEntries(Object.entries(now).filter(([id, v]) => v.mark !== typed[Number(id)]?.mark || v.note !== typed[Number(id)]?.note)));
      });
    });
  const submit = () => {
    if (wrong.length) return setResult({ ok: false, text: `Correct first: ${wrong[0].name}, ${wrong[0].error}` });
    if (groups.empty.length) {
      choose("empty");
      setSearch("");
      return setResult({ ok: false, text: `${plural(groups.empty.length, "student")} without marks. Type the marks, or ${ABSENT} for absent.` });
    }
    setResult(null);
    setAsking(true);
  };

  const pill = (key: Show, label: string) =>
    key === "all" || groups[key].length > 0 || show === key ? (
      <button key={key} type="button" aria-pressed={show === key} onClick={() => choose(key)}>
        {label} {groups[key].length}
      </button>
    ) : null;

  return (
    <>
      <section className={`${s.card} ${s.rise}`}>
        <div className={x.sheetBar}>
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
            {pill("empty", "No marks")}
            {pill("below", "Below pass")}
            {pill("absent", "Absent")}
          </div>
          {editable && fillable.length > 0 ? (
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={fill}>
              <Sparkles size={15} aria-hidden /> Fill {fillable.length} from clinical records
            </button>
          ) : null}
        </div>
        <table className={x.sheet} data-edit={editable ? "" : undefined}>
          <thead>
            <tr>
              <th scope="col">Student</th>
              {clinical ? <th scope="col">Clinical records</th> : null}
              <th scope="col">Marks of {paper.maxMarks}</th>
              {editable ? <th scope="col">Absent</th> : null}
              <th scope="col">Result</th>
              {notes ? <th scope="col">Note</th> : null}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => {
              const box = editable && (r.kept === null || r.was !== "");
              const isAbsent = r.outcome === "absent";
              return (
                <tr key={r.enrollmentId}>
                  <th scope="row">
                    {r.name}
                    <small>{r.rollNo ?? r.admissionNo}</small>
                    {r.kept ? <small className={x.look}>{r.kept}</small> : null}
                  </th>
                  {clinical ? (
                    <td data-label="Clinical records">
                      {r.clinical?.mark != null ? <b>{r.clinical.mark}</b> : null}
                      {r.clinical?.about.map((t) => <small key={t}>{t}</small>)}
                      {r.clinical?.warn ? <small className={x.look}>{r.clinical.warn}</small> : null}
                    </td>
                  ) : null}
                  <td data-label="Marks">
                    {box ? (
                      <input
                        className={s.input}
                        inputMode="decimal"
                        maxLength={6}
                        autoComplete="off"
                        value={r.mark}
                        data-mark=""
                        data-changed={sameMark(r.mark, r.was) ? undefined : ""}
                        aria-invalid={r.error !== null || undefined}
                        aria-label={`Marks, ${r.name}`}
                        onChange={(e) => type({ [r.enrollmentId]: { mark: e.target.value } })}
                        onBlur={() => isAbsent && r.mark !== ABSENT && type({ [r.enrollmentId]: { mark: ABSENT } })}
                        onKeyDown={move}
                        onPaste={(e) => paste(e, r.enrollmentId)}
                      />
                    ) : (
                      <b>{r.mark || "–"}</b>
                    )}
                  </td>
                  {editable ? (
                    <td data-label="Absent">
                      {box ? (
                        <input
                          type="checkbox"
                          checked={isAbsent}
                          aria-label={`Absent, ${r.name}`}
                          onChange={(e) => type({ [r.enrollmentId]: { mark: e.target.checked ? ABSENT : "" } })}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td data-label="Result">
                    {r.error ? <small className={x.bad}>{r.error}</small> : <OutcomePill outcome={r.kept && r.mark === "" ? "not_permitted" : r.outcome} label={r.outcome === "fail" ? "Below pass" : undefined} />}
                  </td>
                  {notes ? (
                    <td data-label="Note">
                      {box ? (
                        <input
                          className={s.input}
                          value={r.note}
                          placeholder="Note"
                          maxLength={255}
                          aria-label={`Note, ${r.name}`}
                          onChange={(e) => type({ [r.enrollmentId]: { note: e.target.value } })}
                        />
                      ) : (
                        r.note
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
            {shown.length === 0 ? (
              <tr>
                <td colSpan={6}>No student found</td>
              </tr>
            ) : null}
          </tbody>
        </table>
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
                  `${writes.length - groups.empty.length} of ${writes.length} entered`,
                  ...(wrong.length ? [`${wrong.length} to correct`] : []),
                  ...(changes.length ? [`${changes.length} not saved`] : []),
                ].join(" · ")}
              </span>
              <button ref={saveButton} type="button" className={`${s.button} ${s.ghost}`} disabled={pending || changes.length === 0 || wrong.length > 0} onClick={() => save(false)}>
                {pending && !asking ? "Saving…" : "Save"}
              </button>
              <button type="button" className={`${s.button} ${s.primary}`} disabled={pending} onClick={submit}>
                Submit marks
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {asking ? (
        <SkyDialog title="Submit these marks?" onClose={() => setAsking(false)}>
          <p>
            {subject}: {[plural(writes.length, "student"), `${groups.below.length} below pass`, `${groups.absent.length} absent`].join(", ")}. After this only the exam office can open them again.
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
    </>
  );
}
