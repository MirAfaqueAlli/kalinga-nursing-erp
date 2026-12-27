"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { SkyCancel } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { timesProblem } from "@/lib/attendance-day-rules";

type Props = {
  subjects: Array<{ offeringId: number; batchId: number; title: string }>;
  batches: Array<{ batchId: number; name: string }>;
  sections: Array<{ sectionId: number; batchId: number; name: string }>;
  types: Array<{ code: string; label: string }>;
  date: string;
  today: string;
};

/** Asks which class was held outside the timetable, then opens its register. */
export function ExtraClassForm({ subjects, batches, sections, types, date, today }: Props) {
  const router = useRouter();
  const [batchId, setBatchId] = useState(batches.length === 1 ? batches[0].batchId : 0);
  const [error, setError] = useState<string | null>(null);
  const own = sections.filter((x) => x.batchId === batchId);

  return (
    <form
      className={r.dialogForm}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const of = (name: string) => String(data.get(name) ?? "");
        const wrong = timesProblem(of("startTime"), of("endTime"));
        setError(wrong);
        if (wrong) return;
        const q = new URLSearchParams({
          offeringId: of("offeringId"),
          date: of("date"),
          startTime: of("startTime"),
          endTime: of("endTime"),
          sessionType: of("sessionType"),
        });
        if (of("sectionId")) q.set("sectionId", of("sectionId"));
        router.push(`/attendance/take?${q}`);
      }}
    >
      <div className={r.field}>
        <label className={s.label} htmlFor="extra-batch">
          Batch
        </label>
        <select
          id="extra-batch"
          className={s.select}
          value={batchId || ""}
          onChange={(e) => setBatchId(Number(e.target.value))}
          required
        >
          <option value="">Choose</option>
          {batches.map((b) => (
            <option key={b.batchId} value={b.batchId}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      <div className={r.field}>
        <label className={s.label} htmlFor="extra-subject">
          Subject
        </label>
        <select key={batchId} id="extra-subject" name="offeringId" className={s.select} defaultValue="" required>
          <option value="">Choose</option>
          {subjects
            .filter((x) => x.batchId === batchId)
            .map((x) => (
              <option key={x.offeringId} value={x.offeringId}>
                {x.title}
              </option>
            ))}
        </select>
      </div>
      {own.length > 0 ? (
        <div className={r.field}>
          <label className={s.label} htmlFor="extra-section">
            Students
          </label>
          <select key={batchId} id="extra-section" name="sectionId" className={s.select} defaultValue="">
            <option value="">Whole batch</option>
            {own.map((x) => (
              <option key={x.sectionId} value={x.sectionId}>
                Section {x.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className={r.fields}>
        <div>
          <label className={s.label} htmlFor="extra-date">
            Day
          </label>
          <input id="extra-date" type="date" name="date" defaultValue={date} max={today} required className={s.input} />
        </div>
        <div>
          <label className={s.label} htmlFor="extra-type">
            Type
          </label>
          <select id="extra-type" name="sessionType" className={s.select} defaultValue={types[0]?.code} required>
            {types.map((t) => (
              <option key={t.code} value={t.code}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={r.fields} style={{ marginTop: 14 }}>
        <div>
          <label className={s.label} htmlFor="extra-start">
            Starts
          </label>
          <input id="extra-start" type="time" name="startTime" required className={s.input} />
        </div>
        <div>
          <label className={s.label} htmlFor="extra-end">
            Ends
          </label>
          <input id="extra-end" type="time" name="endTime" required className={s.input} />
        </div>
      </div>
      {error ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 18 }} role="alert">
          {error}
        </div>
      ) : null}
      <div className={s.dialogActions}>
        <SkyCancel />
        <button type="submit" className={`${s.button} ${s.primary}`}>
          Mark students
        </button>
      </div>
    </form>
  );
}
