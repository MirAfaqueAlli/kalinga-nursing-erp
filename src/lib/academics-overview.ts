/** What the Academics overview shows of the running year: every batch, and who is away today. */
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";

import { db } from "@/db";
import { attendanceRecord, attendanceSession, programme, staff, staffAttendance, staffLeave } from "@/db/schema";
import { getSlotsForDate, TEACHING_STAFF_TYPES } from "@/lib/academics";
import { batchStanding, type BatchStanding } from "@/lib/academics-overview-rules";
import { getMaster } from "@/lib/masters";
import { listSubjectBatches, listSubjects } from "@/lib/subjects";
import { listTimetable } from "@/lib/timetable";

type Year = { ayId: number; startDate: string | null; endDate: string | null };

export type OverviewBatch = BatchStanding & { batchId: number; name: string; yearNo: number | null };
export type OverviewCourse = { programmeId: number; name: string; batches: OverviewBatch[] };

/** Every course with its batches, first year first; and today's classes. */
export async function loadAcademicsOverview(ay: Year, today: string) {
  const [batches, courses, master, timetable, day] = await Promise.all([
    listSubjectBatches(ay),
    db
      .select({ programmeId: programme.programmeId, name: programme.name, isActive: programme.isActive })
      .from(programme)
      .orderBy(asc(programme.name)),
    getMaster("offering_faculty_role"),
    listTimetable(ay.ayId),
    getSlotsForDate({ ayId: ay.ayId }, today),
  ]);
  const [subjects, taken] = await Promise.all([
    listSubjects({ ayId: ay.ayId, batchIds: batches.map((b) => b.batchId), today }),
    db
      .selectDistinct({ slotId: attendanceSession.slotId })
      .from(attendanceSession)
      .innerJoin(attendanceRecord, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .where(and(eq(attendanceSession.sessionDate, today), eq(attendanceSession.isActive, 1))),
  ]);
  const withAttendance = new Set(taken.map((x) => x.slotId));
  const classes = timetable.map((x) => ({ ...x, kind: x.typeCode ?? x.slotType }));
  const parts = master.map((m) => m.code);
  const rows = batches
    .map((b) => ({ ...b, ...batchStanding({ batchId: b.batchId, subjects, classes, parts, year: ay, today }) }))
    // A batch that is switched off or not studying counts only while it still has classes.
    .filter((b) => (b.isActive && b.yearNo !== null) || b.weekly > 0);

  const ofSlot = new Map(classes.map((x) => [x.slotId, x]));
  return {
    courses: courses.flatMap((c): OverviewCourse[] => {
      const mine = rows
        .filter((b) => b.programmeId === c.programmeId)
        .sort((a, b) => (a.yearNo ?? 99) - (b.yearNo ?? 99) || a.name.localeCompare(b.name));
      return c.isActive === 1 || mine.length > 0 ? [{ programmeId: c.programmeId, name: c.name, batches: mine }] : [];
    }),
    holiday: day.isHoliday ? (day.holidayTitle ?? "Holiday") : null,
    /** Batches without classes today while others have them. */
    batchesOff: day.batchesOff,
    classes: day.slots
      .filter((x) => ofSlot.get(x.slotId)?.kind !== "free")
      .map((x) => {
        const covered = x.substitutionStatus === "assigned" || x.substitutionStatus === "accepted";
        const teacherLeft = !covered && (ofSlot.get(x.slotId)?.staffLeft ?? false);
        return {
          ...x,
          covered,
          teacherLeft,
          noTeacher: x.effectiveStaffId === null || teacherLeft,
          attendanceTaken: withAttendance.has(x.slotId),
        };
      }),
  };
}
export type AcademicsOverview = Awaited<ReturnType<typeof loadAcademicsOverview>>;

/** Teachers on leave or marked absent today, and those someone else is needed for. */
export async function countTeachersAway(classes: AcademicsOverview["classes"], today: string): Promise<number> {
  const [leave, absent] = await Promise.all([
    db
      .select({ staffId: staffLeave.staffId })
      .from(staffLeave)
      .where(and(eq(staffLeave.status, "approved"), lte(staffLeave.fromDate, today), gte(staffLeave.toDate, today))),
    db
      .select({ staffId: staffAttendance.staffId })
      .from(staffAttendance)
      .where(and(eq(staffAttendance.workDate, today), inArray(staffAttendance.status, ["absent", "leave"]))),
  ]);
  const ids = new Set([...leave, ...absent].map((x) => x.staffId));
  for (const x of classes) if (x.originalStaffId && (x.covered || x.needsCover || x.substitutionStatus === "not_held")) ids.add(x.originalStaffId);
  if (ids.size === 0) return 0;
  const teachers = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(
      and(inArray(staff.staffId, [...ids]), eq(staff.status, "active"), inArray(staff.staffType, [...TEACHING_STAFF_TYPES])),
    );
  return teachers.length;
}
