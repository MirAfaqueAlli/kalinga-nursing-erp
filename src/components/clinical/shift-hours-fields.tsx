"use client";

import { useState } from "react";

import { inputCls, labelCls } from "@/components/clinical/training-ui";

type Shift = { code: string; label: string; hours: number | null };

/**
 * The Shift picker and the duty-hours box of a rotation form. Choosing a
 * shift fills in its hours (set on the Masters page); the box stays editable.
 */
export function ShiftHoursFields({
  shifts,
  defaultShift = "",
  defaultHours,
  hoursLabel = "Duty hours per day",
  required = false,
}: {
  shifts: Shift[];
  defaultShift?: string;
  defaultHours: number | string;
  hoursLabel?: string;
  required?: boolean;
}) {
  const [shift, setShift] = useState(defaultShift);
  const [hours, setHours] = useState(String(defaultHours));
  const chosen = shifts.find((s) => s.code === shift);

  return (
    <>
      <div>
        <label htmlFor="shiftCode" className={labelCls}>
          Shift
        </label>
        <select
          id="shiftCode"
          name="shiftCode"
          className={inputCls}
          value={shift}
          onChange={(e) => {
            const next = e.target.value;
            setShift(next);
            const h = shifts.find((s) => s.code === next)?.hours;
            if (h) setHours(String(h));
          }}
        >
          <option value="">Not specified</option>
          {shifts.map((s) => (
            <option key={s.code} value={s.code}>
              {s.label}
              {s.hours ? ` (${s.hours} h)` : ""}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="hoursPerDay" className={labelCls}>
          {hoursLabel}
        </label>
        <input
          id="hoursPerDay"
          name="hoursPerDay"
          type="number"
          min="0.5"
          max="24"
          step="0.5"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          required={required}
          className={inputCls}
        />
        {chosen?.hours && Number(hours) !== chosen.hours ? (
          <p className="mt-1 text-xs text-amber-700">
            The {chosen.label} shift is usually {chosen.hours} h.
          </p>
        ) : null}
      </div>
    </>
  );
}
