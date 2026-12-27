"use client";

import { Pencil, Plus } from "lucide-react";
import s from "@/components/sky/sky.module.css";
import {
  SkyDialogButton as DialogButton,
  closeDialog,
} from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";

type Action = (formData: FormData) => void | Promise<void>;

export function AddDepartmentButton({
  institutions,
  action,
}: {
  institutions: Array<{ institutionId: number; name: string }>;
  action: Action;
}) {
  return (
    <DialogButton
      label="Add department"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a department"
    >
      <form action={action} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value="/core/departments" />
        <label className={s.label} htmlFor="new-dept-name">
          Name
        </label>
        <input
          id="new-dept-name"
          name="name"
          required
          maxLength={150}
          placeholder="e.g. Mental Health Nursing"
          className={s.input}
          autoFocus
        />
        {institutions.length > 1 ? (
          <>
            <label
              className={s.label}
              htmlFor="new-dept-inst"
              style={{ marginTop: 14 }}
            >
              Institution
            </label>
            <select
              id="new-dept-inst"
              name="institutionId"
              className={s.select}
            >
              {institutions.map((i) => (
                <option key={i.institutionId} value={i.institutionId}>
                  {i.name}
                </option>
              ))}
            </select>
          </>
        ) : (
          <input
            type="hidden"
            name="institutionId"
            value={institutions[0]?.institutionId ?? ""}
          />
        )}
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
            pendingLabel="Adding…"
          >
            Add
          </SkySubmit>
        </div>
      </form>
    </DialogButton>
  );
}

/** Edit: rename (when allowed) and switch the department off or back on (when allowed). */
export function EditDepartmentButton({
  dept,
  programmes,
  staff,
  canRename,
  canToggle,
  renameAction,
  toggleAction,
}: {
  dept: { deptId: number; name: string; isActive: boolean };
  programmes: number;
  staff: number;
  canRename: boolean;
  canToggle: boolean;
  renameAction: Action;
  toggleAction: Action;
}) {
  const inUse = [
    programmes
      ? `${programmes} ${programmes === 1 ? "programme" : "programmes"}`
      : null,
    staff ? `${staff} staff` : null,
  ].filter(Boolean);
  return (
    <DialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={dept.name}
    >
      <>
        {canRename && dept.isActive ? (
          <form action={renameAction} className={d.dialogForm}>
            <input type="hidden" name="deptId" value={dept.deptId} />
            <label className={s.label} htmlFor={`dept-name-${dept.deptId}`}>
              Name
            </label>
            <input
              id={`dept-name-${dept.deptId}`}
              name="name"
              defaultValue={dept.name}
              required
              maxLength={150}
              className={s.input}
            />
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
                pendingLabel="Saving…"
              >
                Save
              </SkySubmit>
            </div>
          </form>
        ) : null}

        {canToggle ? (
          <form
            action={toggleAction}
            className={canRename && dept.isActive ? d.dangerZone : d.dialogForm}
          >
            <input type="hidden" name="deptId" value={dept.deptId} />
            <input
              type="hidden"
              name="isActive"
              value={dept.isActive ? "0" : "1"}
            />
            <input type="hidden" name="returnTo" value="/core/departments" />
            {dept.isActive ? (
              <>
                <p>
                  {inUse.length
                    ? `Switching it off hides it, but it still has ${inUse.join(" and ")}.`
                    : "Switching it off hides it from lists. Nothing is deleted."}
                </p>
                <div className={s.dialogActions}>
                  {!canRename ? (
                    <button
                      type="button"
                      className={`${s.button} ${s.ghost}`}
                      onClick={closeDialog}
                    >
                      Cancel
                    </button>
                  ) : null}
                  <SkySubmit
                    className={`${s.button} ${inUse.length ? s.dangerSolid : s.danger}`}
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
      </>
    </DialogButton>
  );
}
