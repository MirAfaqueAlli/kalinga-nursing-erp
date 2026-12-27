"use client";

import { useState } from "react";

import { inputCls, labelCls } from "@/components/clinical/training-ui";
import { splitChosen } from "@/lib/subject-rules";

type Person = { staffId: number; name: string; employeeCode: string };
type Course = { ccId: number; yearNo: number; code: string; title: string; clinicalHours: number };

/** Choices for a posting's supervisor: the subject's clinical teachers first, everyone else below. */
export function SupervisorOptions({
  supervisors,
  teachers,
  subject,
}: {
  supervisors: readonly Person[];
  /** Staff ids of those who teach the subject's clinical part. */
  teachers: readonly number[];
  subject: string | null;
}) {
  const { first, rest } = splitChosen(supervisors, teachers);
  const option = (p: Person) => (
    <option key={p.staffId} value={p.staffId}>
      {p.name} ({p.employeeCode})
    </option>
  );
  if (first.length === 0) return <>{rest.map(option)}</>;
  return (
    <>
      <optgroup label={subject ? `Clinical teachers of ${subject}` : "Clinical teachers of the subject"}>{first.map(option)}</optgroup>
      {rest.length > 0 ? <optgroup label="Everyone else">{rest.map(option)}</optgroup> : null}
    </>
  );
}

/** The course of a new rotation and its supervisor; the course decides who is offered first. */
export function CourseSupervisorFields({
  courses,
  supervisors,
  clinicalTeachers,
  hint,
}: {
  courses: readonly Course[];
  supervisors: readonly Person[];
  /** Clinical teachers by `ccId`. */
  clinicalTeachers: Record<number, number[]>;
  hint: string;
}) {
  const [ccId, setCcId] = useState("");
  const [supervisor, setSupervisor] = useState("");
  const course = courses.find((c) => String(c.ccId) === ccId) ?? null;
  return (
    <>
      <div>
        <label htmlFor="ccId" className={labelCls}>
          Course the hours count toward
        </label>
        <select id="ccId" name="ccId" className={inputCls} value={ccId} onChange={(e) => setCcId(e.target.value)}>
          <option value="">None (hours shown only in the clinical record)</option>
          {courses.map((c) => (
            <option key={c.ccId} value={c.ccId}>
              Y{c.yearNo} · {c.code} {c.title}
              {c.clinicalHours > 0 ? ` — ${c.clinicalHours} clinical h` : ""}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="supervisorStaffId" className={labelCls}>
          Supervisor (clinical instructor)
        </label>
        <select
          id="supervisorStaffId"
          name="supervisorStaffId"
          className={inputCls}
          value={supervisor}
          onChange={(e) => setSupervisor(e.target.value)}
        >
          <option value="">Not assigned yet</option>
          <SupervisorOptions
            supervisors={supervisors}
            teachers={course ? (clinicalTeachers[course.ccId] ?? []) : []}
            subject={course?.title ?? null}
          />
        </select>
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      </div>
    </>
  );
}
