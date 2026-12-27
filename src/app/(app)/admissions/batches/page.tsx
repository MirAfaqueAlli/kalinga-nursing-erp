import { asc, desc, eq } from "drizzle-orm";
import { Layers, Pencil, Plus, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import b from "@/components/admissions/batches.module.css";
import { BatchCreateForm } from "@/components/batch-form";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { db } from "@/db";
import { academicYear, batch, programme, section, staff } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { batchInScope, getBatchScope, PROMOTE_COORDINATE, SECTION_COORDINATE } from "@/lib/batch-coordination";
import { isOpenBatch } from "@/lib/batch-rules";
import { getBatchRosters } from "@/lib/batch-sections";
import { getBatchStates } from "@/lib/batch-states";
import { todayKolkataIso } from "@/lib/leave-rules";
import { STUDENT_PAGES } from "@/lib/student-access-rules";

import {
  assignEnrollmentSections,
  createBatch,
  createSection,
  toggleBatchActive,
  toggleSectionActive,
  updateBatch,
  updateSection,
} from "../actions";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function BatchesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["student.batch.view", SECTION_COORDINATE]);
  const seesAll = hasPermission(session, "student.batch.view");
  const { error, notice } = await searchParams;

  const canAdd = hasPermission(session, "student.batch.add");
  const canEdit = hasPermission(session, "student.batch.edit");
  const canDeactivate = hasPermission(session, "student.batch.deactivate");
  const canSeeStudents = hasAnyPermission(session, STUDENT_PAGES);
  // Sections and their students: every batch with the batch permissions, or the batches one coordinates.
  const [addScope, editScope, toggleScope, promoteScope] = await Promise.all([
    ...["student.batch.add", "student.batch.edit", "student.batch.deactivate"].map((any) =>
      getBatchScope(session, { any, own: SECTION_COORDINATE }),
    ),
    getBatchScope(session, { any: "student.promote", own: PROMOTE_COORDINATE }),
  ]);

  const [allBatches, sections, programmes, staffList, states, currentYear] = await Promise.all([
    db
      .select({
        batchId: batch.batchId,
        programmeId: batch.programmeId,
        name: batch.name,
        startYear: batch.startYear,
        endYear: batch.endYear,
        coordinatorStaffId: batch.coordinatorStaffId,
        isActive: batch.isActive,
        programmeName: programme.name,
        coordinatorName: staff.name,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .orderBy(desc(batch.startYear), asc(batch.name)),
    db.select().from(section).orderBy(section.batchId, section.name),
    db
      .select({ programmeId: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(programme.name),
    db
      .select({ staffId: staff.staffId, name: staff.name })
      .from(staff)
      .where(eq(staff.status, "active"))
      .orderBy(staff.name),
    getBatchStates(),
    db
      .select({ startDate: academicYear.startDate })
      .from(academicYear)
      .where(eq(academicYear.isCurrent, 1))
      .limit(1),
  ]);

  // Without the right to see every batch: the ones they coordinate.
  const batches = seesAll ? allBatches : allBatches.filter((x) => batchInScope(editScope, x.batchId));

  const sectionsOf = (batchId: number) => sections.filter((s) => s.batchId === batchId);
  const rosterBatchIds = batches
    .filter(
      (x) =>
        x.isActive === 1 &&
        batchInScope(editScope, x.batchId) &&
        sections.some((s) => s.batchId === x.batchId && s.isActive === 1),
    )
    .map((x) => x.batchId);
  const rosters = await getBatchRosters(rosterBatchIds);

  const defaultStartYear = Number(
    (currentYear[0]?.startDate ?? todayKolkataIso()).slice(0, 4),
  );
  const stateOf = (x: { batchId: number }) => states.get(x.batchId)?.state;
  const running = batches.filter((x) => isOpenBatch(stateOf(x)));
  const passedOut = batches.filter((x) => stateOf(x) === "passed_out");
  const switchedOff = batches.filter((x) => x.isActive !== 1);

  const row = (x: (typeof batches)[number]) => {
    const active = x.isActive === 1;
    const own = sectionsOf(x.batchId);
    const liveSections = own.filter((s) => s.isActive === 1);
    const { state, students, completed } = states.get(x.batchId) ?? { state: "current", students: 0, completed: 0 };
    const isOver = state === "passed_out";
    const roster = rosters.get(x.batchId) ?? [];
    const unplaced = roster.filter((s) => s.sectionId == null).length;
    const mayAddSection = active && batchInScope(addScope, x.batchId);
    const mayEditSections = batchInScope(editScope, x.batchId);
    const mayToggleSections = batchInScope(toggleScope, x.batchId);
    const showSections = active && !(isOver && completed > 0) && (mayAddSection || mayEditSections || mayToggleSections);
    // Switching off is only for a batch made by mistake, so never once students completed in it.
    const maySwitch = canDeactivate && completed === 0;
    const showEdit = (canEdit && active) || maySwitch;
    const blockers = [
      students > 0 ? plural(students, "student") : null,
      liveSections.length > 0 ? plural(liveSections.length, "section") : null,
    ].filter(Boolean);

    return (
      <li key={x.batchId} id={`batch-${x.batchId}`} className={`${r.row} ${b.row} ${active ? "" : r.off}`}>
        <div className={r.who}>
          <span className={r.code} aria-hidden>
            {String(x.startYear).slice(2)}
          </span>
          <div style={{ minWidth: 0 }}>
            <span className={r.name} title={x.name}>
              {x.name}
            </span>
            <span className={r.sub}>
              {x.name.includes(String(x.startYear)) ? "" : `${x.startYear}–${x.endYear} · `}
              {x.coordinatorName ? `Coordinator ${x.coordinatorName}` : "No coordinator"}
            </span>
          </div>
        </div>

        <div className={`${r.mid} ${b.mid}`}>
          <span className={b.fig}>
            <Users size={15} aria-hidden />
            {state === "course_over" ? (
              batchInScope(promoteScope, x.batchId) ? (
                <Link href={`/students/promotions?batchId=${x.batchId}`}>{plural(students, "student")} to complete</Link>
              ) : (
                `${plural(students, "student")} to complete`
              )
            ) : !isOver ? (
              plural(students, "student")
            ) : completed === 0 ? (
              "No students"
            ) : canSeeStudents ? (
              <Link href={`/students/directory?batchId=${x.batchId}`}>{plural(completed, "student")} passed out</Link>
            ) : (
              `${plural(completed, "student")} passed out`
            )}
          </span>
          {isOver || state === "course_over" ? null : (
            <span className={b.fig}>
              <Layers size={15} aria-hidden />
              {liveSections.length > 0
                ? `Sections ${liveSections.map((s) => s.name).join(", ")}`
                : "No sections"}
            </span>
          )}
          {state === "course_over" ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>Course over</span>
          ) : null}
          {state === "current" && liveSections.length > 0 && unplaced > 0 ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>{unplaced} not in a section</span>
          ) : null}
        </div>

        <div className={`${r.actions} ${b.actions}`}>
          {showSections ? (
            <SkyDialogButton
              label="Sections"
              icon={<Layers size={14} aria-hidden />}
              className={`${sky.button} ${sky.ghost} ${sky.small}`}
              title={`${x.name}: sections`}
              dialogClassName={a.wide}
            >
              <div className={r.dialogForm}>
                {own.length === 0 ? (
                  <p>No sections. The whole batch works as one class; add sections only to split it.</p>
                ) : (
                  <ul className={b.sections}>
                    {own.map((s) => (
                      <li key={s.sectionId} className={s.isActive === 1 ? "" : b.secOff}>
                        {mayEditSections && s.isActive === 1 ? (
                          <form action={updateSection} className={b.secForm}>
                            <input type="hidden" name="sectionId" value={s.sectionId} />
                            <input
                              name="name"
                              defaultValue={s.name}
                              required
                              maxLength={50}
                              aria-label="Section name"
                              className={`${sky.input} ${b.secName}`}
                            />
                            <label className={b.cap}>
                              Seats
                              <input
                                name="capacity"
                                type="number"
                                min={0}
                                defaultValue={s.capacity}
                                aria-label={`Seats in ${s.name} (0 = no limit)`}
                                className={`${sky.input} ${b.secCap}`}
                              />
                            </label>
                            <SkySubmit className={`${sky.button} ${sky.ghost} ${sky.small}`} pendingLabel="Saving…">
                              Save
                            </SkySubmit>
                          </form>
                        ) : (
                          <span className={b.secText}>
                            <strong>{s.name}</strong> · {s.capacity ? `${s.capacity} seats` : "No seat limit"}
                            {s.isActive === 1 ? "" : " · switched off"}
                          </span>
                        )}
                        {mayToggleSections ? (
                          <form action={toggleSectionActive}>
                            <input type="hidden" name="sectionId" value={s.sectionId} />
                            <input type="hidden" name="isActive" value={s.isActive === 1 ? "0" : "1"} />
                            <SkySubmit
                              className={`${sky.button} ${sky.small} ${s.isActive === 1 ? sky.danger : sky.ghost}`}
                              pendingLabel="…"
                            >
                              {s.isActive === 1 ? "Switch off" : "Switch on"}
                            </SkySubmit>
                          </form>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
                {mayAddSection ? (
                  <form action={createSection} className={`${b.secForm} ${b.addSection}`}>
                    <input type="hidden" name="batchId" value={x.batchId} />
                    <input
                      name="name"
                      required
                      maxLength={50}
                      placeholder={own.length === 0 ? "A" : "New section"}
                      aria-label="New section name"
                      className={`${sky.input} ${b.secName}`}
                    />
                    <label className={b.cap}>
                      Seats
                      <input
                        name="capacity"
                        type="number"
                        min={0}
                        defaultValue={0}
                        aria-label="Seats (0 = no limit)"
                        className={`${sky.input} ${b.secCap}`}
                      />
                    </label>
                    <SkySubmit className={`${sky.button} ${sky.primary} ${sky.small}`} pendingLabel="Adding…">
                      <Plus size={14} aria-hidden /> Add section
                    </SkySubmit>
                  </form>
                ) : null}
                <p className={b.hint}>Seats 0 means no limit.</p>

                {mayEditSections && liveSections.length > 0 ? (
                  <div className={r.dangerZone}>
                    <h4 className={b.subHead}>Students in sections</h4>
                    {roster.length === 0 ? (
                      <p>No students in this batch yet.</p>
                    ) : (
                      <form action={assignEnrollmentSections}>
                        <input type="hidden" name="batchId" value={x.batchId} />
                        <ul className={b.roster}>
                          {roster.map((st) => (
                            <li key={st.enrollmentId}>
                              <span className={b.rosterName}>
                                <strong>{st.name}</strong>
                                {st.admissionNo}
                                {st.rollNo ? ` · Roll ${st.rollNo}` : ""} · Year {st.yearNo}
                              </span>
                              <input type="hidden" name={`from_${st.enrollmentId}`} value={st.sectionId ?? ""} />
                              <select
                                name={`section_${st.enrollmentId}`}
                                aria-label={`Section for ${st.name}`}
                                defaultValue={st.sectionId ?? ""}
                                className={`${sky.select} ${b.rosterPick}`}
                              >
                                <option value="">No section</option>
                                {liveSections.map((s) => (
                                  <option key={s.sectionId} value={s.sectionId}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </li>
                          ))}
                        </ul>
                        <div className={sky.dialogActions}>
                          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
                            Save sections
                          </SkySubmit>
                        </div>
                      </form>
                    )}
                  </div>
                ) : null}
                <div className={sky.dialogActions}>
                  <SkyCancel label="Close" />
                </div>
              </div>
            </SkyDialogButton>
          ) : null}

          {showEdit ? (
            <SkyDialogButton
              label="Edit"
              icon={<Pencil size={14} aria-hidden />}
              className={`${sky.button} ${sky.ghost} ${sky.small}`}
              title={x.name}
            >
              {canEdit && active ? (
                <form action={updateBatch} className={r.dialogForm}>
                  <input type="hidden" name="batchId" value={x.batchId} />
                  <div className={r.field}>
                    <label className={sky.label} htmlFor={`b${x.batchId}-name`}>
                      Name
                    </label>
                    <input
                      id={`b${x.batchId}-name`}
                      name="name"
                      required
                      maxLength={150}
                      defaultValue={x.name}
                      className={sky.input}
                    />
                  </div>
                  <div className={`${r.fields} ${b.gapTop}`}>
                    <div>
                      <label className={sky.label} htmlFor={`b${x.batchId}-start`}>
                        Start year
                      </label>
                      <input
                        id={`b${x.batchId}-start`}
                        name="startYear"
                        type="number"
                        min={2000}
                        max={2100}
                        required
                        defaultValue={x.startYear}
                        className={sky.input}
                      />
                    </div>
                    <div>
                      <label className={sky.label} htmlFor={`b${x.batchId}-end`}>
                        End year
                      </label>
                      <input
                        id={`b${x.batchId}-end`}
                        name="endYear"
                        type="number"
                        min={2000}
                        max={2100}
                        required
                        defaultValue={x.endYear}
                        className={sky.input}
                      />
                    </div>
                  </div>
                  <div className={`${r.field} ${b.gapTop}`}>
                    <label className={sky.label} htmlFor={`b${x.batchId}-coord`}>
                      Coordinator
                    </label>
                    <select
                      id={`b${x.batchId}-coord`}
                      name="coordinatorStaffId"
                      defaultValue={x.coordinatorStaffId ?? ""}
                      className={sky.select}
                    >
                      <option value="">None</option>
                      {staffList.map((st) => (
                        <option key={st.staffId} value={st.staffId}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={sky.dialogActions}>
                    <SkyCancel />
                    <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
                      Save
                    </SkySubmit>
                  </div>
                </form>
              ) : null}

              {maySwitch ? (
                <form action={toggleBatchActive} className={canEdit && active ? r.dangerZone : r.dialogForm}>
                  <input type="hidden" name="batchId" value={x.batchId} />
                  <input type="hidden" name="isActive" value={active ? "0" : "1"} />
                  {active ? (
                    blockers.length > 0 ? (
                      <p>
                        Can&apos;t be switched off while it has {blockers.join(" and ")}
                        {liveSections.length > 0 ? " (switch the sections off first)" : ""}.
                      </p>
                    ) : (
                      <>
                        <p>Only for a batch made by mistake. It disappears from admissions and lists; nothing is deleted.</p>
                        <div className={sky.dialogActions}>
                          <SkySubmit className={`${sky.button} ${sky.danger}`} pendingLabel="Switching off…">
                            Switch off
                          </SkySubmit>
                        </div>
                      </>
                    )
                  ) : (
                    <>
                      <p>Switched off. Switch it back on to admit students into it again.</p>
                      <div className={sky.dialogActions}>
                        <SkyCancel />
                        <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Switching on…">
                          Switch on
                        </SkySubmit>
                      </div>
                    </>
                  )}
                </form>
              ) : null}
            </SkyDialogButton>
          ) : null}
        </div>
      </li>
    );
  };

  // Running batches grouped by programme, newest first within each.
  const byProgramme = new Map<string, typeof running>();
  for (const x of running) byProgramme.set(x.programmeName, [...(byProgramme.get(x.programmeName) ?? []), x]);
  const groups = [...byProgramme.entries()].sort((p, q) => p[0].localeCompare(q[0]));

  return (
    <SkyPage>
      <SkyHero
        back={{ href: seesAll ? "/admissions" : "/students" }}
        badge={seesAll ? "Admissions" : "Students"}
        title={seesAll ? "Batches & Sections" : "Sections"}
        actions={
          canAdd && programmes.length > 0 ? (
            <SkyDialogButton
              label="Add batch"
              icon={<Plus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add batch"
            >
              <BatchCreateForm
                action={createBatch}
                programmes={programmes}
                staffList={staffList}
                defaultStartYear={defaultStartYear}
              />
            </SkyDialogButton>
          ) : null
        }
      />

      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />

      {batches.length === 0 ? (
        <SkyEmpty icon={<Layers size={22} />} title="No batches yet" text={canAdd ? "Add the first batch to start admitting students." : undefined} />
      ) : (
        <>
          {groups.map(([name, list]) => (
            <section key={name}>
              {groups.length > 1 ? <h2 className={r.groupLabel}>{name}</h2> : null}
              <ul className={`${r.list} ${sky.card} ${sky.rise}`}>{list.map(row)}</ul>
            </section>
          ))}
          {running.length === 0 ? (
            <SkyEmpty icon={<Layers size={22} />} title="No running batches" />
          ) : null}
          {passedOut.length > 0 ? (
            <section>
              <h2 className={r.groupLabel}>Passed out ({passedOut.length})</h2>
              <ul className={`${r.list} ${sky.card}`}>{passedOut.map(row)}</ul>
            </section>
          ) : null}
          {switchedOff.length > 0 ? (
            <section>
              <h2 className={r.groupLabel}>Switched off ({switchedOff.length})</h2>
              <ul className={`${r.list} ${sky.card}`}>{switchedOff.map(row)}</ul>
            </section>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
