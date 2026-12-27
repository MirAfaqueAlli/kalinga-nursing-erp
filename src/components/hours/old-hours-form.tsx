"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition, type KeyboardEvent } from "react";

import a from "@/components/admissions/admissions.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { findsStudent } from "@/lib/attendance-records-rules";
import type { OldHoursInput } from "@/lib/hours-sheet";
import { hoursText } from "@/lib/hours-sheet-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { cellOf, enteredFrom, type OldPart, type OldStudent, type OldSubject } from "@/lib/old-hours-rules";

import h from "./hours.module.css";

type Result = { ok: true; changed: number } | { ok: false; error: string };

const shown = (n: number) => (n > 0 ? String(n) : "");
const same = (text: string, was: number) => text.trim() === shown(was) || (text.trim() !== "" && Number(text) === was);

/** Hours from before the ERP: a box per student and part of one subject. */
export function OldHoursForm({
  place,
  subject,
  students,
  save,
}: {
  place: Pick<OldHoursInput, "batchId" | "yearNo">;
  subject: OldSubject;
  students: OldStudent[];
  save: (input: OldHoursInput) => Promise<Result>;
}) {
  const router = useRouter();
  const { ccId, parts } = subject;
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [everyone, setEveryone] = useState<Record<number, string>>({});
  /** Boxes "Fill" left alone, by part. */
  const [kept, setKept] = useState<Record<number, number>>({});
  const [search, setSearch] = useState("");
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const reasonBox = useRef<HTMLInputElement>(null);

  const key = (studentId: number, componentId: number) => `${studentId}:${componentId}`;
  const textOf = (x: OldStudent, p: OldPart) => typed[key(x.studentId, p.componentId)] ?? shown(cellOf(x, ccId, p.componentId).typed);
  const entries = students.flatMap((x) =>
    parts.flatMap((p) => {
      const was = cellOf(x, ccId, p.componentId).typed;
      const text = textOf(x, p);
      return same(text, was) ? [] : [{ studentId: x.studentId, ccId, componentId: p.componentId, text, was }];
    }),
  );
  useLeaveWarning(entries.length > 0 && !pending, "The hours you typed are not saved. Leave without saving?");

  const from = enteredFrom(subject, students);
  const found = students.filter((x) => findsStudent(search.trim(), { name: x.name, numbers: [x.rollNo, x.admissionNo, x.regNo] }));

  const type = (next: Record<string, string>) => {
    setResult(null);
    setTyped((old) => ({ ...old, ...next }));
  };
  /** Into the empty boxes; into the others only when asked again. */
  const fill = (p: OldPart, all: boolean) => {
    const text = (everyone[p.componentId] ?? "").trim();
    if (!text) return;
    const others = all ? [] : students.filter((x) => textOf(x, p).trim() !== "" && !same(textOf(x, p), Number(text)));
    type(Object.fromEntries(students.filter((x) => !others.includes(x)).map((x) => [key(x.studentId, p.componentId), text])));
    setKept((old) => ({ ...old, [p.componentId]: others.length }));
  };

  /** Enter and the arrows go up and down a column, as on a paper list. */
  const move = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "Enter" ? (e.shiftKey ? -1 : 1) : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const own = e.currentTarget;
    const column = [...own.closest("table")!.querySelectorAll<HTMLInputElement>(`input[data-part="${own.dataset.part}"]`)];
    const next = column[column.indexOf(own) + step];
    if (next) {
      next.focus();
      next.select();
    } else if (e.key === "Enter" && step === 1) reasonBox.current?.focus();
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (entries.length === 0) return;
        start(async () => {
          const res = await save({ ...place, reason, entries });
          setResult(res);
          if (res.ok) {
            setReason("");
            setEveryone({});
            setKept({});
            router.refresh();
          }
        });
      }}
    >
      <div className={h.oldBar}>
        <div className={a.search}>
          <Search size={15} aria-hidden />
          <input
            type="search"
            className={s.input}
            value={search}
            placeholder="Find a student: name or number"
            aria-label="Find a student"
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
        </div>
        {from.length > 0 ? (
          <ul>
            {from.map((x, i) => (
              <li key={i}>
                <b>{x.names.length <= 2 ? x.names.join(", ") : `${x.names.length} students`}:</b> {x.reason}
                <small>{[x.by, x.on && formatIndiaDate(x.on)].filter(Boolean).join(", ")}</small>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className={s.tableWrap}>
        <table className={h.old}>
          <thead>
            <tr>
              <th scope="col">Student</th>
              {parts.map((p) => (
                <th key={p.componentId} scope="col">
                  {p.label}
                  <small>{hoursText(p.needed)} h needed</small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {search.trim() ? null : (
              <tr className={h.everyone}>
                <th scope="row">All students</th>
                {parts.map((p) => {
                  const left = kept[p.componentId] ?? 0;
                  return (
                    <td key={p.componentId}>
                      <input
                        className={s.input}
                        inputMode="decimal"
                        value={everyone[p.componentId] ?? ""}
                        onChange={(e) => {
                          setEveryone({ ...everyone, [p.componentId]: e.target.value });
                          setKept({ ...kept, [p.componentId]: 0 });
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          fill(p, false);
                        }}
                        aria-label={`${p.label} hours for all students`}
                      />
                      <button
                        type="button"
                        className={`${s.button} ${s.ghost} ${s.small}`}
                        disabled={!everyone[p.componentId]?.trim()}
                        onClick={() => fill(p, false)}
                      >
                        Fill
                      </button>
                      {left > 0 ? (
                        <small role="status">
                          {left} {left === 1 ? "box" : "boxes"} already had hours and stayed the same.{" "}
                          <button type="button" className={h.replace} onClick={() => fill(p, true)}>
                            Replace {left === 1 ? "it" : "them"} too
                          </button>
                        </small>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            )}
            {found.map((x) => (
              <tr key={x.studentId}>
                <th scope="row">
                  {x.name}
                  <small>{x.rollNo ?? x.admissionNo}</small>
                </th>
                {parts.map((p) => {
                  const cell = cellOf(x, ccId, p.componentId);
                  const text = textOf(x, p);
                  return (
                    <td key={p.componentId}>
                      <input
                        className={s.input}
                        inputMode="decimal"
                        value={text}
                        data-part={p.componentId}
                        data-changed={same(text, cell.typed) ? undefined : ""}
                        onChange={(e) => type({ [key(x.studentId, p.componentId)]: e.target.value })}
                        onKeyDown={move}
                        aria-label={`${x.name}, ${p.label} hours before the ERP`}
                      />
                      {cell.counted > 0 ? <small>+ {hoursText(cell.counted)} h from attendance</small> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
            {found.length === 0 ? (
              <tr>
                <td colSpan={parts.length + 1}>No student found</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className={h.save}>
        {result ? (
          <p className={`${s.banner} ${result.ok ? s.bannerOk : s.bannerError}`} role={result.ok ? "status" : "alert"}>
            {result.ok ? "Hours saved." : result.error}
          </p>
        ) : null}
        <label>
          <span className={s.label}>Where are these hours from?</span>
          <input
            ref={reasonBox}
            className={s.input}
            value={reason}
            maxLength={250}
            onChange={(e) => setReason(e.target.value)}
            placeholder="For example: old attendance register"
          />
        </label>
        <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending || entries.length === 0} aria-busy={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
