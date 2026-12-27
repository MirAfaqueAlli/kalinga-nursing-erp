"use client";

import { useState } from "react";

import { printSheetsAction } from "@/app/(app)/attendance/sheet-actions";
import type { SheetClass } from "@/components/attendance/sheet-scan-uploader";
import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { MAX_COPIES } from "@/lib/attendance-sheet-rules";

/** Prints paper sheets in bulk; each is used for one class of the batch, any day. */
export function PrintSheetsForm({
  batches,
  sections,
  sectionId = null,
  forClass,
}: {
  batches: Array<{ batchId: number; name: string }>;
  sections: Array<{ sectionId: number; batchId: number; name: string }>;
  sectionId?: number | null;
  /** From an open class: its batch is known, and a substitute may print for it. */
  forClass?: SheetClass;
}) {
  const [batchId, setBatchId] = useState(batches.length === 1 ? batches[0].batchId : 0);
  const own = sections.filter((x) => x.batchId === batchId);

  const form = (
    <KeepForm action={printSheetsAction} className={r.dialogForm} submitLabel="Make sheets" pendingLabel="Making…">
      {forClass ? (
        <>
          <input type="hidden" name="batchId" value={batchId} />
          {Object.entries(forClass).map(([k, v]) => (v === null ? null : <input key={k} type="hidden" name={k} value={v} />))}
        </>
      ) : (
        <div className={r.field}>
          <label className={s.label} htmlFor="sheets-batch">
            Batch
          </label>
          <select
            id="sheets-batch"
            name="batchId"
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
      )}
      {own.length > 0 ? (
        <div className={r.field}>
          <label className={s.label} htmlFor="sheets-section">
            Students
          </label>
          <select key={batchId} id="sheets-section" name="printSectionId" className={s.select} defaultValue={sectionId ?? ""}>
            <option value="">Whole batch</option>
            {own.map((x) => (
              <option key={x.sectionId} value={x.sectionId}>
                Section {x.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className={r.field}>
        <label className={s.label} htmlFor="sheets-copies">
          How many sheets
        </label>
        <input
          id="sheets-copies"
          name="copies"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_COPIES}
          required
          className={s.input}
        />
        <small className={s.hint}>One sheet for each class, up to {MAX_COPIES} at a time.</small>
      </div>
    </KeepForm>
  );

  return forClass ? (
    <details style={{ marginTop: 20 }}>
      <summary className={s.link} style={{ cursor: "pointer" }}>
        Print more sheets
      </summary>
      <div style={{ marginTop: 14 }}>{form}</div>
    </details>
  ) : (
    form
  );
}
