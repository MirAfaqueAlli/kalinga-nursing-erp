"use client";

import { CalendarRange, Eye, Pencil, Plus } from "lucide-react";

import {
  addCurriculumCourse,
  createAssessmentComponent,
  saveCurriculumHours,
  saveCurriculumWeeks,
  toggleAssessmentComponentActive,
  toggleCurriculumCourseActive,
  updateAssessmentComponent,
  updateCurriculumCourseMeta,
} from "@/app/(app)/curriculum/actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import type { CurriculumCourseRowDTO, HourComponentDTO } from "@/lib/curriculum-calc";

import c from "./curriculum.module.css";

type ExamTypeOption = { examTypeId: number; name: string; isActive: boolean };

function SemesterSelect({
  id,
  totalSemesters,
  value,
}: {
  id: string;
  totalSemesters: number;
  value: number | null;
}) {
  const outOfRange = value != null && (value < 1 || value > totalSemesters);
  return (
    <select id={id} name="semesterNo" defaultValue={value ?? ""} className={s.select}>
      <option value="">Whole year</option>
      {outOfRange ? <option value={value}>Semester {value}</option> : null}
      {Array.from({ length: totalSemesters }, (_, i) => i + 1).map((n) => (
        <option key={n} value={n}>
          Semester {n}
        </option>
      ))}
    </select>
  );
}

/** Put a course into a year of this programme. */
export function PlaceCourseButton({
  programmeId,
  years,
  defaultYear,
  totalSemesters,
  courses,
  returnTo,
}: {
  programmeId: number;
  years: number;
  defaultYear: number;
  totalSemesters: number;
  /** Active courses; `placedIn` lists the years of this programme already holding it. */
  courses: Array<{ courseId: number; code: string; title: string; placedIn: number[] }>;
  returnTo: string;
}) {
  const fresh = courses.filter((x) => x.placedIn.length === 0);
  const placed = courses.filter((x) => x.placedIn.length > 0);
  return (
    <SkyDialogButton
      label="Place course"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Place a course"
    >
      <form action={addCurriculumCourse} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="programmeId" value={programmeId} />
        <label className={s.label} htmlFor="place-course">
          Course
        </label>
        <select id="place-course" name="courseId" required className={s.select} defaultValue="">
          <option value="" disabled>
            {courses.length ? "Choose a course…" : "No courses yet: add one in Courses"}
          </option>
          {fresh.length ? (
            <optgroup label="Not in this programme yet">
              {fresh.map((x) => (
                <option key={x.courseId} value={x.courseId}>
                  {x.code} · {x.title}
                </option>
              ))}
            </optgroup>
          ) : null}
          {placed.length ? (
            <optgroup label="Already in this programme">
              {placed.map((x) => (
                <option key={x.courseId} value={x.courseId}>
                  {x.code} · {x.title} (Year {x.placedIn.join(", ")})
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
        <div className={d.fields} style={{ marginTop: 14 }}>
          <div>
            <label className={s.label} htmlFor="place-year">
              Year
            </label>
            <select id="place-year" name="yearNo" defaultValue={defaultYear} className={s.select}>
              {Array.from({ length: years }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  Year {n}
                </option>
              ))}
            </select>
          </div>
          {totalSemesters > 0 ? (
            <div>
              <label className={s.label} htmlFor="place-sem">
                Semester
              </label>
              <SemesterSelect id="place-sem" totalSemesters={totalSemesters} value={null} />
            </div>
          ) : null}
        </div>
        <label className={c.check}>
          <input type="checkbox" name="isElective" /> Elective
        </label>
        <div className={s.dialogActions}>
          <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
            Cancel
          </button>
          <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Placing…">
            Place
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}

/** The weeks of a year, printed in the docbook next to the hours. */
export function WeeksButton({
  programmeId,
  yearNo,
  theory,
  courses,
  returnTo,
}: {
  programmeId: number;
  yearNo: number;
  /** Left out where the docbook has no place for it. */
  theory?: number | null;
  /** The subjects with practical hours. */
  courses: Array<{ ccId: number; title: string; hours: number; weeks: number | null }>;
  returnTo: string;
}) {
  const box = (name: string, label: string, note: string | null, value: number | null) => (
    <label key={name} className={c.weekRow}>
      <span>
        {label}
        {note ? <small>{note}</small> : null}
      </span>
      <input name={name} type="number" min={0} max={60} step={0.5} defaultValue={value ?? ""} className={s.input} />
    </label>
  );
  return (
    <SkyDialogButton label="Weeks" icon={<CalendarRange size={16} aria-hidden />} className={`${s.button} ${s.ghost}`} title={`Weeks in year ${yearNo}`}>
      <form action={saveCurriculumWeeks} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="programmeId" value={programmeId} />
        <input type="hidden" name="yearNo" value={yearNo} />
        <p className={c.weekNote}>Printed in the docbook. Leave a box empty when it is not known.</p>
        {theory === undefined ? null : box("theory", "Theory, all subjects", null, theory)}
        {courses.map((x) => box(`weeks_${x.ccId}`, x.title, `${x.hours} practical hours`, x.weeks))}
        <div className={s.dialogActions}>
          <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
            Cancel
          </button>
          <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Saving…">
            Save
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}

/** Everything about one course in this year: placement, hours, marks, remove. */
export function EditPlacementButton({
  row,
  hourComponents,
  examTypes,
  totalSemesters,
  canEdit,
  canAdd,
  canToggle,
  returnTo,
}: {
  row: CurriculumCourseRowDTO;
  hourComponents: HourComponentDTO[];
  examTypes: ExamTypeOption[];
  totalSemesters: number;
  canEdit: boolean;
  canAdd: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  const id = row.ccId;
  const live = row.isActive;
  const marks = row.assessmentComponents.filter((a) => a.isActive);
  const removedMarks = row.assessmentComponents.filter((a) => !a.isActive);
  const typeOptions = (current?: number) =>
    examTypes
      .filter((t) => t.isActive || t.examTypeId === current)
      .map((t) => (
        <option key={t.examTypeId} value={t.examTypeId}>
          {t.name}
          {t.isActive ? "" : " (switched off)"}
        </option>
      ));

  return (
    <SkyDialogButton
      label={canEdit || canAdd || canToggle ? "Edit" : "Open"}
      icon={canEdit || canAdd || canToggle ? <Pencil size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={`${row.courseCode} · ${row.courseTitle}`}
      dialogClassName={c.xwide}
    >
      {live && canEdit ? (
        <form action={updateCurriculumCourseMeta} className={c.section}>
          <h4>Placement</h4>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="ccId" value={id} />
          {totalSemesters > 0 ? (
            <div style={{ maxWidth: 240 }}>
              <label className={s.label} htmlFor={`sem-${id}`}>
                Semester
              </label>
              <SemesterSelect id={`sem-${id}`} totalSemesters={totalSemesters} value={row.semesterNo} />
            </div>
          ) : null}
          <label className={c.check} style={totalSemesters > 0 ? undefined : { marginTop: 0 }}>
            <input type="checkbox" name="isElective" defaultChecked={row.isElective} /> Elective
          </label>
          <div className={c.inlineSave}>
            <SkySubmit className={`${s.button} ${s.ghost} ${s.small}`} pendingLabel="Saving…">
              Save placement
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {live ? (
        <form action={saveCurriculumHours} className={c.section}>
          <h4>
            Hours <span>{row.totalHours} in all</span>
          </h4>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="ccId" value={id} />
          <div className={c.hours}>
            {hourComponents.map((h) => (
              <div key={h.valueId}>
                <label className={s.label} htmlFor={`h-${id}-${h.valueId}`} title={h.label}>
                  {h.label}
                </label>
                <input
                  id={`h-${id}-${h.valueId}`}
                  name={`hours_${h.valueId}`}
                  type="number"
                  min={0}
                  max={10000}
                  defaultValue={row.hoursByComponentId[h.valueId] ?? 0}
                  readOnly={!canEdit}
                  className={s.input}
                />
              </div>
            ))}
          </div>
          {canEdit ? (
            <div className={c.inlineSave}>
              <SkySubmit className={`${s.button} ${s.ghost} ${s.small}`} pendingLabel="Saving…">
                Save hours
              </SkySubmit>
            </div>
          ) : null}
        </form>
      ) : null}

      {live ? (
        <div className={c.section}>
          <h4>
            Marks{" "}
            <span>
              {row.totalMaxMarks} max · pass {row.totalPassMarks}
            </span>
          </h4>
          {marks.length || canAdd ? (
            <div className={c.markHead}>
              <span>Exam</span>
              <span>Max</span>
              <span>Pass</span>
              <span className={c.ghostCell}>Save</span>
              <span className={c.ghostCell}>Remove</span>
            </div>
          ) : null}
          {marks.map((a) => (
            <div key={a.componentId} className={c.markRow}>
              <form action={updateAssessmentComponent} className={c.contents}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="componentId" value={a.componentId} />
                <input type="hidden" name="sortOrder" value={a.sortOrder} />
                <select
                  name="examTypeId"
                  defaultValue={a.examTypeId}
                  aria-label="Exam"
                  disabled={!canEdit}
                  className={s.select}
                >
                  {typeOptions(a.examTypeId)}
                </select>
                <input
                  name="maxMarks"
                  type="number"
                  min={0}
                  max={5000}
                  defaultValue={a.maxMarks}
                  aria-label="Max marks"
                  readOnly={!canEdit}
                  className={s.input}
                />
                <input
                  name="passMarks"
                  type="number"
                  min={0}
                  max={5000}
                  defaultValue={a.passMarks}
                  aria-label="Pass marks"
                  readOnly={!canEdit}
                  className={s.input}
                />
                {canEdit ? (
                  <SkySubmit className={`${s.button} ${s.ghost} ${s.small}`} pendingLabel="…">
                    Save
                  </SkySubmit>
                ) : (
                  <span />
                )}
              </form>
              {canToggle ? (
                <form action={toggleAssessmentComponentActive}>
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <input type="hidden" name="componentId" value={a.componentId} />
                  <input type="hidden" name="nextActive" value={0} />
                  <SkySubmit className={`${s.button} ${s.danger} ${s.small}`} pendingLabel="…">
                    Remove
                  </SkySubmit>
                </form>
              ) : (
                <span />
              )}
            </div>
          ))}
          {canAdd ? (
            <form action={createAssessmentComponent} className={c.markRow} style={{ marginTop: marks.length ? 8 : 0 }}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <input type="hidden" name="ccId" value={id} />
              <input
                type="hidden"
                name="sortOrder"
                value={row.assessmentComponents.reduce((m, a) => Math.max(m, a.sortOrder), 0) + 10}
              />
              <select name="examTypeId" required defaultValue="" aria-label="New exam" className={s.select}>
                <option value="" disabled>
                  Add an exam…
                </option>
                {typeOptions()}
              </select>
              <input name="maxMarks" type="number" min={0} max={5000} required placeholder="Max" aria-label="New max marks" className={s.input} />
              <input name="passMarks" type="number" min={0} max={5000} required placeholder="Pass" aria-label="New pass marks" className={s.input} />
              <SkySubmit className={`${s.button} ${s.primary} ${s.small}`} pendingLabel="Adding…">
                Add
              </SkySubmit>
              <span />
            </form>
          ) : marks.length === 0 ? (
            <p>No marks set.</p>
          ) : null}
          {canToggle && removedMarks.length ? (
            <div className={c.removed}>
              Removed:
              {removedMarks.map((a) => (
                <form key={a.componentId} action={toggleAssessmentComponentActive}>
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <input type="hidden" name="componentId" value={a.componentId} />
                  <input type="hidden" name="nextActive" value={1} />
                  {a.name}{" "}
                  <button type="submit" className={c.linkButton}>
                    put back
                  </button>
                </form>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {canToggle ? (
        <form action={toggleCurriculumCourseActive} className={live ? d.dangerZone : d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="ccId" value={id} />
          <input type="hidden" name="nextActive" value={live ? 0 : 1} />
          <p>
            {live
              ? `Takes ${row.courseCode} out of Year ${row.yearNo}. Its hours and marks are kept, and you can put it back.`
              : `Taken out of Year ${row.yearNo}. Put it back to use it again.`}
          </p>
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
              {live ? "Close" : "Cancel"}
            </button>
            <SkySubmit
              className={`${s.button} ${live ? s.danger : s.primary}`}
              pendingLabel={live ? "Taking out…" : "Putting back…"}
            >
              {live ? "Take out of this year" : "Put back"}
            </SkySubmit>
          </div>
        </form>
      ) : (
        <form method="dialog" className={d.dialogForm}>
          <div className={s.dialogActions}>
            <button type="submit" className={`${s.button} ${s.ghost}`}>
              Close
            </button>
          </div>
        </form>
      )}
    </SkyDialogButton>
  );
}
