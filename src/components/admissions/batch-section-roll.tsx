"use client";

import { useState } from "react";

type BatchOpt = { batchId: number; name: string };
type SectionOpt = { sectionId: number; batchId: number; name: string; capacity: number };

/**
 * Batch → section → roll number fields for the admit form. Sections are
 * limited to the chosen batch; changing either clears the suggested roll
 * number so the server generates one for the new batch/section.
 */
export function BatchSectionRoll({
  batches,
  sections,
  defaultBatchId,
  defaultSectionId,
  suggestedRollNo,
  inputClass,
  selectClass,
  labelClass,
}: {
  batches: BatchOpt[];
  sections: SectionOpt[];
  defaultBatchId: number | null;
  defaultSectionId: number | null;
  suggestedRollNo: string;
  inputClass: string;
  /** For the pickers; falls back to inputClass. */
  selectClass?: string;
  labelClass: string;
}) {
  const [batchId, setBatchId] = useState<number | null>(defaultBatchId);
  const [sectionId, setSectionId] = useState<string>(
    defaultSectionId ? String(defaultSectionId) : "",
  );
  const [rollNo, setRollNo] = useState(suggestedRollNo);
  const visible = sections.filter((s) => s.batchId === batchId);

  return (
    <>
      <div>
        <label className={labelClass}>Batch</label>
        <select
          name="batchId"
          required
          value={batchId ?? ""}
          onChange={(e) => {
            const next = Number(e.target.value);
            setBatchId(next);
            const first = sections.find((s) => s.batchId === next);
            setSectionId(first ? String(first.sectionId) : "");
            setRollNo("");
          }}
          className={selectClass ?? inputClass}
        >
          {batches.map((b) => (
            <option key={b.batchId} value={b.batchId}>
              {b.name}
            </option>
          ))}
        </select>
      </div>
      {visible.length > 0 ? (
        <div>
          <label className={labelClass}>Section</label>
          <select
            name="sectionId"
            value={sectionId}
            onChange={(e) => {
              setSectionId(e.target.value);
              setRollNo("");
            }}
            className={selectClass ?? inputClass}
          >
            <option value="">None</option>
            {visible.map((s) => (
              <option key={s.sectionId} value={s.sectionId}>
                {s.name} (cap {s.capacity})
              </option>
            ))}
          </select>
        </div>
      ) : (
        // The batch has no sections: nothing to pick.
        <input type="hidden" name="sectionId" value="" />
      )}
      <div>
        <label className={labelClass}>Roll no.</label>
        <input
          name="rollNo"
          value={rollNo}
          onChange={(e) => setRollNo(e.target.value)}
          placeholder="Made automatically"
          className={inputClass}
        />
      </div>
    </>
  );
}
