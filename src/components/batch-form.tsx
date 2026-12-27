"use client";

import { useState } from "react";

import { closeDialog } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

type ProgrammeOption = {
  programmeId: number;
  name: string;
};

type StaffOption = {
  staffId: number;
  name: string;
};

/**
 * New batch (inside the "Add batch" window). The name follows the programme
 * and years ("BSC Nursing 2026-2030") until it is typed over.
 */
export function BatchCreateForm({
  action,
  programmes,
  staffList,
  defaultStartYear,
}: {
  action: (formData: FormData) => void | Promise<void>;
  programmes: ProgrammeOption[];
  staffList: StaffOption[];
  defaultStartYear: number;
}) {
  const defaultProg = programmes[0];
  const [programmeId, setProgrammeId] = useState(defaultProg?.programmeId ?? 0);
  const [startYear, setStartYear] = useState(defaultStartYear);
  const [endYear, setEndYear] = useState(defaultStartYear + 4);
  const [nameEdited, setNameEdited] = useState(false);

  const nameFor = (progId: number, start: number, end: number) =>
    `${programmes.find((p) => p.programmeId === progId)?.name ?? "Batch"} ${start}-${end}`;
  const [name, setName] = useState(defaultProg ? nameFor(programmeId, startYear, endYear) : "");

  function syncSuggestion(nextProgId: number, nextStart: number, nextEnd: number) {
    if (!nameEdited) setName(nameFor(nextProgId, nextStart, nextEnd));
  }

  return (
    <form action={action} className={r.dialogForm}>
      <div className={r.fields}>
        <div>
          <label className={s.label} htmlFor="nb-programme">
            Programme
          </label>
          <select
            id="nb-programme"
            name="programmeId"
            required
            value={programmeId}
            onChange={(e) => {
              const next = Number(e.target.value);
              setProgrammeId(next);
              syncSuggestion(next, startYear, endYear);
            }}
            className={s.select}
          >
            {programmes.map((p) => (
              <option key={p.programmeId} value={p.programmeId}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={s.label} htmlFor="nb-coord">
            Coordinator <span className={s.optional}>(optional)</span>
          </label>
          <select id="nb-coord" name="coordinatorStaffId" className={s.select}>
            <option value="">None</option>
            {staffList.map((st) => (
              <option key={st.staffId} value={st.staffId}>
                {st.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={s.label} htmlFor="nb-start">
            Start year
          </label>
          <input
            id="nb-start"
            name="startYear"
            type="number"
            min={2000}
            max={2100}
            required
            value={startYear}
            onChange={(e) => {
              const next = Number(e.target.value) || defaultStartYear;
              setStartYear(next);
              syncSuggestion(programmeId, next, endYear);
            }}
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor="nb-end">
            End year
          </label>
          <input
            id="nb-end"
            name="endYear"
            type="number"
            min={2000}
            max={2100}
            required
            value={endYear}
            onChange={(e) => {
              const next = Number(e.target.value) || defaultStartYear + 4;
              setEndYear(next);
              syncSuggestion(programmeId, startYear, next);
            }}
            className={s.input}
          />
        </div>
      </div>
      <div className={r.field}>
        <label className={s.label} htmlFor="nb-name">
          Name
        </label>
        <input
          id="nb-name"
          name="name"
          required
          maxLength={150}
          value={name}
          onChange={(e) => {
            setNameEdited(true);
            setName(e.target.value);
          }}
          className={s.input}
        />
      </div>
      <div className={s.dialogActions}>
        <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
          Cancel
        </button>
        <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Adding…">
          Add batch
        </SkySubmit>
      </div>
    </form>
  );
}
