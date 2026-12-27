"use client";

import { Pencil, Plus } from "lucide-react";

import {
  confirmSyllabusUnits,
  createCourse,
  createSyllabusUnit,
  toggleCourseActive,
  toggleSyllabusUnitActive,
  updateCourse,
  updateSyllabusUnit,
} from "@/app/(app)/curriculum/actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

import c from "./curriculum.module.css";

type CourseType = { valueId: number; label: string };

export type CourseForEdit = {
  courseId: number;
  code: string;
  title: string;
  courseTypeId: number | null;
  credits: number | null;
  isActive: boolean;
  /** e.g. ["BSC Nursing Year 1"]: where the course is placed. */
  usedIn: string[];
};

export type UnitForEdit = {
  unitId: number;
  courseId: number;
  part: string | null;
  unitNo: number;
  title: string;
  hours: number;
  practicalHours: number;
  learningOutcome: string | null;
  content: string | null;
  isActive: boolean;
};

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

function CourseFields({
  id,
  courseTypes,
  course,
}: {
  id: string;
  courseTypes: CourseType[];
  course?: CourseForEdit;
}) {
  return (
    <>
      <div className={d.fields}>
        <div>
          <label className={s.label} htmlFor={`${id}-code`}>
            Code
          </label>
          <input
            id={`${id}-code`}
            name="code"
            required
            maxLength={50}
            defaultValue={course?.code}
            placeholder="e.g. BSN101"
            className={s.input}
            style={{ textTransform: "uppercase" }}
            autoFocus={!course}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${id}-type`}>
            Type
          </label>
          <select
            id={`${id}-type`}
            name="courseTypeId"
            required
            defaultValue={course?.courseTypeId ?? ""}
            className={s.select}
          >
            {course && course.courseTypeId == null ? <option value="">Choose…</option> : null}
            {courseTypes.map((t) => (
              <option key={t.valueId} value={t.valueId}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className={d.field} style={{ marginTop: 14 }}>
        <label className={s.label} htmlFor={`${id}-title`}>
          Title
        </label>
        <input
          id={`${id}-title`}
          name="title"
          required
          maxLength={255}
          defaultValue={course?.title}
          placeholder="e.g. Anatomy & Physiology"
          className={s.input}
        />
      </div>
      <div className={d.field} style={{ marginTop: 14, maxWidth: 160 }}>
        <label className={s.label} htmlFor={`${id}-credits`}>
          Credits
        </label>
        <input
          id={`${id}-credits`}
          name="credits"
          type="number"
          step="0.5"
          min="0"
          max="999.99"
          defaultValue={course?.credits ?? ""}
          placeholder="Optional"
          className={s.input}
        />
      </div>
    </>
  );
}

export function AddCourseButton({
  courseTypes,
  returnTo,
}: {
  courseTypes: CourseType[];
  returnTo: string;
}) {
  return (
    <SkyDialogButton
      label="Add course"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a course"
    >
      <form action={createCourse} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <CourseFields id="new-course" courseTypes={courseTypes} />
        <Actions label="Add" pending="Adding…" />
      </form>
    </SkyDialogButton>
  );
}

/** Code, title, type and credits; switch the course off or back on. */
export function EditCourseButton({
  course,
  courseTypes,
  canEdit,
  canToggle,
  returnTo,
}: {
  course: CourseForEdit;
  courseTypes: CourseType[];
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  const id = `course-${course.courseId}`;
  const editing = canEdit && course.isActive;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={`${course.code} · ${course.title}`}
    >
      {editing ? (
        <form action={updateCourse} className={d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="courseId" value={course.courseId} />
          <CourseFields id={id} courseTypes={courseTypes} course={course} />
          <Actions label="Save" pending="Saving…" />
        </form>
      ) : null}
      {canToggle ? (
        <form action={toggleCourseActive} className={editing ? d.dangerZone : d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="courseId" value={course.courseId} />
          <input type="hidden" name="nextActive" value={course.isActive ? 0 : 1} />
          {course.isActive ? (
            <>
              <p>
                {course.usedIn.length
                  ? `Switching it off hides it from new curricula. It stays in ${course.usedIn.join(", ")}.`
                  : "Switching it off hides it from lists. Nothing is deleted."}
              </p>
              <div className={s.dialogActions}>
                {!editing ? (
                  <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
                    Cancel
                  </button>
                ) : null}
                <SkySubmit
                  className={`${s.button} ${course.usedIn.length ? s.dangerSolid : s.danger}`}
                  pendingLabel="Switching off…"
                >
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
      {!editing && !canToggle ? (
        <form method="dialog" className={d.dialogForm}>
          <p>You can view this course but not change it.</p>
          <div className={s.dialogActions}>
            <button type="submit" className={`${s.button} ${s.ghost}`}>
              Close
            </button>
          </div>
        </form>
      ) : null}
    </SkyDialogButton>
  );
}

function UnitFields({
  id,
  unit,
  nextNo,
  parts,
}: {
  id: string;
  unit?: UnitForEdit;
  nextNo?: number;
  /** Parts the subject has already: "Anatomy", "Physiology". */
  parts: string[];
}) {
  return (
    <>
      <div className={d.field}>
        <label className={s.label} htmlFor={`${id}-title`}>
          Title
        </label>
        <input
          id={`${id}-title`}
          name="title"
          required
          maxLength={255}
          defaultValue={unit?.title}
          placeholder="e.g. The skeletal system"
          className={s.input}
          autoFocus={!unit}
        />
      </div>
      <div className={c.unitNumbers}>
        <div>
          <label className={s.label} htmlFor={`${id}-no`}>
            Unit no.
          </label>
          <input
            id={`${id}-no`}
            name="unitNo"
            type="number"
            min={1}
            max={500}
            required
            defaultValue={unit?.unitNo ?? nextNo}
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${id}-hours`}>
            Hours
          </label>
          <input
            id={`${id}-hours`}
            name="hours"
            type="number"
            min={0}
            max={5000}
            required
            defaultValue={unit?.hours ?? ""}
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${id}-practical`}>
            Practical hours
          </label>
          <input
            id={`${id}-practical`}
            name="practicalHours"
            type="number"
            min={0}
            max={5000}
            defaultValue={unit?.practicalHours || ""}
            placeholder="0"
            className={s.input}
          />
        </div>
        <div>
          <label className={s.label} htmlFor={`${id}-part`}>
            Part <span className={s.optional}>Optional</span>
          </label>
          <input
            id={`${id}-part`}
            name="part"
            maxLength={80}
            list={parts.length > 0 ? `${id}-parts` : undefined}
            defaultValue={unit ? (unit.part ?? "") : (parts.at(-1) ?? "")}
            placeholder="e.g. Anatomy"
            className={s.input}
          />
          {parts.length > 0 ? (
            <datalist id={`${id}-parts`}>
              {parts.map((x) => (
                <option key={x} value={x} />
              ))}
            </datalist>
          ) : null}
        </div>
      </div>
      <p className={s.hint}>The practical hours are part of the hours of the unit.</p>
      <div className={d.field} style={{ marginTop: 14 }}>
        <label className={s.label} htmlFor={`${id}-content`}>
          Topics, one on each line
        </label>
        <textarea
          id={`${id}-content`}
          name="content"
          maxLength={15000}
          rows={9}
          defaultValue={unit?.content ?? ""}
          placeholder={"Bones: types, structure\nJoints\nPractical: Study of bones"}
          className={`${s.input} ${c.textarea}`}
        />
        <p className={s.hint}>Start a practical one with “Practical:”.</p>
      </div>
      <div className={d.field} style={{ marginTop: 14 }}>
        <label className={s.label} htmlFor={`${id}-outcome`}>
          Learning outcome <span className={s.optional}>Optional</span>
        </label>
        <textarea
          id={`${id}-outcome`}
          name="learningOutcome"
          maxLength={4000}
          defaultValue={unit?.learningOutcome ?? ""}
          className={`${s.input} ${c.textarea}`}
        />
      </div>
    </>
  );
}

/** Someone read the prepared units through: nothing more to check. */
export function UnitsRightButton({ courseId, returnTo }: { courseId: number; returnTo: string }) {
  return (
    <form action={confirmSyllabusUnits}>
      <input type="hidden" name="returnTo" value={returnTo} />
      <input type="hidden" name="courseId" value={courseId} />
      <SkySubmit className={`${s.button} ${s.primary} ${s.small}`} pendingLabel="Saving…">
        Units are right
      </SkySubmit>
    </form>
  );
}

export function AddUnitButton({
  courseId,
  nextNo,
  parts,
  returnTo,
}: {
  courseId: number;
  nextNo: number;
  parts: string[];
  returnTo: string;
}) {
  return (
    <SkyDialogButton
      label="Add unit"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a syllabus unit"
      dialogClassName={c.xwide}
    >
      <form action={createSyllabusUnit} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="courseId" value={courseId} />
        <UnitFields id="new-unit" nextNo={nextNo} parts={parts} />
        <Actions label="Add" pending="Adding…" />
      </form>
    </SkyDialogButton>
  );
}

export function EditUnitButton({
  unit,
  parts,
  canEdit,
  canToggle,
  returnTo,
}: {
  unit: UnitForEdit;
  parts: string[];
  canEdit: boolean;
  canToggle: boolean;
  returnTo: string;
}) {
  const editing = canEdit && unit.isActive;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={`Unit ${unit.unitNo} · ${unit.title}`}
      dialogClassName={c.xwide}
    >
      {editing ? (
        <form action={updateSyllabusUnit} className={d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="unitId" value={unit.unitId} />
          <input type="hidden" name="courseId" value={unit.courseId} />
          <UnitFields id={`unit-${unit.unitId}`} unit={unit} parts={parts} />
          <Actions label="Save" pending="Saving…" />
        </form>
      ) : null}
      {canToggle ? (
        <form action={toggleSyllabusUnitActive} className={editing ? d.dangerZone : d.dialogForm}>
          <input type="hidden" name="returnTo" value={returnTo} />
          <input type="hidden" name="unitId" value={unit.unitId} />
          <input type="hidden" name="nextActive" value={unit.isActive ? 0 : 1} />
          {unit.isActive ? (
            <>
              <p>Switching it off hides it from the syllabus. Nothing is deleted.</p>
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
      {!editing && !canToggle ? (
        <form method="dialog" className={d.dialogForm}>
          <p>You can view this unit but not change it.</p>
          <div className={s.dialogActions}>
            <button type="submit" className={`${s.button} ${s.ghost}`}>
              Close
            </button>
          </div>
        </form>
      ) : null}
    </SkyDialogButton>
  );
}
