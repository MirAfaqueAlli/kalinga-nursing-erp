"use client";

import { useState } from "react";

import a from "@/components/admissions/admissions.module.css";
import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { later, minutesLong } from "@/lib/day-list-rules";
import { getIsoDayOfWeek, timesOverlap, WEEKDAYS } from "@/lib/timetable-rules";

import c from "./academics.module.css";

export type FormAction = (prev: { error: string } | null, formData: FormData) => Promise<{ error: string } | null>;

/** What the class windows need to know about a batch. */
export type ClassOptions = {
  returnTo: string;
  subjects: Array<{ offeringId: number; title: string; teacherIds: number[] }>;
  types: Array<{ valueId: number; code: string; label: string }>;
  teachers: Array<{ staffId: number; name: string }>;
  /** Only the teachers already chosen for a subject: somebody else chooses them. */
  ownOnly: boolean;
  sections: Array<{ sectionId: number; name: string }>;
  /** Everyone's classes of the year, to point out who is busy. */
  busy: Array<{ slotId: number; staffId: number; dayOfWeek: number; startTime: string; endTime: string }>;
  /** Minutes a class takes, by kind of class. */
  minutes: Record<number, number>;
  firstDay: string;
  lastDay: string;
};

export type ClassValue = {
  slotId: number;
  offeringId: number;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  staffId: number | null;
  slotTypeId: number | null;
  sectionId: number | null;
  validFrom: string | null;
  validTo: string | null;
  /** Not begun yet: its first day can move. */
  coming: boolean;
};

const hhmm = (t: string) => t.slice(0, 5);

function useClassFields(options: ClassOptions, start: { offeringId: number; staffId: number | null; startTime: string; endTime: string; slotTypeId: number | null }) {
  const [offeringId, setOffering] = useState(start.offeringId);
  const [staffId, setStaff] = useState(start.staffId ? String(start.staffId) : "");
  const [startTime, setStart] = useState(hhmm(start.startTime));
  const [endTime, setEnd] = useState(hhmm(start.endTime));
  const [typeId, setType] = useState(start.slotTypeId ?? options.types[0]?.valueId ?? 0);
  const long = minutesLong({ start: startTime, end: endTime });
  return {
    offeringId,
    setOffering,
    staffId,
    setStaff,
    startTime,
    endTime,
    setEnd,
    typeId,
    /** The end goes along: the class keeps its length, or gets the usual one. */
    setStart: (v: string) => {
      const m = long && long > 0 ? long : options.minutes[typeId];
      setStart(v);
      if (v && m) setEnd(later(v, m));
    },
    setType: (id: number) => {
      const m = options.minutes[id];
      setType(id);
      if (startTime && m && (!endTime || long === options.minutes[typeId])) setEnd(later(startTime, m));
    },
  };
}

/** Subject, time, teacher, kind and section: shared by weekly and extra classes. */
function ClassFields({
  options,
  f,
  day,
  slotId,
  sectionId,
  dayField,
}: {
  options: ClassOptions;
  f: ReturnType<typeof useClassFields>;
  day: number | null;
  slotId?: number;
  sectionId?: number | null;
  dayField: React.ReactNode;
}) {
  const mine = options.subjects.find((x) => x.offeringId === f.offeringId)?.teacherIds ?? [];
  const isBusy = (staffId: number) =>
    day !== null &&
    options.busy.some(
      (b) =>
        b.staffId === staffId &&
        b.slotId !== slotId &&
        b.dayOfWeek === day &&
        timesOverlap(b.startTime, b.endTime, f.startTime, f.endTime),
    );
  const option = (t: { staffId: number; name: string }) => (
    <option key={t.staffId} value={t.staffId}>
      {t.name}
      {isBusy(t.staffId) ? " (busy then)" : ""}
    </option>
  );
  const own = options.teachers.filter((t) => mine.includes(t.staffId));
  const current = options.busy.find((b) => b.slotId === slotId)?.staffId;
  const others = options.teachers.filter((t) => !mine.includes(t.staffId) && (!options.ownOnly || t.staffId === current));
  const nobody = options.ownOnly && f.offeringId > 0 && own.length + others.length === 0;
  const isFree = options.types.find((t) => t.valueId === f.typeId)?.code === "free";
  return (
    <>
      <label className={a.span2}>
        <span className={s.label}>Subject *</span>
        <select
          name="offeringId"
          required
          value={f.offeringId || ""}
          onChange={(e) => {
            const id = Number(e.target.value);
            f.setOffering(id);
            const teachers = options.subjects.find((x) => x.offeringId === id)?.teacherIds ?? [];
            f.setStaff(teachers.length === 1 ? String(teachers[0]) : "");
          }}
          className={s.select}
        >
          <option value="" disabled>
            Choose…
          </option>
          {options.subjects.map((x) => (
            <option key={x.offeringId} value={x.offeringId}>
              {x.title}
            </option>
          ))}
        </select>
      </label>
      {dayField}
      <label>
        <span className={s.label}>Starts *</span>
        <input
          type="time"
          name="startTime"
          required
          value={f.startTime}
          onChange={(e) => f.setStart(e.target.value)}
          className={s.input}
        />
      </label>
      <label>
        <span className={s.label}>Ends *</span>
        <input
          type="time"
          name="endTime"
          required
          value={f.endTime}
          onChange={(e) => f.setEnd(e.target.value)}
          className={s.input}
        />
      </label>
      <label>
        <span className={s.label}>Kind *</span>
        <select
          name="slotTypeId"
          required
          value={f.typeId}
          onChange={(e) => f.setType(Number(e.target.value))}
          className={s.select}
        >
          {options.types.filter((t) => t.code !== "free" || t.valueId === f.typeId).map((t) => (
            <option key={t.valueId} value={t.valueId}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className={options.sections.length > 0 ? undefined : a.span2}>
        <span className={s.label}>Teacher{isFree ? "" : " *"}</span>
        <select
          name="staffId"
          required={!isFree}
          value={f.staffId}
          onChange={(e) => f.setStaff(e.target.value)}
          className={s.select}
        >
          <option value="" disabled={!isFree}>
            {isFree ? "Nobody" : nobody ? "No teacher yet" : "Choose…"}
          </option>
          {own.length > 0 ? <optgroup label="Teaches this subject">{own.map(option)}</optgroup> : null}
          {others.length > 0 ? <optgroup label="Other teachers">{others.map(option)}</optgroup> : null}
        </select>
        {nobody ? <small>The Principal chooses this subject&apos;s teachers first.</small> : null}
      </label>
      {options.sections.length > 0 ? (
        <label>
          <span className={s.label}>For</span>
          <select name="sectionId" defaultValue={sectionId ?? ""} className={s.select}>
            <option value="">Whole batch</option>
            {options.sections.map((x) => (
              <option key={x.sectionId} value={x.sectionId}>
                Section {x.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  );
}

/** Add or change a weekly class. */
export function ClassForm({
  action,
  removeAction,
  options,
  value,
  at,
  sectionId,
  today,
}: {
  action: FormAction;
  removeAction?: FormAction;
  options: ClassOptions;
  value?: ClassValue;
  /** The empty place that was pressed. */
  at?: { dayOfWeek: number; startTime: string; endTime: string };
  sectionId?: number | null;
  today: string;
}) {
  const [day, setDay] = useState(value?.dayOfWeek ?? at?.dayOfWeek ?? 1);
  const [removing, setRemoving] = useState(false);
  const f = useClassFields(options, {
    offeringId: value?.offeringId ?? 0,
    staffId: value?.staffId ?? null,
    startTime: value?.startTime ?? at?.startTime ?? "",
    endTime: value?.endTime ?? at?.endTime ?? "",
    slotTypeId: value?.slotTypeId ?? null,
  });
  // A teacher who left stays out of the list, so someone else has to be chosen.
  const fields = f.staffId && !options.teachers.some((t) => String(t.staffId) === f.staffId) ? { ...f, staffId: "" } : f;

  if (value && removing && removeAction) {
    return (
      <KeepForm
        action={removeAction}
        submitLabel="Take it off"
        pendingLabel="Taking it off…"
        danger
        className={r.dialogForm}
      >
        <input type="hidden" name="returnTo" value={options.returnTo} />
        <input type="hidden" name="slotId" value={value.slotId} />
        <p>This class will no longer be held. Attendance already taken stays.</p>
      </KeepForm>
    );
  }
  const running = value && !value.coming;
  return (
    <KeepForm
      action={action}
      submitLabel={value ? "Save" : "Add class"}
      pendingLabel="Saving…"
      className={r.dialogForm}
    >
      <input type="hidden" name="returnTo" value={options.returnTo} />
      {value ? <input type="hidden" name="slotId" value={value.slotId} /> : null}
      <div className={a.grid2}>
        <ClassFields
          options={options}
          f={fields}
          day={day}
          slotId={value?.slotId}
          sectionId={value ? value.sectionId : sectionId}
          dayField={
            <label className={a.span2}>
              <span className={s.label}>Day *</span>
              <select
                name="dayOfWeek"
                value={day}
                onChange={(e) => setDay(Number(e.target.value))}
                className={s.select}
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          }
        />
      </div>
      <details className={c.dates} open={!!(value?.coming || value?.validTo)}>
        <summary>{running ? "Change from a later day, or end it" : "Only part of the year"}</summary>
        <div className={a.grid2}>
          <label>
            <span className={s.label}>{running ? "Change from" : "First day"}</span>
            <input
              type="date"
              name="from"
              min={value ? (today > options.firstDay ? today : options.firstDay) : options.firstDay}
              max={options.lastDay}
              defaultValue={value?.coming ? (value.validFrom ?? "") : ""}
              className={s.input}
            />
          </label>
          <label>
            <span className={s.label}>Last day</span>
            <input
              type="date"
              name="until"
              min={options.firstDay}
              max={options.lastDay}
              defaultValue={value?.validTo ?? ""}
              className={s.input}
            />
          </label>
        </div>
      </details>
      {value && removeAction ? (
        <button type="button" className={`${s.button} ${s.danger} ${s.small} ${c.takeOff}`} onClick={() => setRemoving(true)}>
          Take off the timetable
        </button>
      ) : null}
    </KeepForm>
  );
}

/** One class on one date. */
export function ExtraClassForm({
  action,
  options,
  sectionId,
  today,
}: {
  action: FormAction;
  options: ClassOptions;
  sectionId?: number | null;
  today: string;
}) {
  const [date, setDate] = useState("");
  const f = useClassFields(options, { offeringId: 0, staffId: null, startTime: "", endTime: "", slotTypeId: null });
  return (
    <KeepForm action={action} submitLabel="Add extra class" pendingLabel="Adding…" className={r.dialogForm}>
      <input type="hidden" name="returnTo" value={options.returnTo} />
      <div className={a.grid2}>
        <ClassFields
          options={options}
          f={f}
          day={date ? getIsoDayOfWeek(date) : null}
          sectionId={sectionId}
          dayField={
            <label className={a.span2}>
              <span className={s.label}>Date *</span>
              <input
                type="date"
                name="date"
                required
                min={today > options.firstDay ? today : options.firstDay}
                max={options.lastDay}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={s.input}
              />
            </label>
          }
        />
      </div>
    </KeepForm>
  );
}

/** Copy the weekly classes to a batch in the same year of study, or to another section. */
export function CopyForm({
  action,
  returnTo,
  batchId,
  ayId,
  sectionId,
  targets,
}: {
  action: FormAction;
  returnTo: string;
  batchId: number;
  ayId: number;
  sectionId: number | null;
  targets: Array<{ value: string; label: string }>;
}) {
  return (
    <KeepForm action={action} submitLabel="Copy" pendingLabel="Copying…" className={r.dialogForm}>
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="batchId" value={batchId} />
      <input type="hidden" name="ayId" value={ayId} />
      {sectionId ? <input type="hidden" name="sectionId" value={sectionId} /> : null}
      <div className={c.ticks}>
        <label>
          <span className={s.label}>Copy to *</span>
          <select name="to" required defaultValue={targets.length === 1 ? targets[0].value : ""} className={s.select}>
            <option value="" disabled>
              Choose…
            </option>
            {targets.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className={s.check}>
          <input type="checkbox" name="teachers" value="1" defaultChecked={!sectionId} />
          <span>With the same teachers</span>
        </label>
      </div>
    </KeepForm>
  );
}
