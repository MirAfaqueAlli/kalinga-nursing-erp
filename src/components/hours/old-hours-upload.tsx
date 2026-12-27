"use client";

import { Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import u from "@/components/import/import.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import type { OldHoursInput } from "@/lib/hours-sheet";
import { hoursText } from "@/lib/hours-sheet-rules";
import type { OldStudent, OldSubject, ReadSheet } from "@/lib/old-hours-rules";

import h from "./hours.module.css";

type Place = Pick<OldHoursInput, "batchId" | "yearNo">;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Old hours from Excel: the sheet to fill in, the file, what was read, and only then saving. */
export function OldHoursUpload({
  place,
  subjects,
  students,
  sheetHref,
  listHref,
  read,
  save,
}: {
  place: Place;
  subjects: OldSubject[];
  students: OldStudent[];
  sheetHref: string;
  listHref: string;
  read: (place: Place, form: FormData) => Promise<ReadSheet>;
  save: (input: OldHoursInput) => Promise<{ ok: true; changed: number } | { ok: false; error: string }>;
}) {
  const [file, setFile] = useState<string | null>(null);
  const [sheet, setSheet] = useState<ReadSheet | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [pending, start] = useTransition();

  const entries = sheet?.ok ? sheet.entries : [];
  const problems = sheet?.ok ? sheet.problems : [];
  const ready = entries.length > 0 && problems.length === 0;
  useLeaveWarning(ready && saved === null && !pending, "The hours in the file are not saved. Leave without saving?");

  const choose = (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen.name);
    setSheet(null);
    setError(null);
    start(async () => {
      const form = new FormData();
      form.set("file", chosen);
      try {
        setSheet(await read(place, form));
      } catch {
        // Too large to be sent, or no connection.
        setSheet({ ok: false, error: "The file could not be sent. It may be larger than 2 MB, or there is no internet." });
      }
    });
  };

  if (saved !== null) {
    return (
      <div className={`${s.banner} ${s.bannerOk}`} role="status">
        Hours saved for {count(new Set(entries.map((x) => x.studentId)).size, "student", "students")}.{" "}
        <Link href={listHref} className={h.seeThem}>
          Back to the subjects
        </Link>
      </div>
    );
  }

  const columns = subjects.flatMap((x) =>
    x.parts.filter((p) => entries.some((e) => e.ccId === x.ccId && e.componentId === p.componentId)).map((p) => ({ ...p, ccId: x.ccId, title: x.title })),
  );
  const people = students.filter((x) => entries.some((e) => e.studentId === x.studentId));
  const replaced = entries.filter((e) => e.was > 0).length;

  return (
    <>
      <section className={`${s.card} ${u.card}`}>
        <div className={u.top}>
          <p className={h.none}>The sheet has the names and subjects in it. Fill in the hours and upload it here.</p>
          <a href={sheetHref} className={`${s.button} ${s.ghost} ${s.small}`} download>
            <Download size={15} aria-hidden /> Download the sheet
          </a>
        </div>
        <label className={`${u.drop} ${file ? u.dropPicked : ""}`}>
          {file ? <FileSpreadsheet size={28} aria-hidden /> : <UploadCloud size={28} aria-hidden />}
          <strong>{file ?? "Drop the filled sheet here or choose it"}</strong>
          <span>{pending && !sheet ? "Reading…" : file ? "Choose again to use another file." : "Excel (.xlsx)"}</span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Filled sheet"
            disabled={pending}
            onChange={(e) => {
              choose(e.currentTarget.files?.[0]);
              // The same file can be chosen again after it was corrected.
              e.currentTarget.value = "";
            }}
          />
        </label>
      </section>

      {sheet && !sheet.ok ? (
        <div className={`${s.banner} ${s.bannerError} ${h.below}`} role="alert">
          {sheet.error}
        </div>
      ) : null}

      {problems.length > 0 ? (
        <section className={`${s.card} ${h.card} ${h.problems}`} role="alert">
          <h2>{count(problems.length, "thing", "things")} to correct in the file</h2>
          <p>Nothing is saved yet. Correct the file and choose it again.</p>
          <ul>
            {problems.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {sheet?.ok && problems.length === 0 && entries.length === 0 ? (
        <div className={`${s.banner} ${s.bannerError} ${h.below}`} role="alert">
          {sheet.same > 0 ? "The hours in this file are already saved. There is nothing new." : "There are no hours in this file yet."}
        </div>
      ) : null}

      {ready ? (
        <form
          noValidate
          className={`${s.card} ${h.card}`}
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              setError(null);
              try {
                const res = await save({ ...place, reason, entries });
                if (res.ok) setSaved(res.changed);
                else setError(res.error);
              } catch {
                setError("The hours could not be saved. Try again.");
              }
            });
          }}
        >
          <div className={st.head}>
            <h2>
              Check: hours of {count(people.length, "student", "students")} in {count(new Set(columns.map((c) => c.ccId)).size, "subject", "subjects")}
              {replaced > 0 ? `, ${count(replaced, "box", "boxes")} changed` : ""}
            </h2>
          </div>
          <div className={s.tableWrap}>
            <table className={h.check}>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  {columns.map((c) => (
                    <th key={`${c.ccId}:${c.componentId}`} scope="col">
                      {c.title}
                      <small>{c.label}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {people.map((x) => (
                  <tr key={x.studentId}>
                    <th scope="row">
                      {x.name}
                      <small>{x.rollNo ?? x.admissionNo}</small>
                    </th>
                    {columns.map((c) => {
                      const e = entries.find((y) => y.studentId === x.studentId && y.ccId === c.ccId && y.componentId === c.componentId);
                      return (
                        <td key={`${c.ccId}:${c.componentId}`}>
                          {e ? hoursText(Number(e.text)) : null}
                          {e && e.was > 0 ? <small>was {hoursText(e.was)}</small> : null}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={h.save}>
            {error ? (
              <p className={`${s.banner} ${s.bannerError}`} role="alert">
                {error}
              </p>
            ) : null}
            <label>
              <span className={s.label}>Where are these hours from?</span>
              <input
                className={s.input}
                value={reason}
                maxLength={250}
                onChange={(e) => setReason(e.target.value)}
                placeholder="For example: old attendance register"
              />
            </label>
            <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      ) : null}
    </>
  );
}
