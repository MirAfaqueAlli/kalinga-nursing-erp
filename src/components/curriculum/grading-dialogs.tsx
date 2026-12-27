"use client";

import { Pencil, Plus } from "lucide-react";
import type { ReactNode } from "react";

import {
  createDivisionRule,
  createExamType,
  createGradeScaleBand,
  toggleDivisionRuleActive,
  toggleExamTypeActive,
  toggleGradeScaleActive,
  updateDivisionRule,
  updateExamType,
  updateGradeScaleBand,
} from "@/app/(app)/curriculum/actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

type Action = (formData: FormData) => void | Promise<void>;

function Actions({ label, pending }: { label: string; pending: string }) {
  return (
    <div className={s.dialogActions}>
      <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
        Cancel
      </button>
      <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel={pending}>
        {label}
      </SkySubmit>
    </div>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: (id: string) => ReactNode;
}) {
  return (
    <div>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

const pct = { type: "number", step: "0.01", min: 0, max: 100, className: s.input } as const;

/** Add / Edit window shared by the three lists. `item` absent = Add. */
function RuleDialog({
  kind,
  addLabel,
  title,
  fields,
  hidden,
  save,
  toggle,
  isActive,
  offNote,
  canEdit,
  canToggle,
  returnTo,
}: {
  kind: "add" | "edit";
  addLabel?: string;
  title: string;
  fields: ReactNode;
  hidden?: Record<string, string | number>;
  save: Action;
  toggle?: Action;
  isActive?: boolean;
  offNote?: string;
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  const editing = kind === "add" || (canEdit && isActive !== false);
  const hiddenInputs = Object.entries(hidden ?? {}).map(([k, v]) => (
    <input key={k} type="hidden" name={k} value={v} />
  ));
  return (
    <SkyDialogButton
      label={kind === "add" ? (addLabel ?? "Add") : "Edit"}
      icon={kind === "add" ? <Plus size={17} aria-hidden /> : <Pencil size={14} aria-hidden />}
      className={kind === "add" ? `${s.button} ${s.primary}` : `${s.button} ${s.ghost} ${s.small}`}
      title={title}
    >
      {editing ? (
        <form action={save} className={d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          {hiddenInputs}
          {fields}
          <Actions label={kind === "add" ? "Add" : "Save"} pending={kind === "add" ? "Adding…" : "Saving…"} />
        </form>
      ) : null}
      {kind === "edit" && canToggle && toggle ? (
        <form action={toggle} className={editing ? d.dangerZone : d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          {hiddenInputs}
          <input type="hidden" name="nextActive" value={isActive ? 0 : 1} />
          {isActive ? (
            <>
              <p>{offNote ?? "Switching it off stops it being used. Nothing is deleted."}</p>
              <div className={s.dialogActions}>
                {!editing ? (
                  <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
                    Cancel
                  </button>
                ) : null}
                <SkySubmit className={`${s.button} ${s.danger}`} pendingLabel="Switching off…">
                  Switch off
                </SkySubmit>
              </div>
            </>
          ) : (
            <>
              <p>Switched off. Switch it back on to use it again.</p>
              <Actions label="Switch on" pending="Switching on…" />
            </>
          )}
        </form>
      ) : null}
    </SkyDialogButton>
  );
}

// ------------------------------------------------------------------ Grades

export type GradeForEdit = {
  gradeId: number;
  minPct: number;
  maxPct: number;
  grade: string;
  gradePoint: number | null;
  isActive: boolean;
};

function GradeFields({ id, g }: { id: string; g?: GradeForEdit }) {
  return (
    <>
      <div className={d.fields}>
        <Field id={`${id}-grade`} label="Grade">
          {(fid) => (
            <input
              id={fid}
              name="grade"
              required
              maxLength={10}
              defaultValue={g?.grade}
              placeholder="e.g. A+"
              className={s.input}
              style={{ textTransform: "uppercase" }}
              autoFocus={!g}
            />
          )}
        </Field>
        <Field id={`${id}-gp`} label="Grade point">
          {(fid) => (
            <input
              id={fid}
              name="gradePoint"
              type="number"
              step="0.01"
              min={0}
              max={10}
              defaultValue={g?.gradePoint ?? ""}
              placeholder="Optional"
              className={s.input}
            />
          )}
        </Field>
      </div>
      <div className={d.fields} style={{ marginTop: 14 }}>
        <Field id={`${id}-min`} label="From %">
          {(fid) => <input id={fid} name="minPct" required defaultValue={g?.minPct} placeholder="e.g. 80" {...pct} />}
        </Field>
        <Field id={`${id}-max`} label="To %">
          {(fid) => <input id={fid} name="maxPct" required defaultValue={g?.maxPct} placeholder="e.g. 89.99" {...pct} />}
        </Field>
      </div>
    </>
  );
}

export function AddGradeButton({ returnTo }: { returnTo: string }) {
  return (
    <RuleDialog
      kind="add"
      addLabel="Add grade"
      title="Add a grade"
      fields={<GradeFields id="new-grade" />}
      save={createGradeScaleBand}
      canEdit
      canToggle={false}
      returnTo={returnTo}
    />
  );
}

export function EditGradeButton({
  g,
  canEdit,
  canToggle,
  returnTo,
}: {
  g: GradeForEdit;
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  return (
    <RuleDialog
      kind="edit"
      title={`Grade ${g.grade}`}
      fields={<GradeFields id={`grade-${g.gradeId}`} g={g} />}
      hidden={{ gradeId: g.gradeId }}
      save={updateGradeScaleBand}
      toggle={toggleGradeScaleActive}
      isActive={g.isActive}
      offNote="Switching it off leaves a gap in the scale. Nothing is deleted."
      canEdit={canEdit}
      canToggle={canToggle}
      returnTo={returnTo}
    />
  );
}

// --------------------------------------------------------------- Divisions

export type DivisionForEdit = { ruleId: number; minPct: number; label: string; isActive: boolean };

function DivisionFields({ id, r }: { id: string; r?: DivisionForEdit }) {
  return (
    <>
      <Field id={`${id}-label`} label="Name">
        {(fid) => (
          <input
            id={fid}
            name="label"
            required
            maxLength={100}
            defaultValue={r?.label}
            placeholder="e.g. First Division"
            className={s.input}
            autoFocus={!r}
          />
        )}
      </Field>
      <div style={{ marginTop: 14, maxWidth: 200 }}>
        <Field id={`${id}-min`} label="From %">
          {(fid) => <input id={fid} name="minPct" required defaultValue={r?.minPct} placeholder="e.g. 60" {...pct} />}
        </Field>
      </div>
    </>
  );
}

export function AddDivisionButton({ returnTo }: { returnTo: string }) {
  return (
    <RuleDialog
      kind="add"
      addLabel="Add division"
      title="Add a division"
      fields={<DivisionFields id="new-division" />}
      save={createDivisionRule}
      canEdit
      canToggle={false}
      returnTo={returnTo}
    />
  );
}

export function EditDivisionButton({
  r,
  canEdit,
  canToggle,
  returnTo,
}: {
  r: DivisionForEdit;
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  return (
    <RuleDialog
      kind="edit"
      title={r.label}
      fields={<DivisionFields id={`division-${r.ruleId}`} r={r} />}
      hidden={{ ruleId: r.ruleId }}
      save={updateDivisionRule}
      toggle={toggleDivisionRuleActive}
      isActive={r.isActive}
      canEdit={canEdit}
      canToggle={canToggle}
      returnTo={returnTo}
    />
  );
}

// -------------------------------------------------------------- Exam types

export type ExamTypeForEdit = {
  examTypeId: number;
  name: string;
  weightage: number | null;
  isActive: boolean;
  inUse: number;
};

function ExamTypeFields({ id, e }: { id: string; e?: ExamTypeForEdit }) {
  return (
    <>
      <Field id={`${id}-name`} label="Name">
        {(fid) => (
          <input
            id={fid}
            name="name"
            required
            maxLength={100}
            defaultValue={e?.name}
            placeholder="e.g. Model Exam"
            className={s.input}
            autoFocus={!e}
          />
        )}
      </Field>
      <div style={{ marginTop: 14, maxWidth: 200 }}>
        <Field id={`${id}-weight`} label="Weightage %">
          {(fid) => (
            <input id={fid} name="weightage" defaultValue={e?.weightage ?? ""} placeholder="Optional" {...pct} />
          )}
        </Field>
      </div>
    </>
  );
}

export function AddExamTypeButton({ returnTo }: { returnTo: string }) {
  return (
    <RuleDialog
      kind="add"
      addLabel="Add exam type"
      title="Add an exam type"
      fields={<ExamTypeFields id="new-exam-type" />}
      save={createExamType}
      canEdit
      canToggle={false}
      returnTo={returnTo}
    />
  );
}

export function EditExamTypeButton({
  e,
  canEdit,
  canToggle,
  returnTo,
}: {
  e: ExamTypeForEdit;
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  return (
    <RuleDialog
      kind="edit"
      title={e.name}
      fields={<ExamTypeFields id={`exam-type-${e.examTypeId}`} e={e} />}
      hidden={{ examTypeId: e.examTypeId }}
      save={updateExamType}
      toggle={toggleExamTypeActive}
      isActive={e.isActive}
      offNote={
        e.inUse
          ? `Switching it off hides it when adding marks. The ${e.inUse} courses that use it keep it.`
          : undefined
      }
      canEdit={canEdit}
      canToggle={canToggle}
      returnTo={returnTo}
    />
  );
}
