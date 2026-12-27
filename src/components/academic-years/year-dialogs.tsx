"use client";

import {
  AlertTriangle,
  ArrowRightLeft,
  HelpCircle,
  Pencil,
  Plus,
} from "lucide-react";

import { SkyDialogButton, closeDialog } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

import y from "./years.module.css";

type Action = (formData: FormData) => void | Promise<void>;
type Span = { startDate: string; endDate: string; label: string };

function Actions({
  submit,
  pending,
  danger,
}: {
  submit: string;
  pending: string;
  danger?: boolean;
}) {
  return (
    <div className={s.dialogActions}>
      <button
        type="button"
        className={`${s.button} ${s.ghost}`}
        onClick={closeDialog}
      >
        Cancel
      </button>
      <SkySubmit
        className={`${s.button} ${danger ? s.dangerSolid : s.primary}`}
        pendingLabel={pending}
      >
        {submit}
      </SkySubmit>
    </div>
  );
}

function YearFields({
  idPrefix,
  initial,
  placeholder,
}: {
  idPrefix: string;
  initial?: Partial<Span>;
  placeholder?: string;
}) {
  return (
    <>
      <div className={r.fields}>
        <div>
          <label className={s.label} htmlFor={`${idPrefix}-start`}>
            Starts on
          </label>
          <input
            id={`${idPrefix}-start`}
            name="startDate"
            type="date"
            required
            defaultValue={initial?.startDate}
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${idPrefix}-end`}>
            Ends on
          </label>
          <input
            id={`${idPrefix}-end`}
            name="endDate"
            type="date"
            required
            defaultValue={initial?.endDate}
            className={s.input}
          />
        </div>
      </div>
      <div className={r.field} style={{ marginTop: 14 }}>
        <label className={s.label} htmlFor={`${idPrefix}-label`}>
          Name
        </label>
        <input
          id={`${idPrefix}-label`}
          name="label"
          maxLength={20}
          defaultValue={initial?.label}
          placeholder={placeholder}
          className={s.input}
        />
      </div>
    </>
  );
}

/** Add: dates filled in to follow on from the latest year; a blank name is made from the dates. */
export function AddYearButton({
  next,
  action,
}: {
  next: Span | null;
  action: Action;
}) {
  return (
    <SkyDialogButton
      label="Add year"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add an academic year"
    >
      <form action={action} className={r.dialogForm}>
        <input type="hidden" name="returnTo" value="/core/academic-years" />
        <YearFields
          idPrefix="new-ay"
          initial={
            next
              ? { startDate: next.startDate, endDate: next.endDate }
              : undefined
          }
          placeholder={next?.label ?? "2027-28"}
        />
        <p style={{ marginTop: 14 }}>
          It won&apos;t become the current year until you switch to it.
        </p>
        <Actions submit="Add" pending="Adding…" />
      </form>
    </SkyDialogButton>
  );
}

export function EditYearButton({
  ayId,
  year,
  started,
  action,
}: {
  ayId: number;
  year: Span;
  /** Current or past: records already carry its dates. */
  started: boolean;
  action: Action;
}) {
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={year.label}
    >
      <form action={action} className={r.dialogForm}>
        <input type="hidden" name="ayId" value={ayId} />
        <YearFields idPrefix={`ay-${ayId}`} initial={year} />
        {started ? (
          <p className={r.note} style={{ marginTop: 14 }}>
            Attendance, leave and fees already recorded keep their dates. Change
            these only to fix a mistake.
          </p>
        ) : null}
        <Actions submit="Save" pending="Saving…" />
      </form>
    </SkyDialogButton>
  );
}

export function MakeCurrentButton({
  ayId,
  label,
  currentLabel,
  warnings,
  action,
}: {
  ayId: number;
  label: string;
  currentLabel: string | null;
  warnings: string[];
  action: Action;
}) {
  return (
    <SkyDialogButton
      label="Make current"
      icon={<ArrowRightLeft size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={`Make ${label} the current year?`}
    >
      <form action={action} className={r.dialogForm}>
        <input type="hidden" name="id" value={ayId} />
        <input type="hidden" name="confirm" value="1" />
        <ul className={y.points}>
          <li>
            Timetable, attendance, leave and fees open on {label}
            {currentLabel ? ` instead of ${currentLabel}` : ""}.
          </li>
          <li>
            Staff leave counts against {label}; their balances are created now.
          </li>
          <li>No student moves. Only Promotions move students.</li>
        </ul>
        {warnings.length > 0 ? (
          <div className={`${r.note} ${y.warnBox}`}>
            <strong>
              <AlertTriangle size={15} aria-hidden /> Before you switch
            </strong>
            <ul>
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className={y.ready}>Everything for {label} looks ready.</p>
        )}
        <Actions
          submit={warnings.length > 0 ? "Switch anyway" : `Switch to ${label}`}
          pending="Switching…"
          danger={warnings.length > 0}
        />
      </form>
    </SkyDialogButton>
  );
}

export function HowItWorksButton() {
  return (
    <SkyDialogButton
      label="How the year changes"
      icon={<HelpCircle size={15} aria-hidden />}
      className={`${s.button} ${s.ghost}`}
      title="How the year changes"
    >
      <ol className={y.steps}>
        <li>
          <strong>Add next year</strong> a few months ahead. Adding it changes
          nothing for anyone.
        </li>
        <li>
          <strong>Get it ready:</strong> fees, leave rules, holidays,
          a batch for new admissions, then classes and the timetable. Its card
          lists what is missing.
        </li>
        <li>
          <strong>Finish results</strong> for the year that is ending.
        </li>
        <li>
          <strong>Promote each batch</strong> in Students → Promotions. This
          moves students into the new year.
        </li>
        <li>
          <strong>Make the new year current.</strong> Pages then open on it. Old
          years stay as history.
        </li>
      </ol>
      <div className={s.dialogActions}>
        <button
          type="button"
          className={`${s.button} ${s.primary}`}
          onClick={closeDialog}
        >
          Got it
        </button>
      </div>
    </SkyDialogButton>
  );
}
