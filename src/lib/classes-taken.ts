/**
 * Every class of a month with its teacher and what was taught: the ones with
 * attendance, the ones nobody marked and the ones not held.
 */
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  attendanceRecord,
  attendanceSession,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  offeringFaculty,
  section,
  staff,
  substitution,
  timetableSlot,
} from "@/db/schema";
import { offFor } from "@/lib/academic-calendar-rules";
import { attendanceViewer, listNotTaken, markReader } from "@/lib/attendance-day";
import type { SessionUser } from "@/lib/auth";
import { nowIndia } from "@/lib/class-cover";
import { COVER_NOT_HELD, isTaken } from "@/lib/class-cover-rules";
import type { Taught, TaughtState } from "@/lib/class-topic-rules";
import { loadTopics } from "@/lib/class-topics";
import { listOffSpans } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { whyStopped } from "@/lib/duty-days-rules";
import { getReportScope } from "@/lib/low-attendance";

export const TAKEN_PATH = "/attendance/taken";

export type TaughtClass = {
  key: string;
  sessionId: number | null;
  slotId: number | null;
  offeringId: number;
  batchId: number;
  batchName: string;
  sectionName: string | null;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  /** Who held it: the substitute, else the class's own teacher, else who marked it. */
  staffId: number | null;
  teacher: string | null;
  state: TaughtState;
  isExtra: boolean;
  present: number;
  /** Without those on hospital duty. */
  total: number;
  atHospital: number;
  notHeldReason: string | null;
  taught: Taught | null;
};

/**
 * Whose classes someone follows with their topics: all of them, or their own and
 * those of batches they coordinate.
 */
export async function classesViewer(session: SessionUser) {
  const [viewer, report] = await Promise.all([attendanceViewer(session), getReportScope(session)]);
  const all = report.batchIds === null;
  return {
    ...viewer,
    all,
    sees: (x: Parameters<typeof viewer.isOwn>[0]) => all || viewer.isOwn(x) || viewer.mayCorrect(x),
  };
}

/** Everybody working here who teaches a subject or has a class on the timetable. */
export async function listTeachingStaff(): Promise<Array<{ staffId: number; name: string }>> {
  const [faculty, slots] = await Promise.all([
    db.selectDistinct({ id: offeringFaculty.staffId }).from(offeringFaculty).where(eq(offeringFaculty.isActive, 1)),
    db.selectDistinct({ id: timetableSlot.staffId }).from(timetableSlot).where(eq(timetableSlot.isActive, 1)),
  ]);
  const ids = [...new Set([...faculty, ...slots].flatMap((x) => x.id ?? []))];
  if (ids.length === 0) return [];
  return db
    .select({ staffId: staff.staffId, name: staff.name })
    .from(staff)
    .where(and(inArray(staff.staffId, ids), eq(staff.status, "active")));
}

type Raw = Omit<TaughtClass, "batchId" | "batchName" | "title" | "sectionName" | "teacher" | "taught"> & {
  sectionId: number | null;
  /** Everybody the class belongs to: its own teacher, the substitute and who marked it. */
  staffIds: Array<number | null>;
};

/** The classes from one day to another that this person follows, the latest first. */
export async function loadTaughtClasses(
  p: { from: string; to: string; sees: (x: { offeringId: number; staffIds: ReadonlyArray<number | null> }) => boolean },
  now = nowIndia(),
): Promise<{ classes: TaughtClass[]; topicsReady: boolean }> {
  const to = p.to < now.date ? p.to : now.date;
  const [sessions, counts, read, waiting, off, spans, stops] = await Promise.all([
    db
      .select({
        sessionId: attendanceSession.sessionId,
        slotId: attendanceSession.slotId,
        offeringId: attendanceSession.offeringId,
        sectionId: attendanceSession.sectionId,
        date: attendanceSession.sessionDate,
        startTime: attendanceSession.startTime,
        endTime: attendanceSession.endTime,
        takenBy: attendanceSession.takenBy,
        ownStaffId: timetableSlot.staffId,
        coverStatus: substitution.status,
        coverStaffId: substitution.substituteStaffId,
      })
      .from(attendanceSession)
      .leftJoin(timetableSlot, eq(attendanceSession.slotId, timetableSlot.slotId))
      .leftJoin(
        substitution,
        and(eq(substitution.slotId, attendanceSession.slotId), eq(substitution.subDate, attendanceSession.sessionDate)),
      )
      .where(and(eq(attendanceSession.isActive, 1), gte(attendanceSession.sessionDate, p.from), lte(attendanceSession.sessionDate, to))),
    db
      .select({
        sessionId: attendanceRecord.sessionId,
        status: attendanceRecord.status,
        statusId: attendanceRecord.statusId,
        n: sql<number>`count(*)`,
      })
      .from(attendanceRecord)
      .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
      .where(and(eq(attendanceSession.isActive, 1), gte(attendanceSession.sessionDate, p.from), lte(attendanceSession.sessionDate, to)))
      .groupBy(attendanceRecord.sessionId, attendanceRecord.status, attendanceRecord.statusId),
    markReader(),
    listNotTaken(now, p.sees),
    db
      .select({
        slotId: substitution.slotId,
        date: substitution.subDate,
        reason: substitution.reason,
        offeringId: timetableSlot.offeringId,
        batchId: courseOffering.batchId,
        sectionId: timetableSlot.sectionId,
        staffId: timetableSlot.staffId,
        startTime: timetableSlot.startTime,
        endTime: timetableSlot.endTime,
        validFrom: timetableSlot.validFrom,
        validTo: timetableSlot.validTo,
      })
      .from(substitution)
      .innerJoin(timetableSlot, eq(substitution.slotId, timetableSlot.slotId))
      .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
      .where(and(inArray(substitution.status, [...COVER_NOT_HELD]), gte(substitution.subDate, p.from), lte(substitution.subDate, to))),
    listOffSpans(p.from, to),
    loadClassStops({ from: p.from, to }),
  ]);

  const marked = new Map<number, { present: number; total: number; atHospital: number }>();
  for (const x of counts) {
    const own = marked.get(x.sessionId)  ?? { present: 0, total: 0, atHospital: 0 };
    const mark = read(x);
    own[mark === "hospital_duty" ? "atHospital" : "total"] += Number(x.n);
    if (mark === "present" || mark === "on_duty") own.present += Number(x.n);
    marked.set(x.sessionId, own);
  }

  const rows: Raw[] = [];
  const done = new Set<string>();
  for (const { ownStaffId, coverStatus, coverStaffId, takenBy, ...x } of sessions) {
    const count = marked.get(x.sessionId);
    // A register without a single student counts as not taken.
    if (!count) continue;
    if (x.slotId !== null) done.add(`${x.slotId} ${x.date}`);
    const cover = isTaken(coverStatus) ? coverStaffId : null;
    rows.push({
      ...x,
      ...count,
      key: `s${x.sessionId}`,
      staffId: cover ?? ownStaffId ?? takenBy,
      staffIds: [cover, ownStaffId, takenBy].filter((id) => id !== null),
      state: "taken",
      isExtra: x.slotId === null,
      notHeldReason: null,
    });
  }
  const open = { sessionId: null, isExtra: false, present: 0, total: 0, atHospital: 0 };
  for (const { validFrom, validTo, ...x } of off) {
    if (done.has(`${x.slotId} ${x.date}`) || offFor(spans, x.date, x.batchId) !== null) continue;
    if (whyStopped(stops, x.date, { ...x, validFrom, validTo })) continue;
    rows.push({ ...open, ...x, key: `n${x.slotId} ${x.date}`, staffIds: [x.staffId], state: "not_held", notHeldReason: x.reason ?? "Teacher away" });
  }
  for (const x of waiting) {
    if (x.date < p.from || x.date > to) continue;
    rows.push({ ...open, ...x, key: `w${x.slotId} ${x.date}`, staffIds: [x.staffId], state: "not_marked", notHeldReason: null });
  }

  // `waiting` was asked for with the same rule already.
  const seen = rows.filter((x) => x.state === "not_marked" || p.sees(x));
  const ids = <T>(list: Array<T | null>) => [...new Set(list.filter((x): x is T => x !== null))];
  const offeringIds = ids(seen.map((x) => x.offeringId));
  const staffIds = ids(seen.map((x) => x.staffId));
  const sectionIds = ids(seen.map((x) => x.sectionId));
  const [subjects, people, sections, topics] = await Promise.all([
    offeringIds.length > 0
      ? db
          .select({ offeringId: courseOffering.offeringId, batchId: batch.batchId, batchName: batch.name, title: course.title })
          .from(courseOffering)
          .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
          .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
          .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
          .where(inArray(courseOffering.offeringId, offeringIds))
      : [],
    staffIds.length > 0 ? db.select({ id: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, staffIds)) : [],
    sectionIds.length > 0
      ? db.select({ id: section.sectionId, name: section.name }).from(section).where(inArray(section.sectionId, sectionIds))
      : [],
    loadTopics(ids(seen.map((x) => x.sessionId))),
  ]);
  const subject = new Map(subjects.map((x) => [x.offeringId, x]));
  const person = new Map(people.map((x) => [x.id, x.name]));
  const part = new Map(sections.map((x) => [x.id, x.name]));
  const classes = seen
    .map((x): TaughtClass => ({
      ...x,
      ...subject.get(x.offeringId)!,
      sectionName: x.sectionId !== null ? (part.get(x.sectionId) ?? null) : null,
      teacher: x.staffId !== null ? (person.get(x.staffId) ?? null) : null,
      taught: x.sessionId !== null ? (topics?.get(x.sessionId) ?? null) : null,
    }))
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
        a.batchName.localeCompare(b.batchName) ||
        a.title.localeCompare(b.title),
    );
  return { classes, topicsReady: topics !== null };
}
