"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import a from "@/components/admissions/admissions.module.css";
import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { stopsClasses, usuallyNoClasses, type HolidayRow } from "@/lib/academic-calendar-rules";

import c from "./academics.module.css";

type FormAction = (prev: { error: string } | null, formData: FormData) => Promise<{ error: string } | null>;

export type EntryKind = { valueId: number; code: string; label: string; isActive: boolean };
export type BatchChoice = { batchId: number; name: string };
export type EntryValue = {
  eventId: number;
  title: string;
  typeId: number | null;
  startDate: string;
  endDate: string;
  note: string | null;
  noClasses: boolean;
  staffOff: boolean;
  batches: BatchChoice[];
};

/** Not ticked by itself: the office decides each time. */
export function TellTick({ className = "" }: { className?: string }) {
  return (
    <label className={`${s.check} ${className}`}>
      <input type="checkbox" name="tell" value="1" />
      Tell students and staff
    </label>
  );
}

/** Add or change one calendar entry. */
export function EntryForm({
  action,
  returnTo,
  types: allTypes,
  batches: openBatches,
  startOn,
  value,
}: {
  action: FormAction;
  returnTo: string;
  types: EntryKind[];
  batches: BatchChoice[];
  /** First day offered for a new entry. */
  startOn: string;
  value?: EntryValue;
}) {
  const types = allTypes.filter((t) => t.isActive || t.valueId === value?.typeId);
  // A batch that passed out since stays on the entries it already has.
  const batches = [
    ...openBatches,
    ...(value?.batches ?? []).filter((b) => !openBatches.some((o) => o.batchId === b.batchId)),
  ];
  const [typeId, setTypeId] = useState(value?.typeId ?? types[0]?.valueId ?? 0);
  const code = types.find((t) => t.valueId === typeId)?.code ?? null;
  const [ticked, setTicked] = useState(value ? value.noClasses : usuallyNoClasses(code));
  const [start, setStart] = useState(value?.startDate ?? startOn);
  const [end, setEnd] = useState(value?.endDate ?? startOn);
  const [some, setSome] = useState((value?.batches.length ?? 0) > 0);
  const forced = stopsClasses(code, false);
  const noClasses = forced || ticked;
  return (
    <KeepForm action={action} submitLabel={value ? "Save" : "Add"} pendingLabel="Saving…" className={r.dialogForm}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {value ? <input type="hidden" name="id" value={value.eventId} /> : null}
      <div className={a.grid2}>
        <label className={a.span2}>
          <span className={s.label}>Title *</span>
          <input name="title" required maxLength={255} defaultValue={value?.title} className={s.input} />
        </label>
        <label className={a.span2}>
          <span className={s.label}>Kind *</span>
          <select
            name="eventTypeId"
            value={typeId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setTypeId(id);
              setTicked(usuallyNoClasses(types.find((t) => t.valueId === id)?.code));
            }}
            className={s.select}
          >
            {types.map((t) => (
              <option key={t.valueId} value={t.valueId}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={s.label}>First day *</span>
          <input
            type="date"
            name="startDate"
            required
            value={start}
            onChange={(e) => {
              const v = e.target.value;
              // A one-day entry stays one day; a longer one keeps its last day.
              if (!end || end === start || end < v) setEnd(v);
              setStart(v);
            }}
            className={s.input}
          />
        </label>
        <label>
          <span className={s.label}>Last day *</span>
          <input
            type="date"
            name="endDate"
            required
            min={start || undefined}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={s.input}
          />
        </label>
        <fieldset className={`${a.span2} ${c.forWhom}`}>
          <legend className={s.label}>For</legend>
          <div>
            {[
              { v: "all", label: "Whole college" },
              { v: "some", label: "Some batches" },
            ].map((x) => (
              <label key={x.v} className={s.check}>
                <input
                  type="radio"
                  name="forWhom"
                  value={x.v}
                  checked={some === (x.v === "some")}
                  onChange={() => setSome(x.v === "some")}
                />
                {x.label}
              </label>
            ))}
          </div>
          {some ? (
            batches.length > 0 ? (
              <ul>
                {batches.map((b) => (
                  <li key={b.batchId}>
                    <label className={s.check}>
                      <input
                        type="checkbox"
                        name="batchId"
                        value={b.batchId}
                        defaultChecked={value?.batches.some((x) => x.batchId === b.batchId)}
                      />
                      {b.name}
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No batch yet.</p>
            )
          ) : null}
        </fieldset>
        <div className={`${a.span2} ${c.ticks}`}>
          <label className={s.check}>
            <input
              type="checkbox"
              name="noClasses"
              value="1"
              checked={noClasses}
              disabled={forced}
              onChange={(e) => setTicked(e.target.checked)}
            />
            No classes on these days
          </label>
          {code === "vacation" && noClasses && !some ? (
            <label className={s.check}>
              <input type="checkbox" name="staffOff" value="1" defaultChecked={value?.staffOff} />
              Staff are also off
            </label>
          ) : null}
        </div>
        <label className={a.span2}>
          <span className={s.label}>Note</span>
          <input name="note" maxLength={500} defaultValue={value?.note ?? ""} className={s.input} />
        </label>
        <TellTick className={a.span2} />
      </div>
    </KeepForm>
  );
}

type Row = HolidayRow & { key: number; on: boolean };

/** Many holidays in one go. Names only: the college ticks those it gives. */
export function HolidaysForm({
  action,
  returnTo,
  fixed,
  moving,
}: {
  action: FormAction;
  returnTo: string;
  fixed: HolidayRow[];
  moving: HolidayRow[];
}) {
  const [sure, setSure] = useState<Row[]>(() => fixed.map((x, i) => ({ ...x, key: i, on: false })));
  const [open, setOpen] = useState<Row[]>(() => moving.map((x, i) => ({ ...x, key: 100 + i, on: false })));
  const [nextKey, setNextKey] = useState(1000);
  const n = [...sure, ...open].filter((x) => x.on).length;

  const list = (rows: Row[], set: (rows: Row[]) => void) =>
    rows.map((x) => {
      const change = (patch: Partial<Row>) => set(rows.map((y) => (y.key === x.key ? { ...y, ...patch } : y)));
      const name = x.title || "holiday";
      // Only ticked rows are sent.
      const field = (f: string) => (x.on ? f : undefined);
      return (
        <div key={x.key} className={`${c.holidayRow} ${x.on ? "" : c.notChosen}`}>
          <input
            type="checkbox"
            checked={x.on}
            aria-label={`Our college gives ${name}`}
            onChange={(e) => change({ on: e.target.checked })}
          />
          <input
            name={field("title")}
            value={x.title}
            maxLength={255}
            placeholder="Name"
            aria-label="Holiday"
            onChange={(e) => change({ title: e.target.value, on: true })}
            className={s.input}
          />
          <input
            type="date"
            name={field("startDate")}
            value={x.startDate}
            aria-label={`First day of ${name}`}
            onChange={(e) => {
              const v = e.target.value;
              change({
                startDate: v,
                on: v !== "" || x.on,
                ...(!x.endDate || x.endDate === x.startDate || x.endDate < v ? { endDate: v } : {}),
              });
            }}
            className={s.input}
          />
          <input
            type="date"
            name={field("endDate")}
            value={x.endDate}
            min={x.on ? x.startDate || undefined : undefined}
            aria-label={`Last day of ${name}`}
            onChange={(e) => change({ endDate: e.target.value })}
            className={s.input}
          />
        </div>
      );
    });

  return (
    <KeepForm
      action={action}
      submitLabel={n > 0 ? `Add ${n} holiday${n === 1 ? "" : "s"}` : "Add holidays"}
      pendingLabel="Adding…"
      className={c.holidays}
    >
      <input type="hidden" name="returnTo" value={returnTo} />
      <p className={c.holidayHint}>Tick the holidays your college gives and check the dates.</p>
      {sure.length > 0 ? (
        <>
          <h4>Same date every year</h4>
          {list(sure, setSure)}
        </>
      ) : null}
      <h4>Date changes every year</h4>
      {list(open, setOpen)}
      <button
        type="button"
        className={`${s.button} ${s.ghost} ${s.small} ${c.addRow}`}
        onClick={() => {
          setOpen([...open, { title: "", startDate: "", endDate: "", key: nextKey, on: true }]);
          setNextKey(nextKey + 1);
        }}
      >
        <Plus size={15} aria-hidden /> Another holiday
      </button>
      <TellTick className={c.tellAll} />
    </KeepForm>
  );
}
