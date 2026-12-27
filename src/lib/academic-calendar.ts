/** Academic calendar: reading entries, and what a day without classes does to arranged cover. */
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lte, ne, notInArray, or, type SQL } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  attendanceSession,
  batch,
  calendarEvent,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examOption,
  examSchedule,
  masterValue,
  permission,
  role,
  rolePermission,
  staff,
  staffLeave,
  student,
  substitution,
  timetableSlot,
  userRole,
} from "@/db/schema";
import { EXAMS_KIND, eventTone, examSpan, staffAreOff, type EventTone } from "@/lib/academic-calendar-rules";
import { formatTimeShort, syncAllOpenSubstitutionsInWindow } from "@/lib/academics";
import { onlyOpen } from "@/lib/batch-states";
import { isNotHeld } from "@/lib/class-cover-rules";
import { eventBatches, eventsWithStaffOff, orNone } from "@/lib/days-off";
import { EXAM_NOT_ON } from "@/lib/exam-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getTypesSkippingHolidays } from "@/lib/staff-leave";
import { sendUpdate } from "@/lib/user-updates";

export type CalendarEntry = {
  /** Unique among entries and exams. */
  key: string;
  /** 0 for an exam, which is changed on its own page. */
  eventId: number;
  examId: number | null;
  ayId: number;
  title: string;
  typeId: number | null;
  typeCode: string | null;
  typeLabel: string;
  tone: EventTone;
  startDate: string;
  endDate: string;
  note: string | null;
  noClasses: boolean;
  staffOff: boolean;
  /** Empty: the whole college. */
  batches: Array<{ batchId: number; name: string }>;
  isActive: boolean;
};

/**
 * Calendar entries and exams between two dates, in date order. With `ayId` the
 * entries are all those of that year, also ones with a wrong date; with
 * `batchId` only what concerns that batch.
 */
export async function listCalendar(p: {
  from: string;
  to: string;
  ayId?: number;
  batchId?: number;
  withSwitchedOff?: boolean;
}): Promise<CalendarEntry[]> {
  const [rows, exams] = await Promise.all([
    db
      .select({ e: calendarEvent, typeLabel: masterValue.label })
      .from(calendarEvent)
      .leftJoin(masterValue, eq(calendarEvent.eventTypeId, masterValue.valueId))
      .where(
        and(
          p.ayId
            ? eq(calendarEvent.ayId, p.ayId)
            : and(
                lte(calendarEvent.startDate, p.to),
                or(gte(calendarEvent.endDate, p.from), gte(calendarEvent.startDate, p.from)),
              ),
          p.withSwitchedOff ? undefined : eq(calendarEvent.isActive, 1),
        ),
      ),
    listExamEntries(p.from, p.to),
  ]);
  const ids = rows.map(({ e }) => e.eventId);
  const [batchIds, staffOff] = await Promise.all([eventBatches(ids), eventsWithStaffOff(ids)]);
  const wanted = [...new Set([...batchIds.values()].flat())];
  const names = new Map(
    wanted.length > 0
      ? (
          await db.select({ batchId: batch.batchId, name: batch.name }).from(batch).where(inArray(batch.batchId, wanted))
        ).map((b) => [b.batchId, b.name])
      : [],
  );
  const entries = rows.flatMap(({ e, typeLabel }): CalendarEntry[] => {
    if (!e.startDate) return [];
    const mine = batchIds.get(e.eventId) ?? null;
    const noClasses = e.isHoliday === 1;
    return [
      {
        key: `e${e.eventId}`,
        eventId: e.eventId,
        examId: null,
        ayId: e.ayId,
        title: e.title,
        typeId: e.eventTypeId,
        typeCode: e.eventType,
        typeLabel: typeLabel ?? "Event",
        tone: eventTone(e.eventType),
        startDate: e.startDate,
        endDate: e.endDate ?? e.startDate,
        note: e.description,
        noClasses,
        staffOff: staffAreOff({ eventType: e.eventType, noClasses, batchIds: mine, staffOff: staffOff.has(e.eventId) }),
        batches: (mine ?? [])
          .map((id) => ({ batchId: id, name: names.get(id) ?? "" }))
          .sort((x, y) => x.name.localeCompare(y.name)),
        isActive: e.isActive === 1,
      },
    ];
  });
  return [...entries, ...exams]
    .filter((e) => !p.batchId || e.batches.length === 0 || e.batches.some((b) => b.batchId === p.batchId))
    .sort((x, y) => x.startDate.localeCompare(y.startDate) || x.endDate.localeCompare(y.endDate) || x.key.localeCompare(y.key));
}

/** Exams that are on between two dates; one without any date yet is left out. */
async function listExamEntries(from: string, to: string): Promise<CalendarEntry[]> {
  const rows = await db
    .select({
      examId: exam.examId,
      ayId: exam.ayId,
      title: exam.name,
      startDate: exam.startDate,
      endDate: exam.endDate,
      batchId: exam.batchId,
      batchName: batch.name,
    })
    .from(exam)
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .where(notInArray(exam.status, [...EXAM_NOT_ON]));
  if (rows.length === 0) return [];
  const ids = rows.map((x) => x.examId);
  const [papers, stopping] = await Promise.all([
    db
      .select({ examId: examSchedule.examId, date: examSchedule.examDate })
      .from(examSchedule)
      .where(and(inArray(examSchedule.examId, ids), eq(examSchedule.isActive, 1), isNotNull(examSchedule.examDate))),
    orNone(
      db
        .select({ examId: examOption.examId })
        .from(examOption)
        .where(and(inArray(examOption.examId, ids), eq(examOption.noClasses, 1))),
    ),
  ]);
  const stops = new Set(stopping.map((x) => x.examId));
  return rows.flatMap((x): CalendarEntry[] => {
    const span = examSpan(x, papers.filter((q) => q.examId === x.examId).map((q) => q.date!));
    if (!span || span.startDate > to || span.endDate < from) return [];
    return [
      {
        key: `x${x.examId}`,
        eventId: 0,
        examId: x.examId,
        ayId: x.ayId,
        title: x.title,
        typeId: null,
        typeCode: EXAMS_KIND,
        typeLabel: "Exam",
        tone: "exam",
        ...span,
        note: null,
        noClasses: stops.has(x.examId),
        staffOff: false,
        batches: [{ batchId: x.batchId, name: x.batchName }],
        isActive: true,
      },
    ];
  });
}

export function listYearSpans() {
  return db
    .select({
      ayId: academicYear.ayId,
      label: academicYear.label,
      startDate: academicYear.startDate,
      endDate: academicYear.endDate,
      isCurrent: academicYear.isCurrent,
    })
    .from(academicYear)
    .orderBy(desc(academicYear.startDate));
}

export type CancelledCover = {
  subId: number;
  subDate: string;
  startTime: string;
  courseTitle: string;
  /** The login of the teacher who had been asked or had agreed. */
  tellUserId: number | null;
  hadTeacher: boolean;
  /** Set when the class had been called off: whose students to tell if it is on after all. */
  calledOffFor?: { batchId: number; ayId: number; sectionId: number | null };
};

/** Days, and the batches they concern (null: the whole college). */
export type DaySpan = { from: string; to: string; batchIds: readonly number[] | null };

/** Cancels the cover arranged for classes on these days from today on, which will not be held. */
export async function cancelCoversOn(tx: Tx, days: DaySpan, today: string): Promise<CancelledCover[]> {
  if (days.to < today) return [];
  return cancelCovers(
    tx,
    and(
      gte(substitution.subDate, days.from > today ? days.from : today),
      lte(substitution.subDate, days.to),
      days.batchIds ? inArray(courseOffering.batchId, [...days.batchIds]) : undefined,
    ),
  );
}

/** Cancels the cover arranged for these timetable classes from a day on. */
export async function cancelCoversOfClasses(tx: Tx, slotIds: readonly number[], from: string): Promise<CancelledCover[]> {
  if (slotIds.length === 0) return [];
  return cancelCovers(tx, and(inArray(substitution.slotId, [...slotIds]), gte(substitution.subDate, from)));
}

export async function cancelCovers(tx: Tx, which: SQL | undefined): Promise<CancelledCover[]> {
  const rows = await tx
    .select({
      subId: substitution.subId,
      subDate: substitution.subDate,
      status: substitution.status,
      substituteStaffId: substitution.substituteStaffId,
      userId: staff.userId,
      startTime: timetableSlot.startTime,
      courseTitle: course.title,
      batchId: courseOffering.batchId,
      ayId: courseOffering.ayId,
      sectionId: timetableSlot.sectionId,
    })
    .from(substitution)
    .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(staff, eq(substitution.substituteStaffId, staff.staffId))
    .where(
      and(which, ne(substitution.status, "cancelled")),
    )
    .orderBy(asc(substitution.subDate), asc(timetableSlot.startTime));
  if (rows.length === 0) return [];
  await tx
    .update(substitution)
    .set({ status: "cancelled" })
    .where(inArray(substitution.subId, rows.map((x) => x.subId)));
  return rows.map((x) => {
    const hadTeacher = x.substituteStaffId != null && (x.status === "assigned" || x.status === "accepted");
    return {
      subId: x.subId,
      subDate: x.subDate,
      startTime: x.startTime,
      courseTitle: x.courseTitle,
      tellUserId: hadTeacher ? x.userId : null,
      hadTeacher,
      calledOffFor:
        isNotHeld(x.status) ? { batchId: x.batchId, ayId: x.ayId, sectionId: x.sectionId } : undefined,
    };
  });
}

/** One bell message per teacher whose cover is no longer needed; `reason` starts it, e.g. "No classes (Holi)". */
export async function tellCoversCancelled(covers: readonly CancelledCover[], reason: string): Promise<void> {
  const byUser = new Map<number, CancelledCover[]>();
  for (const c of covers) {
    if (c.tellUserId) byUser.set(c.tellUserId, [...(byUser.get(c.tellUserId) ?? []), c]);
  }
  for (const [userId, list] of byUser) {
    const lines = list
      .slice(0, 3)
      .map((c) => `${c.courseTitle}, ${formatIndiaDate(c.subDate)} ${formatTimeShort(c.startTime)}`);
    if (list.length > 3) lines.push(`and ${list.length - 3} more`);
    await sendUpdate([userId], {
      kind: "cover.cancelled",
      title: list.length === 1 ? "You don't need to take a class" : `You don't need to take ${list.length} classes`,
      body: `${reason}. ${lines.join("; ")}`,
      link: "/academics/my-classes",
    });
  }
}

/** Classes still waiting for a substitute between two dates. */
async function countOpenCovers(from: string, to: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(substitution)
    .where(
      and(
        inArray(substitution.status, ["open", "declined"]),
        gte(substitution.subDate, from),
        lte(substitution.subDate, to),
      ),
    );
  return Number(row.n);
}

/** Classes whose attendance is already taken on these days. */
async function countAttendanceTaken(days: DaySpan): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(attendanceSession)
    .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
    .where(
      and(
        eq(attendanceSession.isActive, 1),
        gte(attendanceSession.sessionDate, days.from),
        lte(attendanceSession.sessionDate, days.to),
        days.batchIds ? inArray(courseOffering.batchId, [...days.batchIds]) : undefined,
      ),
    );
  return Number(row.n);
}

/** Exam papers still to be written on these days, as "First Internal, BSC Nursing 2026-2030 (26/01/2027)". */
async function listPapersOn(days: readonly DaySpan[]): Promise<string[]> {
  if (days.length === 0) return [];
  const rows = await db
    .selectDistinct({ name: exam.name, batchName: batch.name, date: examSchedule.examDate })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .where(
      and(
        eq(examSchedule.isActive, 1),
        inArray(exam.status, ["scheduled", "ongoing"]),
        or(
          ...days.map((d) =>
            and(
              gte(examSchedule.examDate, d.from),
              lte(examSchedule.examDate, d.to),
              d.batchIds ? inArray(exam.batchId, [...d.batchIds]) : undefined,
            ),
          ),
        ),
      ),
    )
    .orderBy(asc(examSchedule.examDate), asc(exam.name));
  return rows.map((x) => `${x.name}, ${x.batchName} (${formatIndiaDate(x.date)})`);
}

/** Approved staff leave on these days whose length left out the days off known at the time. */
async function countLeaveSkippingHolidays(days: ReadonlyArray<{ from: string; to: string }>): Promise<number> {
  const types = days.length > 0 ? [...(await getTypesSkippingHolidays())] : [];
  if (types.length === 0) return 0;
  const [row] = await db
    .select({ n: count() })
    .from(staffLeave)
    .where(
      and(
        eq(staffLeave.status, "approved"),
        inArray(staffLeave.leaveTypeId, types),
        or(...days.map((d) => and(lte(staffLeave.fromDate, d.to), gte(staffLeave.toDate, d.from)))),
      ),
    );
  return Number(row.n);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Puts right what depends on the changed days, and says what the office should
 * know. `stopped`: days that now have no classes (their covers are already
 * cancelled). `reopened`: days whose classes are back, so cover is looked for again.
 */
export async function afterDaysChanged(p: {
  /** Cancelled covers, by what stops the classes. */
  covers: Array<{ title: string; list: CancelledCover[] }>;
  stopped: readonly DaySpan[];
  reopened: { from: string; to: string } | null;
  /** Days on which the staff are now off, or no longer are. */
  staffDays: readonly { from: string; to: string }[];
  /** Whether exam papers on the stopped days are a mistake: not when the exam itself stops the classes. */
  checkPapers: boolean;
  userId: number;
}): Promise<string> {
  const out: string[] = [];
  for (const c of p.covers) await tellCoversCancelled(c.list, `No classes (${c.title})`);
  const covers = p.covers.flatMap((c) => c.list);
  if (covers.length > 0) {
    const told = covers.some((c) => c.tellUserId);
    out.push(
      `${plural(covers.length, "substitute request")} on those days cancelled${told ? ", and the substitutes told" : ""}.`,
    );
  }
  if (p.reopened) {
    const { from, to } = p.reopened;
    const before = await countOpenCovers(from, to);
    await syncAllOpenSubstitutionsInWindow(from, to, p.userId);
    const more = (await countOpenCovers(from, to)) - before;
    if (more > 0) out.push(`${plural(more, "class", "classes")} of teachers on leave need a substitute now.`);
  }
  const papers = p.checkPapers ? await listPapersOn(p.stopped) : [];
  if (papers.length > 0) {
    out.push(
      `Exam papers are on those days: ${papers.slice(0, 3).join("; ")}${papers.length > 3 ? ` and ${papers.length - 3} more` : ""}. Move them in Exams.`,
    );
  }
  let taken = 0;
  for (const d of p.stopped) taken += await countAttendanceTaken(d);
  if (taken > 0) out.push(`Attendance already taken for ${plural(taken, "class", "classes")} on those days stays.`);
  const leaves = await countLeaveSkippingHolidays(p.staffDays);
  if (leaves > 0) {
    out.push(`${plural(leaves, "approved staff leave")} on those days: the leave days don't change by themselves.`);
  }
  return out.length > 0 ? ` ${out.join(" ")}` : "";
}

// ---- Exams without classes ---------------------------------------------------------

type ExamDays = DaySpan & { title: string };

/** The days on which an exam stops the classes of its batch, or null. */
export async function examDaysWithoutClasses(examId: number): Promise<ExamDays | null> {
  const [x] = await orNone(
    db
      .select({ title: exam.name, from: exam.startDate, to: exam.endDate, batchId: exam.batchId })
      .from(exam)
      .innerJoin(examOption, eq(examOption.examId, exam.examId))
      .where(and(eq(exam.examId, examId), eq(examOption.noClasses, 1), notInArray(exam.status, [...EXAM_NOT_ON]))),
  );
  return x?.from && x.to ? { title: x.title, from: x.from, to: x.to, batchIds: [x.batchId] } : null;
}

/** After an exam was made or changed: covers follow the days on which its batch has no classes. */
export async function examDaysChanged(before: ExamDays | null, after: ExamDays | null, userId: number): Promise<string> {
  if (before?.from === after?.from && before?.to === after?.to) return "";
  const today = todayKolkataIso();
  const list = after ? await withTransaction((tx) => cancelCoversOn(tx, after, today)) : [];
  return afterDaysChanged({
    covers: after ? [{ title: after.title, list }] : [],
    stopped: after ? [after] : [],
    reopened: before && before.to >= today ? { from: before.from > today ? before.from : today, to: before.to } : null,
    staffDays: [],
    checkPapers: false,
    userId,
  });
}

// ---- Telling students and staff ----------------------------------------------------

const CALENDAR_VIEW = "academics.calendar.view";

/** Everyone an entry concerns: all students and staff, or those of its batches. */
async function audienceOf(batchIds: readonly number[] | null) {
  if (batchIds && batchIds.length === 0) return { students: [], staff: [] };
  const [students, people] = await Promise.all([
    db
      .selectDistinct({ userId: student.userId })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(
        and(
          eq(enrollment.status, "active"),
          isNotNull(student.userId),
          batchIds ? inArray(enrollment.batchId, [...batchIds]) : undefined,
        ),
      ),
    batchIds
      ? Promise.all([
          db
            .selectDistinct({ userId: staff.userId })
            .from(timetableSlot)
            .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
            .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
            .innerJoin(staff, eq(timetableSlot.staffId, staff.staffId))
            .where(
              and(
                inArray(courseOffering.batchId, [...batchIds]),
                eq(academicYear.isCurrent, 1),
                eq(timetableSlot.isActive, 1),
                eq(staff.status, "active"),
              ),
            ),
          db
            .selectDistinct({ userId: staff.userId })
            .from(batch)
            .innerJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
            .where(and(inArray(batch.batchId, [...batchIds]), eq(staff.status, "active"))),
        ]).then((x) => x.flat())
      : db.select({ userId: staff.userId }).from(staff).where(and(eq(staff.status, "active"), isNotNull(staff.userId))),
  ]);
  const ids = (rows: Array<{ userId: number | null }>) => [
    ...new Set(rows.map((x) => x.userId).filter((x): x is number => x !== null)),
  ];
  return { students: ids(students), staff: ids(people) };
}

/** Those of these logins who hold a permission. */
export async function whoCan(userIds: readonly number[], code: string): Promise<Set<number>> {
  if (userIds.length === 0) return new Set();
  const rows = await db
    .selectDistinct({ userId: userRole.userId })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .leftJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .leftJoin(permission, eq(rolePermission.permissionId, permission.permissionId))
    .where(
      and(
        inArray(userRole.userId, [...userIds]),
        eq(role.isActive, 1),
        or(eq(role.isSuper, 1), eq(permission.code, code)),
      ),
    );
  return new Set(rows.map((x) => x.userId));
}

/** Bell message to the students and staff an entry concerns. Returns how many were told. */
export async function tellAboutCalendar(p: {
  kind: "added" | "changed" | "cancelled";
  title: string;
  body: string;
  month: string;
  batchIds: readonly number[] | null;
  /** Who made the change knows already. */
  except: number;
}): Promise<number> {
  const all = await audienceOf(p.batchIds);
  const students = all.students.filter((id) => id !== p.except);
  const people = all.staff.filter((id) => id !== p.except && !students.includes(id));
  const open = await whoCan(people, CALENDAR_VIEW);
  const message = { kind: `calendar.${p.kind}`, title: p.title, body: p.body };
  const link = `/academics/calendar?month=${p.month}`;
  const [one, two] = [
    [...students, ...people.filter((id) => open.has(id))],
    people.filter((id) => !open.has(id)),
  ];
  const sent = (await sendUpdate(one, { ...message, link })) && (await sendUpdate(two, message));
  return sent ? one.length + two.length : 0;
}

/** Batches an entry can be for: those with students, and the ones it already has. */
export async function listCalendarBatches(): Promise<Array<{ batchId: number; name: string }>> {
  return onlyOpen(
    await db.select({ batchId: batch.batchId, name: batch.name }).from(batch).orderBy(asc(batch.programmeId), desc(batch.startYear)),
  );
}
