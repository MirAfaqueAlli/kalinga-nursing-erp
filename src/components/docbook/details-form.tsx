"use client";

import { useActionState, useState, useTransition } from "react";

import { saveDocbookDetailsAction } from "@/app/(app)/students/docbook-actions";
import a from "@/components/admissions/admissions.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";

import x from "./docbook.module.css";

export type DetailsYear = {
  yearNo: number;
  label: string;
  /** Study leave from the calendar, in words. */
  studyLeave: string[];
  remark: string;
  parts: Array<{ part: 1 | 2; label: string; rank: string }>;
};
export type Details = {
  studentId: number;
  registrationNo: string;
  registeredOn: string;
  completedOn: string;
  monetaryHelp: string;
  activities: string;
  awards: string;
  years: DetailsYear[];
};

/** What the docbook asks for and is written nowhere else. Read only without the right to edit. */
export function DocbookDetailsForm({ d, today, canEdit }: { d: Details; today: string; canEdit: boolean }) {
  const [state, run] = useActionState(saveDocbookDetailsAction, null);
  const [pending, start] = useTransition();
  const [dirty, setDirty] = useState(false);
  useLeaveWarning((dirty || state?.ok === false) && !pending, "What you typed is not saved. Leave without saving?");

  const area = (name: "monetaryHelp" | "activities" | "awards", label: string, note?: string) => (
    <label>
      <span className={s.label}>{label}</span>
      <textarea name={name} rows={2} maxLength={500} defaultValue={d[name]} readOnly={!canEdit} className={`${s.textarea} ${x.area}`} />
      {note ? <small className={x.hint}>{note}</small> : null}
    </label>
  );
  const day = (name: "registeredOn" | "completedOn", label: string) => (
    <label>
      <span className={s.label}>{label}</span>
      <input type="date" name={name} max={today} defaultValue={d[name]} readOnly={!canEdit} className={s.input} />
    </label>
  );

  return (
    <form
      className={a.stack}
      onChange={() => setDirty(true)}
      // Not `action=`: React would empty the form after a refusal.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(() => run(data));
        setDirty(false);
      }}
    >
      <input type="hidden" name="studentId" value={d.studentId} />
      <section className={`${s.card} ${s.rise}`}>
        <div className={`${a.cardHead} ${st.pad}`}>
          <h2>Years</h2>
        </div>
        <table className={x.years}>
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col">Study leave</th>
              <th scope="col">Remark on leave</th>
              <th scope="col">Rank</th>
            </tr>
          </thead>
          <tbody>
            {d.years.map((y) => (
              <tr key={y.yearNo}>
                <th scope="row">{y.label}</th>
                <td data-label="Study leave">{y.studyLeave.length ? y.studyLeave.map((t) => <span key={t}>{t}</span>) : "–"}</td>
                <td data-label="Remark on leave">
                  {canEdit ? <input name={`remark_${y.yearNo}`} maxLength={255} defaultValue={y.remark} aria-label={`Remark on leave, ${y.label}`} className={s.input} /> : y.remark || "–"}
                </td>
                <td data-label="Rank">
                  <div className={x.ranks}>
                    {y.parts.map((p) =>
                      canEdit ? (
                        <label key={p.part}>
                          {y.parts.length > 1 ? <span>{p.label}</span> : null}
                          <input name={`rank_${y.yearNo}_${p.part}`} maxLength={20} defaultValue={p.rank} aria-label={`Rank, ${y.label} ${p.label}`} className={s.input} />
                        </label>
                      ) : (
                        <span key={p.part}>{[y.parts.length > 1 ? p.label : "", p.rank || "–"].filter(Boolean).join(" ")}</span>
                      ),
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={x.note}>Study leave comes from the Academic Calendar. Enter a rank only when the board gives one.</p>
      </section>
      <section className={`${s.card} ${s.cardPad} ${s.rise}`}>
        <div className={a.grid3}>
          <label>
            <span className={s.label}>Registration no.</span>
            <input name="registrationNo" maxLength={100} defaultValue={d.registrationNo} readOnly={!canEdit} className={s.input} />
          </label>
          {day("registeredOn", "Registration date")}
          {day("completedOn", "Completion date")}
        </div>
        <div className={`${a.grid3} ${a.gap}`}>
          {area("monetaryHelp", "Monetary help")}
          {area("activities", "Extracurricular activities")}
          {area("awards", "Special awards")}
        </div>
        {state && !pending && !dirty ? (
          <div className={`${s.banner} ${state.ok ? s.bannerOk : s.bannerError}`} style={{ marginTop: 18 }} role={state.ok ? "status" : "alert"}>
            {state.text}
          </div>
        ) : null}
        {canEdit ? (
          <div className={s.dialogActions}>
            <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        ) : null}
      </section>
    </form>
  );
}
