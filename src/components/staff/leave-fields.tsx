"use client";

import { useState } from "react";

import a from "@/components/admissions/admissions.module.css";
import sky from "@/components/sky/sky.module.css";
import st from "@/components/students/students.module.css";

export type LeaveChoice = {
  id: number;
  name: string;
  /** Days left; null without a limit. */
  left: number | null;
  /** Most days at a time; null: no limit. */
  most: number | null;
  notice: number;
  document: boolean;
  halfDay: boolean;
};

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The fields of a leave request; what the chosen kind of leave asks for shows under it. */
export function LeaveFields({ types }: { types: LeaveChoice[] }) {
  const [typeId, setTypeId] = useState(types[0]?.id ?? 0);
  const [half, setHalf] = useState(false);
  const [from, setFrom] = useState("");
  const type = types.find((t) => t.id === typeId) ?? types[0];
  const isHalf = half && type.halfDay;
  const asks = [
    type.left === null ? null : `${days(type.left)} left`,
    type.most === null ? null : `at most ${days(type.most)} at a time`,
    type.notice > 0 ? `ask ${days(type.notice)} before` : null,
  ].filter(Boolean);
  return (
    <>
      <label>
        <span className={sky.label}>Kind of leave</span>
        <select name="leaveTypeId" value={typeId} onChange={(e) => setTypeId(Number(e.target.value))} className={sky.select}>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {asks.length > 0 ? <p className={st.leaveGoes}>{asks.join(" · ")}</p> : null}
      <div className={`${a.grid2} ${a.gap}`}>
        <label>
          <span className={sky.label}>{isHalf ? "Day" : "First day"}</span>
          <input name="fromDate" type="date" required value={from} onChange={(e) => setFrom(e.target.value)} className={sky.input} />
        </label>
        {isHalf ? (
          <label>
            <span className={sky.label}>Which half</span>
            <select name="halfDaySlot" className={sky.select}>
              <option value="first_half">First half</option>
              <option value="second_half">Second half</option>
            </select>
          </label>
        ) : (
          <label>
            <span className={sky.label}>Last day</span>
            <input name="toDate" type="date" required min={from || undefined} className={sky.input} />
          </label>
        )}
      </div>
      {type.halfDay ? (
        <label className={`${sky.check} ${a.gap}`}>
          <input type="checkbox" name="halfDay" value="1" checked={half} onChange={(e) => setHalf(e.target.checked)} />
          <span>Half a day</span>
        </label>
      ) : null}
      <label className={a.gap} style={{ display: "block" }}>
        <span className={sky.label}>Reason</span>
        <input name="reason" required minLength={3} maxLength={255} className={sky.input} />
      </label>
      <label className={a.gap} style={{ display: "block" }}>
        <span className={sky.label}>Document{type.document ? "" : " (optional)"}</span>
        <input
          name="documentFile"
          type="file"
          required={type.document}
          accept="application/pdf,image/png,image/jpeg,image/webp"
          className={sky.input}
        />
      </label>
    </>
  );
}
