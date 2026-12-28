import { asc, eq, inArray, or } from "drizzle-orm";
import { CalendarPlus, Copy, Pencil, Plus, Stethoscope, Table2, X } from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import { TeacherWeeks, type TeacherWeek } from "@/components/academics/teacher-weeks";
import { ClassForm, CopyForm, ExtraClassForm, type ClassOptions } from "@/components/academics/timetable-forms";
import { TimetableGrid, type GridClass } from "@/components/academics/timetable-grid";
import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Rows } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { institution, programme } from "@/db/schema";
import { listYearSpans } from "@/lib/academic-calendar";
import { addDaysIso, formatTimeShort, getIsoDayOfWeek, weekdayLabel } from "@/lib/academics";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { batchInScope, getBatchScope } from "@/lib/batch-coordination";
import { ordinalYear } from "@/lib/batch-rules";
import { TIMETABLE_TASK } from "@/lib/batch-task";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { chooseYear } from "@/lib/subject-rules";
import { listSubjectBatches, listSubjects, syncSubjects } from "@/lib/subjects";
import {
  getBreaks,
  getClassLengths,
  listHospitalDuty,
  listSections,
  listTeachingStaff,
  listTimetable,
  loadBatchHours,
  type HoursPart,
  type TimetableClass,
} from "@/lib/timetable";
import { classState, dayInYear, isExtraClass, studentWeek, weekColumns, weekHours } from "@/lib/timetable-grid-rules";

import { addExtraClass, copyTimetable, removeTimetableClass, saveClass } from "../timetable-actions";

const HOME = "/academics/timetable";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function TimetablePage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    ayId?: string;
    programmeId?: string;
    yearNo?: string;
    batchId?: string;
    sectionId?: string;
    staffId?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("academics.timetable.view");
  const sp = await searchParams;
  const today = todayKolkataIso();

  const [scope, years] = await Promise.all([getBatchScope(session, TIMETABLE_TASK), listYearSpans()]);
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="Timetable" />
        <SkyEmpty icon={<Table2 size={22} aria-hidden />} title="Add an academic year first" />
      </SkyPage>
    );
  }
  const isOver = !!ay.endDate && ay.endDate < today;
  const day = dayInYear(today, ay);

  const [batches, people, types, all, [inst]] = await Promise.all([
    listSubjectBatches(ay),
    listTeachingStaff(),
    getMaster("slot_type"),
    listTimetable(ay.ayId),
    db.select({ name: institution.name }).from(institution).limit(1),
  ]);
  const courses = await db
    .select({ programmeId: programme.programmeId, name: programme.name, years: programme.durationYears })
    .from(programme)
    .where(or(eq(programme.isActive, 1), inArray(programme.programmeId, [0, ...batches.map((b) => b.programmeId)])))
    .orderBy(asc(programme.name));

  // The normal week: what runs from tomorrow and what is coming. Changed classes leave no old versions
  // behind, also not on the day of the change.
  const shown = dayInYear(addDaysIso(today, 1), ay);
  const week = all.filter((x) => !isExtraClass(x) && classState(x, ay, shown) !== "over");
  const extras = all
    .filter((x) => isExtraClass(x) && (x.validFrom ?? "") >= today)
    .sort((x, y) => `${x.validFrom}${x.startTime}`.localeCompare(`${y.validFrom}${y.startTime}`));

  // Those who can't change any timetable start with their own.
  const own = people.find((p) => p.userId === session.userId);
  const editsSome = batches.some((b) => batchInScope(scope, b.batchId));
  const byTeacher =
    sp.view === "teacher" || (!sp.view && !sp.batchId && !sp.programmeId && !editsSome && !!own);

  const teachers = [
    ...people.map(({ staffId, name, post }) => ({ staffId, name, note: post, left: false })),
    ...[...new Map(week.filter((x) => x.staffLeft).map((x) => [x.staffId as number, x.staffName ?? ""]))].map(
      ([staffId, name]) => ({ staffId, name, note: null, left: true }),
    ),
  ];
  // One course and year of study at a time. Coordinators start with their own batch.
  const ownBatch = scope.all ? undefined : batches.find((b) => batchInScope(scope, b.batchId))?.batchId;
  const chosen = chooseYear(courses, batches, {
    batchId: Number(sp.batchId) || (sp.programmeId ? undefined : ownBatch),
    programmeId: Number(sp.programmeId) || undefined,
    yearNo: Number(sp.yearNo) || undefined,
  });
  const course = courses.find((x) => x.programmeId === chosen?.programmeId) ?? null;
  const ofCourse = batches.filter((b) => b.programmeId === course?.programmeId);
  const inYear = ofCourse.filter((b) => (chosen?.batchId ? b.batchId === chosen.batchId : b.yearNo === chosen?.yearNo));
  const batch = inYear.find((b) => b.batchId === Number(sp.batchId)) ?? inYear.find((b) => b.batchId === ownBatch) ?? inYear[0] ?? null;
  const mySections = batch ? await listSections(batch.batchId) : [];
  const oneSection = mySections.find((x) => x.sectionId === Number(sp.sectionId)) ?? null;
  // Without a name in the address: everyone, except for those who came to see their own week.
  const teacher =
    teachers.find((t) => t.staffId === Number(sp.staffId)) ??
    (sp.view === "teacher" ? null : (teachers.find((t) => t.staffId === own?.staffId) ?? null));

  const inView = (x: TimetableClass) =>
    byTeacher
      ? x.staffId === teacher?.staffId
      : x.batchId === batch?.batchId && (!oneSection || x.sectionId === null || x.sectionId === oneSection.sectionId);
  const mine = week.filter(inView);
  const mineNow = mine.filter((x) => classState(x, ay, shown) === "now" && x.slotType !== "free");
  const mineExtra = extras.filter(inView);

  const canEdit = !byTeacher && !isOver && !!batch && batch.yearNo !== null && batchInScope(scope, batch.batchId);

  if (canEdit) await syncSubjects(ay, session.userId, today);
  const [breaks, lengths] = await Promise.all([
    batch && !byTeacher ? getBreaks(batch.batchId, ay.ayId) : Promise.resolve([]),
    batch && !byTeacher ? getClassLengths(batch.programmeId) : Promise.resolve<Record<string, number>>({}),
  ]);
  const [subjects, duty, hours] = await Promise.all([
    batch && !byTeacher ? listSubjects({ ayId: ay.ayId, batchIds: [batch.batchId], today }) : Promise.resolve([]),
    (byTeacher ? teacher : batch) && !isOver
      ? listHospitalDuty({
          ...(byTeacher ? { staffId: teacher?.staffId } : { batchId: batch?.batchId }),
          from: day,
          to: ay.endDate ?? day,
        })
      : Promise.resolve([]),
    batch && !byTeacher && !isOver
      ? loadBatchHours({
          batchId: batch.batchId,
          ay,
          classes: all,
          sectionIds: (oneSection ? [oneSection] : mySections).map((x) => x.sectionId),
          lengths,
          today,
        })
      : Promise.resolve([]),
  ]);
  const myDuty = duty.filter((x) => byTeacher || !oneSection || !x.sectionId || x.sectionId === oneSection.sectionId);
  const liveSubjects = subjects.filter((x) => x.isActive);

  const href = (to: Record<string, string | number | null | undefined>) => {
    const p = new URLSearchParams();
    if (sp.ayId) p.set("ayId", String(ay.ayId));
    for (const [k, v] of Object.entries(to)) if (v) p.set(k, String(v));
    return p.size > 0 ? `${HOME}?${p}` : HOME;
  };
  const batchHref = href({ view: "batch", batchId: batch?.batchId, sectionId: oneSection?.sectionId });
  const teachersHref = href({ view: "teacher" });
  const teacherHref = href({ view: "teacher", staffId: teacher?.staffId });
  const returnTo = byTeacher ? teacherHref : batchHref;

  // The same subject in another batch of this year of study, now or in a later year.
  const targets = canEdit && batch && week.some((x) => x.batchId === batch.batchId) ? await copyTargets() : [];
  async function copyTargets() {
    const open = years.filter((y) => y.startDate && y.endDate && y.endDate >= today);
    const lists = await Promise.all(open.map((y) => (y.ayId === ay.ayId ? batches : listSubjectBatches(y))));
    const list = open.flatMap((y, i) =>
      lists[i]
        .filter(
          (b) =>
            b.batchId !== batch?.batchId &&
            b.programmeId === batch?.programmeId &&
            b.yearNo === batch?.yearNo &&
            batchInScope(scope, b.batchId),
        )
        .map((b) => ({ value: `${b.batchId}:${y.ayId}`, label: open.length > 1 ? `${b.name}, ${y.label}` : b.name })),
    );
    if (!oneSection || !batch) return list;
    return mySections
      .filter((x) => x.sectionId !== oneSection.sectionId)
      .map((x) => ({ value: `${batch.batchId}:${ay.ayId}:${x.sectionId}`, label: `Section ${x.name}` }));
  }

  const options: ClassOptions = {
    returnTo,
    subjects: liveSubjects.map((x) => ({
      offeringId: x.offeringId,
      title: x.title,
      teacherIds: x.teachers.filter((t) => t.status === "active").map((t) => t.staffId),
    })),
    types: types.map(({ valueId, code, label }) => ({ valueId, code, label })),
    teachers: people.map(({ staffId, name }) => ({ staffId, name })),
    ownOnly: scope.all && !hasPermission(session, "academics.offering.edit"),
    sections: mySections.map(({ sectionId, name }) => ({ sectionId, name })),
    busy: week.flatMap((x) =>
      x.staffId
        ? [{ slotId: x.slotId, staffId: x.staffId, dayOfWeek: x.dayOfWeek, startTime: x.startTime, endTime: x.endTime }]
        : [],
    ),
    minutes: Object.fromEntries(types.flatMap((t) => (lengths[t.code] ? [[t.valueId, lengths[t.code]]] : []))),
    firstDay: ay.startDate ?? today,
    lastDay: ay.endDate ?? "",
  };

  const dates = (x: TimetableClass) => {
    const parts: string[] = [];
    if (classState(x, ay, shown) === "coming" && x.validFrom) parts.push(`From ${formatIndiaDate(x.validFrom)}`);
    if (x.validTo && (!ay.endDate || x.validTo < ay.endDate)) parts.push(`Until ${formatIndiaDate(x.validTo)}`);
    return parts.length > 0 ? parts.join(", ") : null;
  };
  const cards: GridClass[] = mine.map((x) => ({
    slotId: x.slotId,
    offeringId: x.offeringId,
    dayOfWeek: x.dayOfWeek,
    startTime: x.startTime,
    endTime: x.endTime,
    staffId: x.staffId,
    slotTypeId: x.slotTypeId,
    sectionId: x.sectionId,
    validFrom: x.validFrom,
    validTo: x.validTo,
    coming: classState(x, ay, day) === "coming" || (!!ay.startDate && today < ay.startDate),
    title: x.slotType === "free" ? (x.typeLabel ?? "Free") : x.title,
    who: byTeacher ? x.batchName : x.staffName,
    sectionName: x.sectionName,
    kind: x.slotType === "theory" || x.slotType === "free" ? null : (x.typeLabel ?? x.slotType),
    tone: x.slotType ?? "theory",
    dates: dates(x),
    warn: x.slotType === "free" ? null : x.staffId === null ? "no-teacher" : x.staffLeft && !byTeacher ? "left" : null,
  }));
  const columns = weekColumns(mine, breaks);
  // Sunday only when it has classes.
  const days = [1, 2, 3, 4, 5, 6, 7].filter((d) => d < 7 || mine.some((x) => x.dayOfWeek === d));

  const left = [...new Set(mine.filter((x) => x.staffLeft).map((x) => x.staffName))];
  const leftN = mine.filter((x) => x.staffLeft).length;
  const canAdd = canEdit && liveSubjects.length > 0;

  const title = byTeacher
    ? (teacher?.name ?? "")
    : batch
      ? `${batch.name}${batch.yearNo ? `, ${ordinalYear(batch.yearNo)}` : ""}${oneSection ? `, Section ${oneSection.name}` : ""}`
      : "";
  const span = studentWeek(mineNow, (oneSection ? [oneSection] : mySections).map((x) => x.sectionId));
  const total = byTeacher
    ? `${plural(mineNow.length, "class", "classes")}, ${weekHours(mineNow)} hours a week`
    : span.least === span.most
      ? `${span.most} hours a week`
      : `${span.least} to ${span.most} hours a week, by section`;
  const ghost = `${sky.button} ${sky.ghost} ${sky.small}`;
  const editHref = `${HOME}/edit?${new URLSearchParams({ ...(sp.ayId ? { ayId: String(ay.ayId) } : {}), batchId: String(batch?.batchId ?? "") })}`;

  const weeks: TeacherWeek[] = teachers
    .map((t) => {
      const his = week.filter(
        (x) =>
          x.staffId === t.staffId &&
          x.slotType !== "free" &&
          (classState(x, ay, shown) === "now" || (!!ay.startDate && today < ay.startDate)),
      );
      return { ...t, classes: his.length, hours: weekHours(his), href: href({ view: "teacher", staffId: t.staffId }) };
    })
    .sort((x, y) => y.hours - x.hours || x.name.localeCompare(y.name));

  /** "Add 2 periods a week", for the section that gets least. */
  const advice = (part: HoursPart, several: boolean) => {
    const { advice: to, sectionId } = part.least;
    const section = sectionId ? mySections.find((x) => x.sectionId === sectionId)?.name : null;
    const start = [several ? part.label : null, section ? `Section ${section}` : null].filter(Boolean).join(", ");
    const text =
      to.kind === "add"
        ? `Add ${plural(to.classes, "class", "classes")} a week`
        : to.kind === "drop"
          ? `${plural(to.classes, "class", "classes")} a week too many`
          : to.kind === "short"
            ? `${plural(Math.round(to.hours), "hour")} short`
            : "Enough";
    return (
      <span key={part.code} className={`${sky.pill} ${to.kind === "enough" ? sky.pillGreen : sky.pillAmber}`}>
        {start ? `${start}: ` : ""}
        {text}
      </span>
    );
  };

  const places = course
    ? [
        ...Array.from({ length: course.years }, (_, i) => ({
          key: `y${i + 1}`,
          label: ordinalYear(i + 1),
          href: href({ programmeId: course.programmeId, yearNo: i + 1 }),
          active: chosen?.yearNo === i + 1,
          empty: !ofCourse.some((b) => b.yearNo === i + 1),
        })),
        ...ofCourse
          .filter((b) => b.yearNo === null)
          .map((b) => ({
            key: `b${b.batchId}`,
            label: b.name,
            href: href({ view: "batch", batchId: b.batchId }),
            active: chosen?.batchId === b.batchId,
            empty: false,
          })),
      ]
    : [];

  const selects = [
    ...(!byTeacher && inYear.length > 1
      ? [
          {
            name: "batchId",
            label: "Batch",
            value: String(batch?.batchId ?? ""),
            options: inYear.map((b) => ({ value: String(b.batchId), label: b.name })),
          },
        ]
      : []),
    ...(!byTeacher && mySections.length > 0
      ? [
          {
            name: "sectionId",
            label: "Section",
            value: oneSection ? String(oneSection.sectionId) : "",
            options: [
              { value: "", label: "All sections" },
              ...mySections.map((x) => ({ value: String(x.sectionId), label: `Section ${x.name}` })),
            ],
          },
        ]
      : []),
    ...(years.length > 1
      ? [
          {
            name: "ayId",
            label: "Academic year",
            value: String(ay.ayId),
            options: years.map((y) => ({ value: String(y.ayId), label: y.label })),
          },
        ]
      : []),
  ];
  const hidden: Record<string, string> = byTeacher
    ? { view: "teacher", ...(teacher ? { staffId: String(teacher.staffId) } : {}) }
    : batch && inYear.length === 1
      ? { batchId: String(batch.batchId) }
      : batch
        ? {}
        : { programmeId: String(course?.programmeId ?? ""), yearNo: String(chosen?.yearNo ?? "") };

  return (
    <SkyPage>
      <div className={c.noPrint}>
        <SkyHero
          back={{ href: byTeacher && teacher ? teachersHref : "/academics" }}
          badge="Academics"
          badgeText={isOver ? `${ay.label}, finished` : ay.label}
          title="Timetable"
          tabs={[
            ...courses.map((x) => ({
              label: x.name,
              value: batches.filter((b) => b.programmeId === x.programmeId).length,
              href: href({ programmeId: x.programmeId }),
              active: !byTeacher && x.programmeId === course?.programmeId,
            })),
            { label: "Teachers", value: teachers.length, href: teachersHref, active: byTeacher },
          ]}
          tabsLabel="Whose timetable"
          actions={
            canAdd ? (
              <Link href={editHref} className={`${sky.button} ${sky.primary}`}>
                <Pencil size={17} aria-hidden /> {mine.length > 0 ? "Edit timetable" : "Make timetable"}
              </Link>
            ) : null
          }
        />
        <div className={c.flash}>
          <SkyBanner tone="error" message={sp.error} />
          <SkyBanner tone="ok" message={sp.notice} />
        </div>
        {!byTeacher || selects.length > 0 ? (
          <div className={c.places}>
            {byTeacher ? (
              <span />
            ) : (
              <nav className={sky.chips} aria-label="Year of study">
                {places.map((x) => (
                  <Link
                    key={x.key}
                    href={x.href}
                    className={`${sky.chip} ${x.active ? sky.chipActive : x.empty ? c.placeEmpty : ""}`}
                    aria-current={x.active ? "page" : undefined}
                  >
                    {x.label}
                  </Link>
                ))}
              </nav>
            )}
            {selects.length > 0 ? (
              <LeaveFilter key={`${returnTo}-${chosen?.yearNo}`} action={HOME} hidden={hidden} selects={selects} clearHref={null} />
            ) : null}
          </div>
        ) : null}
      </div>

      {byTeacher && !teacher ? (
        <TeacherWeeks teachers={weeks} />
      ) : !byTeacher && !batch ? (
        <section className={`${sky.card} ${c.noBatch}`}>
          <div>
            <strong>
              {course
                ? `${course.name}: no batch in ${ordinalYear(chosen?.yearNo ?? 1)}${isOver ? "" : " yet"}`
                : "Add a course first"}
            </strong>
          </div>
          {course && !isOver && hasPermission(session, "student.batch.add") ? (
            <Link href="/admissions/batches" className={`${sky.button} ${sky.primary} ${sky.small}`}>
              <Plus size={15} aria-hidden /> Create a batch
            </Link>
          ) : null}
        </section>
      ) : (
        <div className={a.stack}>
          <section className={`${sky.card} ${sky.rise} ${c.sheet}`}>
            <p className={c.printTitle}>
              {inst?.name ? `${inst.name} · ` : ""}Timetable {ay.label}
            </p>
            <div className={`${a.cardHead} ${st.pad}`}>
              <div>
                <h2>{title}</h2>
                {mineNow.length > 0 ? <small className={c.total}>{total}</small> : null}
              </div>
              <div className={c.noPrint}>
                {canAdd && mine.length > 0 ? (
                  <SkyDialogButton
                    key={`a${batch?.batchId}${sp.notice ?? ""}`}
                    label="Add one class"
                    icon={<Plus size={15} aria-hidden />}
                    className={ghost}
                    title="Add a class"
                    dialogClassName={a.wide}
                  >
                    <ClassForm
                      action={saveClass}
                      options={options}
                      sectionId={oneSection?.sectionId}
                      today={today}
                    />
                  </SkyDialogButton>
                ) : null}
                {targets.length > 0 && batch ? (
                  <SkyDialogButton
                    key={`c${returnTo}${sp.notice ?? ""}`}
                    label="Copy"
                    icon={<Copy size={15} aria-hidden />}
                    className={ghost}
                    title="Copy this timetable"
                  >
                    <CopyForm
                      action={copyTimetable}
                      returnTo={returnTo}
                      batchId={batch.batchId}
                      ayId={ay.ayId}
                      sectionId={oneSection?.sectionId ?? null}
                      targets={targets}
                    />
                  </SkyDialogButton>
                ) : null}
                {mine.length > 0 ? <PrintButton doc="timetable" /> : null}
              </div>
            </div>
            {leftN > 0 && !byTeacher ? (
              <div className={`${st.pad} ${c.noPrint}`}>
                <div className={`${a.formNote} ${a.noteAmber}`}>
                  {plural(leftN, "class is", "classes are")} still with {left.join(" and ")}, who left.{" "}
                  <Link href={`/academics/offerings/teachers?batchId=${batch?.batchId}`}>Give them to someone else</Link>
                </div>
              </div>
            ) : null}
            {mine.length === 0 && breaks.length === 0 ? (
              <SkyEmpty
                icon={<Table2 size={22} aria-hidden />}
                title={!byTeacher && !isOver && liveSubjects.length === 0 ? "No subjects in the Curriculum for this year" : "No classes yet"}
                action={
                  canEdit && liveSubjects.length === 0 ? (
                    <Link
                      href={`/academics/offerings?batchId=${batch?.batchId}`}
                      className={`${sky.button} ${sky.primary} ${sky.small}`}
                    >
                      Open Subjects & Teachers
                    </Link>
                  ) : canAdd ? (
                    <Link href={editHref} className={`${sky.button} ${sky.primary} ${sky.small}`}>
                      <Pencil size={15} aria-hidden /> Make timetable
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <TimetableGrid
                key={returnTo}
                columns={columns}
                days={days}
                classes={cards}
                breaks={breaks}
                edit={
                  canEdit
                    ? {
                        options,
                        sectionId: oneSection?.sectionId ?? null,
                        today,
                        saveAction: saveClass,
                        removeAction: removeTimetableClass,
                      }
                    : null
                }
              />
            )}
          </section>

          <div className={`${a.stack} ${c.noPrint}`}>
            {mineExtra.length > 0 || canAdd ? (
              <Rows
                title="Extra classes"
                emptyText="None planned."
                add={
                  canAdd ? (
                    <SkyDialogButton
                      key={`x${batch?.batchId}${sp.notice ?? ""}`}
                      label="Add extra class"
                      icon={<CalendarPlus size={15} aria-hidden />}
                      className={ghost}
                      title="Add an extra class"
                      dialogClassName={a.wide}
                    >
                      <ExtraClassForm
                        action={addExtraClass}
                        options={options}
                        sectionId={oneSection?.sectionId}
                        today={today}
                      />
                    </SkyDialogButton>
                  ) : null
                }
                items={mineExtra.map((x) => ({
                  key: x.slotId,
                  isActive: true,
                  icon: <CalendarPlus size={18} aria-hidden />,
                  name: x.title,
                  sub: `${weekdayLabel(getIsoDayOfWeek(x.validFrom ?? today))}, ${formatIndiaDate(x.validFrom ?? today)}, ${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}`,
                  mid: (
                    <span>
                      {byTeacher ? x.batchName : x.staffName}
                      {x.sectionName ? `, Section ${x.sectionName}` : ""}
                    </span>
                  ),
                  actions: canEdit ? (
                    <SkyDialogButton
                      label="Cancel"
                      icon={<X size={14} aria-hidden />}
                      className={ghost}
                      title="Cancel this extra class?"
                    >
                      <KeepForm
                        action={removeTimetableClass}
                        submitLabel="Cancel the class"
                        pendingLabel="Cancelling…"
                        cancelLabel="Keep it"
                        danger
                        className={r.dialogForm}
                      >
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <input type="hidden" name="slotId" value={x.slotId} />
                        <p>Its students and teacher are told.</p>
                      </KeepForm>
                    </SkyDialogButton>
                  ) : null,
                }))}
              />
            ) : null}

            {myDuty.length > 0 ? (
              <Rows
                title="Hospital duty"
                emptyText=""
                items={myDuty.map((x) => {
                  const now = x.startDate <= day;
                  return {
                    key: x.rotationId,
                    isActive: true,
                    icon: <Stethoscope size={18} aria-hidden />,
                    name: x.area,
                    sub: `${formatIndiaDate(x.startDate)} to ${formatIndiaDate(x.endDate)}`,
                    mid: (
                      <>
                        <span>
                          {[
                            byTeacher ? x.batchName : null,
                            x.sectionName ? `Section ${x.sectionName}` : byTeacher ? null : "Students posted from this batch",
                            x.shift,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                        {now ? <span className={`${sky.pill} ${sky.pillAmber}`}>Away from classes now</span> : null}
                      </>
                    ),
                  };
                })}
              />
            ) : null}

            {hours.length > 0 ? (
              <section className={sky.card}>
                <div className={`${a.cardHead} ${st.pad}`}>
                  <h2>Enough hours?</h2>
                </div>
                <div className={`${c.subjectHead} ${c.hoursRow}`} aria-hidden>
                  <span>Subject</span>
                  <span>By the end of the year</span>
                  <span>What to do</span>
                </div>
                <ul className={c.subjectList}>
                  {hours.map((h) => (
                    <li key={h.offeringId} className={c.hoursRow}>
                      <strong>{h.title}</strong>
                      <span>
                        {h.parts.map((x) => (
                          <span key={x.code}>
                            {h.parts.length > 1 ? `${x.label}: ` : ""}
                            {Math.round(x.least.held + x.least.planned)} of {x.needed} hours
                          </span>
                        ))}
                      </span>
                      <span className={c.pills}>{h.parts.map((x) => advice(x, h.parts.length > 1))}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      )}
    </SkyPage>
  );
}
