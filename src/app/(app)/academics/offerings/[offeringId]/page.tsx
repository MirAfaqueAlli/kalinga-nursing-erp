import { Power } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import { ChangeTeachers } from "@/components/academics/assign-teachers";
import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkyMore } from "@/components/sky/more-menu";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import st from "@/components/students/students.module.css";
import { listYearSpans } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { listRotations } from "@/lib/clinical";
import { deptInScope, getDepartmentScope, OFFERING_DEPARTMENT } from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { partsToTeach, roleForClass, rolesOf } from "@/lib/subject-rules";
import { findSubjectPlace, listSubjectBatches, listSubjects, listTeacherChoices, toAssign } from "@/lib/subjects";
import { listTimetable, type TimetableClass } from "@/lib/timetable";
import { classState, dayInYear, isExtraClass } from "@/lib/timetable-grid-rules";
import { formatTimeShort, weekdayLabel } from "@/lib/timetable-rules";

import { assignTeachers, removeSubject, restoreSubject } from "../../subject-actions";

const HOME = "/academics/offerings";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One subject of a batch: each type of class with its teachers, timings and hospital postings. */
export default async function SubjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ offeringId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("academics.offering.view");
  const [{ offeringId }, sp] = await Promise.all([params, searchParams]);
  const id = Number(offeringId);
  const [place, years] = await Promise.all([findSubjectPlace(id), listYearSpans()]);
  const ay = years.find((y) => y.ayId === place?.ayId);
  if (!place || !ay) notFound();
  const today = todayKolkataIso();
  const isOver = !!ay.endDate && ay.endDate < today;
  const canPostings = hasPermission(session, "clinical.posting.view");
  const canTimetable = hasPermission(session, "academics.timetable.view");

  const [batches, list, master, week, rotations, [editScope, switchScope]] = await Promise.all([
    listSubjectBatches(ay),
    listSubjects({ ayId: ay.ayId, batchIds: [place.batchId], today }),
    getMaster("offering_faculty_role", { includeInactive: true }),
    listTimetable(ay.ayId),
    canPostings ? listRotations({ batchId: place.batchId, phase: "all" }) : Promise.resolve([]),
    Promise.all(
      ["academics.offering.edit", "academics.offering.deactivate"].map((any) =>
        getDepartmentScope(session, { any, own: OFFERING_DEPARTMENT }),
      ),
    ),
  ]);
  const x = list.find((s) => s.offeringId === id);
  const batch = batches.find((b) => b.batchId === place.batchId);
  if (!x || !batch) notFound();

  const canEdit = x.isActive && !isOver && deptInScope(editScope, batch.deptId);
  const canSwitch = !isOver && deptInScope(switchScope, batch.deptId);
  const choices = canEdit ? await listTeacherChoices(ay.ayId, today) : [];
  const path = `${HOME}/${id}`;
  const activeCodes = master.filter((m) => m.isActive).map((m) => m.code);
  const partLabel = (code: string) => master.find((m) => m.code === code)?.label ?? code;
  const hidden = (
    <>
      <input type="hidden" name="returnTo" value={path} />
      <input type="hidden" name="id" value={id} />
    </>
  );

  // Classes of a normal week, with changes still to come; a finished year shows its last week.
  const day = dayInYear(today, ay);
  const classes = week.filter(
    (k) => k.offeringId === id && (k.typeCode ?? k.slotType) !== "free" && !isExtraClass(k) && classState(k, ay, day) !== "over",
  );
  const kinds = classes.flatMap((k) => roleForClass(k.typeCode ?? k.slotType) ?? []);
  const taught = x.teachers.flatMap((t) => rolesOf(t.role));
  const parts = partsToTeach(x.hours, [...taught, ...kinds], activeCodes);
  const classesOf = (code: string) => classes.filter((k) => (roleForClass(k.typeCode ?? k.slotType) ?? parts[0]) === code);
  const postings = rotations.filter((p) => p.ccId === x.ccId && p.status !== "cancelled");
  const total = [...x.hours.values()].reduce((n, h) => n + h, 0);

  const dates = (k: TimetableClass) =>
    [
      classState(k, ay, day) === "coming" && k.validFrom ? `from ${formatIndiaDate(k.validFrom)}` : null,
      k.validTo && (!ay.endDate || k.validTo < ay.endDate) ? `until ${formatIndiaDate(k.validTo)}` : null,
    ]
      .filter(Boolean)
      .join(", ");

  const block = (code: string) => {
    const teachers = x.teachers.filter((t) => rolesOf(t.role).includes(code));
    const mine = classesOf(code);
    const now = mine.filter((k) => classState(k, ay, day) === "now");
    const hours = x.hours.get(code) ?? 0;
    const clinical = code === "clinical";
    const timetable = `/academics/timetable?view=batch&batchId=${batch.batchId}&ayId=${ay.ayId}`;
    const onTimetable = now.length > 0 ? `${plural(now.length, "class", "classes")} a week` : "Not on timetable";
    return (
      <section key={code} className={`${sky.card} ${sky.rise}`}>
        <div className={`${a.cardHead} ${st.pad}`}>
          <h2 className={c.headTitle}>
            {partLabel(code)}
            <small>{hours > 0 ? `${hours} hours` : "No hours in the Curriculum"}</small>
          </h2>
          {x.isActive ? (
            <div>
              {clinical && now.length === 0 ? null : canTimetable ? (
                <Link href={timetable} className={st.link}>
                  {onTimetable}
                </Link>
              ) : (
                <span className={c.quiet}>{onTimetable}</span>
              )}
              {!clinical ? null : canPostings ? (
                <Link href={`/clinical/rotations?batchId=${batch.batchId}`} className={st.link}>
                  Hospital postings
                </Link>
              ) : (
                <span className={c.quiet}>Hospital postings</span>
              )}
            </div>
          ) : null}
        </div>

        {teachers.length > 0 ? (
          <ul className={c.people}>
            {teachers.map((t) => {
              const n = now.filter((k) => k.staffId === t.staffId).length;
              return (
                <li key={t.staffId}>
                  <Avatar name={t.name} seed={t.staffId} />
                  <span>
                    <strong>{t.name}</strong>
                    <small>
                      {t.status !== "active" ? <b className={c.missing}>No longer works here</b> : t.designation}
                      {n > 0 ? ` · ${plural(n, "class", "classes")} a week` : ""}
                    </small>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={`${c.noTeacher} ${c.missing}`}>No teacher</p>
        )}

        {mine.length > 0 ? (
          <ul className={c.when} aria-label="Classes">
            {mine.map((k) => (
              <li key={k.slotId}>
                <strong>{weekdayLabel(k.dayOfWeek)}</strong>
                <span>
                  {formatTimeShort(k.startTime)}–{formatTimeShort(k.endTime)}
                </span>
                <span>{[k.sectionName ? `Section ${k.sectionName}` : null, dates(k)].filter(Boolean).join(" · ")}</span>
                {k.staffId === null ? (
                  <b className={c.missing}>No teacher</b>
                ) : (
                  <span className={k.staffLeft ? c.missing : undefined}>
                    {k.staffName}
                    {k.staffLeft ? " (left)" : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {clinical && canPostings ? (
          postings.length > 0 ? (
            <ul className={c.when} aria-label="Hospital postings">
              {postings.map((p) => (
                <li key={p.rotationId}>
                  <Link href={`/clinical/rotations/${p.rotationId}`}>{p.areaName}</Link>
                  <span>
                    {formatIndiaDate(p.startDate)} to {formatIndiaDate(p.endDate)}
                  </span>
                  <span>{[p.hospitalName, p.sectionName ? `Section ${p.sectionName}` : null].filter(Boolean).join(" · ")}</span>
                  {p.supervisorName ? <span>Supervisor {p.supervisorName}</span> : <b className={c.missing}>No supervisor</b>}
                </li>
              ))}
            </ul>
          ) : (
            <p className={c.noneYet}>No postings for this subject yet</p>
          )
        ) : null}
      </section>
    );
  };

  const assign = toAssign(x, activeCodes);
  const otherYear = batch.yearNo !== null && x.yearNo !== batch.yearNo;
  return (
    <SkyPage>
      <SkyHero
        back={{ href: `${HOME}?batchId=${batch.batchId}&ayId=${ay.ayId}` }}
        badge={`${batch.name}, ${ordinalYear(x.yearNo)}`}
        badgeText={isOver ? `${ay.label}, finished` : ay.label}
        title={x.title}
        text={[x.code, total > 0 ? `${total} hours` : null].filter(Boolean).join(" · ")}
        actions={
          <>
            {canEdit ? (
              <ChangeTeachers
                key={`${assign.was}#${assign.alone}`}
                action={assignTeachers}
                returnTo={path}
                subject={assign}
                parts={master
                  .filter((m) => m.isActive || taught.includes(m.code))
                  .map((m) => ({ code: m.code, label: m.label }))}
                people={choices.map(({ subjects, ...p }) => ({
                  ...p,
                  otherSubjects: subjects.filter((s) => s.offeringId !== id).length,
                }))}
              />
            ) : null}
            {!canSwitch ? null : x.isActive ? (
              <SkyMore
                items={[
                  {
                    key: "off",
                    label: "Switch off",
                    icon: <Power size={16} aria-hidden />,
                    title: `Switch off ${x.title}?`,
                    content:
                      x.openExams.length > 0 ? (
                        <p className={`${a.formNote} ${a.noteRed}`} style={{ marginTop: 16 }}>
                          {x.openExams.join(", ")} has a paper of this subject. Take that paper out first.
                        </p>
                      ) : (
                        <KeepForm action={removeSubject} submitLabel="Switch off" pendingLabel="Switching off…" danger className={r.dialogForm}>
                          {hidden}
                          <p>
                            {batch.name} will not study it in {ay.label}. You can switch it on again later.
                            {x.held > 0 ? ` Attendance taken for ${plural(x.held, "class", "classes")} stays.` : ""}
                          </p>
                          {x.classes.length > 0 ? (
                            <div className={`${a.formNote} ${a.noteAmber}`} style={{ marginTop: 14 }}>
                              {plural(x.classes.length, "class comes", "classes come")} off the timetable, with any cover arranged.
                            </div>
                          ) : null}
                        </KeepForm>
                      ),
                  },
                ]}
              />
            ) : (
              <form action={restoreSubject}>
                {hidden}
                <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Switching on…">
                  Switch on
                </SkySubmit>
              </form>
            )}
          </>
        }
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {!x.isActive || otherYear || !x.inCurriculum ? (
        <div className={c.pills} style={{ marginBottom: 16 }}>
          {!x.isActive ? <span className={`${sky.pill} ${sky.pillAmber}`}>Not taught this year</span> : null}
          {otherYear ? <span className={`${sky.pill} ${sky.pillAmber}`}>{ordinalYear(x.yearNo)} subject</span> : null}
          {!x.inCurriculum ? <span className={`${sky.pill} ${sky.pillAmber}`}>Not in the Curriculum now</span> : null}
        </div>
      ) : null}

      <div className={c.batchCards}>{parts.map(block)}</div>
    </SkyPage>
  );
}
