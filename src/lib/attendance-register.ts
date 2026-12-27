/**
 * The monthly register: a batch's students against the days of a month, in all subjects or
 * one, and one student's day in it. Rules: `attendance-register-rules.ts`.
 */
import { and, asc, eq, gte, inArray, lte, min } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  attendanceRecord,
  attendanceSession,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  offeringFaculty,
  programme,
  staff,
  student,
  timetableSlot,
} from "@/db/schema";
import { addDaysIso, getIsoDayOfWeek, listIsoDatesBetween } from "@/lib/academics";
import { getAttendanceConfig, listAttendanceFilterOptions } from "@/lib/attendance";
import { listNotTaken } from "@/lib/attendance-day";
import { registerCell, weekdayWithoutClass } from "@/lib/attendance-day-rules";
import { entryReader, firstWithStudents } from "@/lib/attendance-records";
import { cameToCollege, registerMonths } from "@/lib/attendance-register-rules";
import { computeAttendanceStats, isNotCounted } from "@/lib/attendance-rules";
import type { SessionUser } from "@/lib/auth";
import { titleYear } from "@/lib/batch-rules";
import { STUDIED } from "@/lib/batch-states";
import { daysOffBetween } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { HOSPITAL_DUTY_DAY } from "@/lib/duty-days-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getReportScope } from "@/lib/low-attendance";
import { readMonth, shiftMonth } from "@/lib/staff-attendance-rules";

export type RegisterQuery = { batchId?: string | null; month?: string | null; offeringId?: string | null };

type Ask = { batchId: number; month: string; offeringId: number | null };

/** The register somebody asked for, as far as they may see it: their batches, and what is open. */
export async function openRegister(session: SessionUser, sp: RegisterQuery) {
  const today = todayKolkataIso();
  const month = readMonth(sp.month, today);
  const [options, scope] = await Promise.all([listAttendanceFilterOptions(), getReportScope(session)]);
  const batches = options.batches.filter((b) => scope.sees(b.batchId));
  const chosen = batches.find((b) => b.batchId === Number(sp.batchId));
  const first = chosen ? null : await firstWithStudents(batches.map((b) => b.batchId));
  const own = chosen ?? batches.find((b) => b.batchId === first) ?? batches[0] ?? null;
  if (!own) return { batches, open: null };

  const subjects = await listSubjects(own.batchId, month);
  // A subject of another batch or year falls back to all of them.
  const subject = subjects.find((x) => x.offeringId === Number(sp.offeringId)) ?? null;
  const [view, [about]] = await Promise.all([
    loadRegisterMonth({ batchId: own.batchId, month, offeringId: subject?.offeringId ?? null }),
    db
      .select({ programme: programme.name, coordinator: staff.name, since: min(academicYear.startDate) })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .leftJoin(enrollment, eq(enrollment.batchId, batch.batchId))
      .leftJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(batch.batchId, own.batchId))
      .groupBy(batch.batchId, programme.name, staff.name),
  ]);
  return {
    batches,
    open: {
      batch: own,
      month,
      months: registerMonths(about.since?.slice(0, 7) ?? null, today.slice(0, 7), month),
      subjects,
      subject,
      /** "BSc Nursing, 2nd Year" */
      courseTitle: [about.programme, titleYear(view.students.map((x) => x.yearNo))].filter(Boolean).join(", "),
      coordinator: about.coordinator,
      view,
    },
  };
}

/** The subjects a batch had in a month, with the name of a subject's only teacher. */
async function listSubjects(batchId: number, month: string) {
  const from = `${month}-01`;
  const to = lastDay(month);
  const rows = await db
    .select({ offeringId: courseOffering.offeringId, title: course.title })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .where(
      and(
        eq(courseOffering.batchId, batchId),
        eq(courseOffering.isActive, 1),
        lte(academicYear.startDate, to),
        gte(academicYear.endDate, from),
      ),
    )
    .orderBy(asc(course.title));
  if (rows.length === 0) return [];
  const teachers = await db
    .select({ offeringId: offeringFaculty.offeringId, name: staff.name })
    .from(offeringFaculty)
    .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
    .where(and(inArray(offeringFaculty.offeringId, rows.map((x) => x.offeringId)), eq(offeringFaculty.isActive, 1)));
  return rows.map((x) => {
    const own = teachers.filter((t) => t.offeringId === x.offeringId);
    return { ...x, teacher: own.length === 1 ? own[0].name : null };
  });
}

const lastDay = (month: string) => addDaysIso(`${shiftMonth(month, 1)}-01`, -1);

async function loadRegisterMonth(p: Ask) {
  const from = `${p.month}-01`;
  const to = lastDay(p.month);
  const [people, records, off, stops, config, slots, notTaken] = await Promise.all([
    db
      .select({
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        status: enrollment.status,
        rollNo: enrollment.rollNo,
        yearNo: enrollment.yearNo,
        name: student.name,
        admissionNo: student.admissionNo,
        regNo: student.councilEnrollmentNo,
      })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(and(eq(enrollment.batchId, p.batchId), lte(academicYear.startDate, to), gte(academicYear.endDate, from)))
      .orderBy(asc(academicYear.startDate)),
    db
      .select({
        enrollmentId: attendanceRecord.enrollmentId,
        offeringId: attendanceSession.offeringId,
        date: attendanceSession.sessionDate,
        durationHours: attendanceSession.durationHours,
        sessionType: attendanceSession.sessionType,
        sessionTypeId: attendanceSession.sessionTypeId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
      .where(
        and(
          eq(courseOffering.batchId, p.batchId),
          eq(attendanceSession.isActive, 1),
          gte(attendanceSession.sessionDate, from),
          lte(attendanceSession.sessionDate, to),
          p.offeringId ? eq(attendanceSession.offeringId, p.offeringId) : undefined,
        ),
      ),
    daysOffBetween(from, to, { batchId: p.batchId }),
    loadClassStops({ from, to, batchIds: [p.batchId] }),
    getAttendanceConfig(),
    db
      .select({ dayOfWeek: timetableSlot.dayOfWeek, validFrom: timetableSlot.validFrom, validTo: timetableSlot.validTo })
      .from(timetableSlot)
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .where(
        and(
          eq(courseOffering.batchId, p.batchId),
          eq(courseOffering.isActive, 1),
          eq(timetableSlot.isActive, 1),
          p.offeringId ? eq(courseOffering.offeringId, p.offeringId) : undefined,
        ),
      ),
    listNotTaken(undefined, undefined, p.batchId),
  ]);

  const read = entryReader(config);
  type Entry = ReturnType<typeof read> & { offeringId: number; date: string };
  const entries = new Map<number, Entry[]>();
  for (const x of records) entries.set(x.enrollmentId, [...(entries.get(x.enrollmentId) ?? []), { ...read(x), offeringId: x.offeringId, date: x.date }]);

  type Day = { enrollmentId: number; entries: Entry[] };
  // A month across two academic years has a student twice: one row, with the later roll number.
  const rows = new Map<number, { person: (typeof people)[number]; days: Map<string, Day> }>();
  for (const x of people) {
    const own = entries.get(x.enrollmentId);
    if (!(STUDIED as readonly string[]).includes(x.status) && !own) continue;
    const days = rows.get(x.studentId)?.days ?? new Map<string, Day>();
    for (const e of own ?? []) {
      const day = days.get(e.date);
      if (day) day.entries.push(e);
      else days.set(e.date, { enrollmentId: x.enrollmentId, entries: [e] });
    }
    rows.set(x.studentId, { person: x, days });
  }
  const dates = listIsoDatesBetween(from, to);
  const students = [...rows.values()]
    .map(({ person, days }) => {
      const all = [...days.values()].flatMap((x) => x.entries).filter((x) => !isNotCounted(x.statusCode, x.statusExtra));
      const n = (...marks: string[]) => all.filter((x) => marks.includes(x.mark)).length;
      return {
        ...person,
        regNo: person.regNo?.trim() || null,
        cells: dates.map((d) => {
          const day = days.get(d);
          const cell = day && registerCell(day.entries.map((x) => x.mark));
          return cell ? { ...cell, enrollmentId: day.enrollmentId, came: cameToCollege(day.entries.map((x) => x.mark)) } : null;
        }),
        held: all.length,
        attended: n("present", "on_duty", "hospital_duty"),
        absent: n("absent"),
        leave: n("leave"),
        /** By hours, as everywhere. */
        percentage: computeAttendanceStats(all, { countLeaveAsPresent: config.countLeaveAsPresent }).percentage,
      };
    })
    .sort((a, b) => (a.rollNo ?? "").localeCompare(b.rollNo ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name));

  const open = new Map<string, number>();
  for (const x of notTaken) if (!p.offeringId || x.offeringId === p.offeringId) open.set(x.date, (open.get(x.date) ?? 0) + 1);
  const days = dates.map((date, i) => {
    // At the hospital instead: neither came nor missed anything.
    const marked = students.filter((x) => typeof x.cells[i]?.came === "boolean");
    return {
      date,
      off:
        off.get(date) ??
        (stops.duty(date, p.batchId, null) ? HOSPITAL_DUTY_DAY : null) ??
        (weekdayWithoutClass(date, getIsoDayOfWeek(date), slots) ? "No classes on the timetable" : null),
      open: open.get(date) ?? 0,
      came: marked.length > 0 ? marked.filter((x) => x.cells[i]!.came).length : null,
    };
  });
  return { days, students, hasMarks: records.length > 0, hasOpen: days.some((d) => d.open > 0) };
}
