"use client";

import { Pencil, Plus } from "lucide-react";

import { SkyDialogButton, closeDialog } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

type Action = (formData: FormData) => void | Promise<void>;
type Dept = { deptId: number; name: string };
type Prog = {
  programmeId: number;
  name: string;
  deptId: number;
  durationYears: number;
  totalSemesters: number;
  isActive: boolean;
};

const RETURN_TO = "/core/programmes";

/** Name, department, years and semesters: shared by Add and Edit. */
function ProgrammeFields({
  idPrefix,
  departments,
  initial,
}: {
  idPrefix: string;
  departments: Dept[];
  initial?: Prog;
}) {
  // A programme can sit in a department that was switched off: keep it in the list so saving doesn't move it.
  const options =
    initial && !departments.some((d) => d.deptId === initial.deptId)
      ? [
          ...departments,
          { deptId: initial.deptId, name: "(switched-off department)" },
        ]
      : departments;
  return (
    <>
      <div className={r.field}>
        <label className={s.label} htmlFor={`${idPrefix}-name`}>
          Name
        </label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          required
          maxLength={100}
          defaultValue={initial?.name}
          placeholder="e.g. B.Sc Nursing"
          className={s.input}
        />
      </div>
      {options.length === 1 && (initial?.deptId == null || initial.deptId === options[0].deptId) ? (
        <input type="hidden" name="deptId" value={options[0].deptId} />
      ) : (
      <div className={r.field}>
        <label className={s.label} htmlFor={`${idPrefix}-dept`}>
          Department
        </label>
        <select
          id={`${idPrefix}-dept`}
          name="deptId"
          required
          defaultValue={initial?.deptId}
          className={s.select}
        >
          {options.map((d) => (
            <option key={d.deptId} value={d.deptId}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      )}
      <div className={r.fields} style={{ marginTop: 14 }}>
        <div>
          <label className={s.label} htmlFor={`${idPrefix}-years`}>
            Years
          </label>
          <input
            id={`${idPrefix}-years`}
            name="durationYears"
            type="number"
            min={1}
            max={10}
            required
            defaultValue={initial?.durationYears ?? 4}
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${idPrefix}-sems`}>
            Semesters
          </label>
          <input
            id={`${idPrefix}-sems`}
            name="totalSemesters"
            type="number"
            min={0}
            max={20}
            defaultValue={initial?.totalSemesters ?? 0}
            className={s.input}
          />
          <span className={s.hint}>0 = year-wise</span>
        </div>
      </div>
    </>
  );
}

function Actions({ submit, pending }: { submit: string; pending: string }) {
  return (
    <div className={s.dialogActions}>
      <button
        type="button"
        className={`${s.button} ${s.ghost}`}
        onClick={closeDialog}
      >
        Cancel
      </button>
      <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel={pending}>
        {submit}
      </SkySubmit>
    </div>
  );
}

export function AddProgrammeButton({
  departments,
  action,
}: {
  departments: Dept[];
  action: Action;
}) {
  return (
    <SkyDialogButton
      label="Add programme"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a programme"
    >
      <form action={action} className={r.dialogForm}>
        <input type="hidden" name="returnTo" value={RETURN_TO} />
        <ProgrammeFields idPrefix="new-prog" departments={departments} />
        <Actions submit="Add" pending="Adding…" />
      </form>
    </SkyDialogButton>
  );
}

/** Edit: the details (when allowed) and switch the programme off or back on (when allowed). */
export function EditProgrammeButton({
  prog,
  departments,
  batches,
  activeBatches,
  canEdit,
  canToggle,
  editAction,
  toggleAction,
}: {
  prog: Prog;
  departments: Dept[];
  batches: number;
  activeBatches: number;
  canEdit: boolean;
  canToggle: boolean;
  editAction: Action;
  toggleAction: Action;
}) {
  const showEdit = canEdit && prog.isActive;
  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={prog.name}
    >
      {showEdit ? (
        <form action={editAction} className={r.dialogForm}>
          <input type="hidden" name="programmeId" value={prog.programmeId} />
          <input type="hidden" name="returnTo" value={RETURN_TO} />
          <ProgrammeFields
            idPrefix={`prog-${prog.programmeId}`}
            departments={departments}
            initial={prog}
          />
          {batches > 0 ? (
            <p className={r.note} style={{ marginTop: 14 }}>
              {prog.name} has {plural(batches, "batch", "batches")}. Changing
              the years changes which year counts as the final year.
            </p>
          ) : null}
          <Actions submit="Save" pending="Saving…" />
        </form>
      ) : null}

      {canToggle ? (
        <form
          action={toggleAction}
          className={showEdit ? r.dangerZone : r.dialogForm}
        >
          <input type="hidden" name="programmeId" value={prog.programmeId} />
          <input
            type="hidden"
            name="isActive"
            value={prog.isActive ? "0" : "1"}
          />
          <input type="hidden" name="returnTo" value={RETURN_TO} />
          {prog.isActive ? (
            <>
              <p>
                {activeBatches > 0
                  ? `Switching it off also hides its ${plural(activeBatches, "running batch", "running batches")} until you switch it back on.`
                  : "Switching it off hides it from lists. Nothing is deleted."}
              </p>
              <div className={s.dialogActions}>
                {!showEdit ? (
                  <button
                    type="button"
                    className={`${s.button} ${s.ghost}`}
                    onClick={closeDialog}
                  >
                    Cancel
                  </button>
                ) : null}
                <SkySubmit
                  className={`${s.button} ${activeBatches > 0 ? s.dangerSolid : s.danger}`}
                  pendingLabel="Switching off…"
                >
                  Switch off
                </SkySubmit>
              </div>
            </>
          ) : (
            <>
              <p>Switched off. Switch it back on to use it again.</p>
              <div className={s.dialogActions}>
                <button
                  type="button"
                  className={`${s.button} ${s.ghost}`}
                  onClick={closeDialog}
                >
                  Cancel
                </button>
                <SkySubmit
                  className={`${s.button} ${s.primary}`}
                  pendingLabel="Switching on…"
                >
                  Switch on
                </SkySubmit>
              </div>
            </>
          )}
        </form>
      ) : null}
    </SkyDialogButton>
  );
}
