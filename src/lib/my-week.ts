/** Loads one's own week: a student's classes, papers and hospital duty, or a teacher's classes and duties. */
import { and, eq, gte, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { academicYear, attendanceRecord, attendanceSession, batch, course, courseOffering, curriculumCourse, enrollment, section } from "@/db/schema";
import { getSlotsForDates, type DaySchedule } from "@/lib/academics";
import { classesGoOnThen, listHospitalStays, loadExamDuties, loadPapers } from "@/lib/duty-days";
import { paperTime } from "@/lib/duty-days-rules";
import {
  forStudent,
  forTeacher,
  isWithin,
  myWeekColumns,
  type WeekDay,
  type WeekItem,
} from "@/lib/my-week-rules";
import { formatTimeShort } from "@/lib/timetable-rules";
import { getBreaks } from "@/lib/timetable";

/** A teacher's own week. */
export const MY_CLASSES_PATH = "/academics/my-classes";

type Now = { date: string; time: string };
type Slot = DaySchedule["slots"][number];
type Stay = Awaited<ReturnType<typeof listHospitalStays>>[number];

const isOver = (date: string, endTime: string, now: Now) =>
  date < now.date || (date === now.date && formatTimeShort(endTime) <= now.time);
export const hasStarted = (date: string, startTime: string, now: Now) =>
  date < now.date || (date === now.date && formatTimeShort(startTime) <= now.time);

/** "Practical, Section A" */
const kindOf = (x: { slotType: string | null; slotTypeLabel: string; sectionName: string | null }) =>
  [x.slotType && !["theory", "free"].includes(x.slotType) ? x.slotTypeLabel : null, x.sectionName ? `Section ${x.sectionName}` : null]
    .filter(Boolean)
    .join(", ") || null;
const lines = (...x: Array<string | null | undefined>) => x.filter((t): t is string => !!t);
const titleOf = (x: { slotType: string | null; slotTypeLabel: string; courseTitle: string }) =>
  x.slotType === "free" ? x.slotTypeLabel : x.courseTitle;
const byTime = (a: WeekItem, b: WeekItem) => a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title);

const stayText = (x: Stay, withBatch: boolean) =>
  `Hospital duty: ${[`${x.area}, ${x.hospital}`, withBatch ? x.batchName : null, withBatch && x.sectionName ? `Section ${x.sectionName}` : null, x.shift]
    .filter(Boolean)
    .join(" · ")}`;
const staysOn = (stays: readonly Stay[], date: string) => stays.filter((x) => x.from <= date && date <= x.to);

/** Classes held outside the timetable, known from their attendance only. */
function listHeldOutside(p: { from: string; to: string } & ({ staffId: number } | { batchId: number; ayId: number; sectionId: number | null })) {
  return db
    .select({
      sessionId: attendanceSession.sessionId,
      offeringId: attendanceSession.offeringId,
      date: attendanceSession.sessionDate,
      startTime: attendanceSession.startTime,
      endTime: attendanceSession.endTime,
      title: course.title,
      batchName: batch.name,
      sectionName: section.name,
    })
    .from(attendanceSession)
    .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(section, eq(attendanceSession.sectionId, section.sectionId))
    .where(
      and(
        eq(attendanceSession.isActive, 1),
        isNull(attendanceSession.slotId),
        gte(attendanceSession.sessionDate, p.from),
        lte(attendanceSession.sessionDate, p.to),
        ..."staffId" in p
          ? [eq(attendanceSession.takenBy, p.staffId)]
          : [
              eq(courseOffering.batchId, p.batchId),
              eq(courseOffering.ayId, p.ayId),
              p.sectionId === null ? undefined : or(isNull(attendanceSession.sectionId), eq(attendanceSession.sectionId, p.sectionId)),
            ],
      ),
    )
    .then((rows) => rows.flatMap((x) => (x.startTime && x.endTime ? [{ ...x, startTime: x.startTime, endTime: x.endTime }] : [])));
}

/** What of a day's timetable falls away for one batch or section, still shown in its place. */
const stoppedItems = (day: DaySchedule, who: (batchName: string) => string | null): WeekItem[] =>
  day.batchesOff.flatMap((off) =>
    off.classes.map((x) => ({
      key: `o${x.slotId}`,
      startTime: x.startTime,
      endTime: x.endTime,
      title: titleOf(x),
      lines: lines(who(off.batchName), kindOf(x)),
      tone: x.slotType ?? "theory",
      notes: [{ tone: "grey" as const, text: `No class: ${off.title}` }],
      muted: true,
    })),
  );

const slotItem = (x: Slot, who: string | null, rest: Pick<WeekItem, "notes" | "muted">): WeekItem => ({
  key: `s${x.slotId}`,
  startTime: x.startTime,
  endTime: x.endTime,
  title: titleOf(x),
  lines: x.slotType === "free" ? [] : lines(who, kindOf(x)),
  tone: x.slotType ?? "theory",
  ...rest,
});

export async function loadStudentWeek(p: { enrollmentId: number; batchId: number; ayId: number; dates: readonly string[]; now: Now }) {
  const [from, to] = [p.dates[0], p.dates[p.dates.length - 1]];
  const [row] = await db
    .select({ sectionId: enrollment.sectionId, yearFrom: academicYear.startDate, yearTo: academicYear.endDate })
    .from(enrollment)
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(eq(enrollment.enrollmentId, p.enrollmentId))
    .limit(1);
  const sectionId = row?.sectionId ?? null;
  const [schedule, papers, stays, classesGoOn, breaks, outside] = await Promise.all([
    getSlotsForDates({ batchId: p.batchId, sectionId, ayId: p.ayId }, p.dates),
    loadPapers({ from, to, batchIds: [p.batchId] }),
    listHospitalStays({ enrollmentId: p.enrollmentId, from, to }),
    classesGoOnThen(),
    getBreaks(p.batchId, p.ayId),
    listHeldOutside({ batchId: p.batchId, ayId: p.ayId, sectionId, from, to }),
  ]);
  const days = schedule.map((day): WeekDay => {
    const today = papers.filter((x) => x.date === day.date);
    const own = staysOn(stays, day.date);
    const paperItems = today.map((x): WeekItem => ({
      key: `p${x.scheduleId}`,
      startTime: x.startTime,
      endTime: x.endTime,
      title: x.subject,
      lines: [x.title],
      tone: "exam",
      notes: [{ tone: "amber", text: "Exam" }],
      muted: false,
    }));
    const wholeDay = day.batchesOff.find((x) => x.wholeDay && x.sectionName === null);
    const off = day.holidayTitle ?? (own.length === 0 ? wholeDay?.title : null) ?? null;
    // At the hospital there are no classes for this student, whatever the rest of the batch has.
    const atHospital = own.length > 0 && !classesGoOn;
    const classes = atHospital
      ? []
      : [
          ...day.slots.map((x) => {
            const { teacher, ...rest } = forStudent(x, isOver(day.date, x.endTime, p.now));
            return slotItem(x, teacher, rest);
          }),
          ...(off ? [] : stoppedItems(day, () => null).filter((x) => !isWithin(x, today))),
          ...outside
            .filter((x) => x.date === day.date)
            .map((x): WeekItem => ({
              key: `h${x.sessionId}`,
              startTime: x.startTime,
              endTime: x.endTime,
              title: x.title,
              lines: lines(x.sectionName ? `Section ${x.sectionName}` : null),
              tone: "theory",
              notes: [{ tone: "green", text: "Extra class" }],
              muted: false,
            })),
        ];
    return {
      date: day.date,
      banners: [...(off ? [`No classes: ${off}`] : []), ...own.map((x) => stayText(x, false))],
      items: [...classes, ...paperItems].sort(byTime),
    };
  });
  return { ...sheet(days, breaks), year: { from: row?.yearFrom ?? null, to: row?.yearTo ?? null } };
}

/** What the page needs of a class besides showing it. */
export type TeacherClass = {
  date: string;
  slotId: number | null;
  offeringId: number;
  staffIds: Array<number | null>;
  startTime: string;
  /** Waiting for this teacher's answer: the request. */
  askedId: number | null;
  /** Theirs to mark. */
  mine: boolean;
  /** Its attendance, when taken. */
  sessionId: number | null;
  /** Attendance was saved and removed again: when it was first saved. */
  removedAt: number | null;
};

export async function loadTeacherWeek(p: { staffId: number; dates: readonly string[]; now: Now }) {
  const [from, to] = [p.dates[0], p.dates[p.dates.length - 1]];
  const [schedule, stays, duties, outside, sessions] = await Promise.all([
    getSlotsForDates({ staffId: p.staffId }, p.dates),
    listHospitalStays({ staffId: p.staffId, from, to }),
    loadExamDuties(from, to, db, p.staffId),
    listHeldOutside({ staffId: p.staffId, from, to }),
    db
      .select({
        sessionId: attendanceSession.sessionId,
        slotId: attendanceSession.slotId,
        date: attendanceSession.sessionDate,
        isActive: attendanceSession.isActive,
        savedAt: sql<number>`unix_timestamp(${attendanceSession.createdAt})`,
        // One without a single student counts as not taken.
        marked: sql<number>`exists (select 1 from ${attendanceRecord} r where r.session_id = attendance_session.session_id)`,
      })
      .from(attendanceSession)
      .where(and(gte(attendanceSession.sessionDate, from), lte(attendanceSession.sessionDate, to))),
  ]);
  const about = new Map<string, TeacherClass>();
  const days = schedule.map((day): WeekDay => {
    const items = day.slots.map((x) => {
      const { mine, asked, ...rest } = forTeacher(x, p.staffId, isOver(day.date, x.endTime, p.now));
      const item = slotItem(x, x.batchName, rest);
      const own = sessions.filter((k) => k.slotId === x.slotId && k.date === day.date);
      const removed = own.filter((k) => k.isActive === 0).map((k) => Number(k.savedAt) * 1000);
      if (x.slotType !== "free") {
        about.set(`${day.date}${item.key}`, {
          date: day.date,
          slotId: x.slotId,
          offeringId: x.offeringId,
          staffIds: [x.effectiveStaffId, x.originalStaffId],
          startTime: x.startTime,
          askedId: asked ? x.substitutionId : null,
          mine,
          sessionId: own.find((k) => k.isActive === 1 && Number(k.marked) === 1)?.sessionId ?? null,
          removedAt: removed.length > 0 ? Math.min(...removed) : null,
        });
      }
      return item;
    });
    const extra = outside
      .filter((x) => x.date === day.date)
      .map((x): WeekItem => {
        const key = `h${x.sessionId}`;
        about.set(`${day.date}${key}`, {
          date: day.date,
          slotId: null,
          offeringId: x.offeringId,
          staffIds: [p.staffId],
          startTime: x.startTime,
          askedId: null,
          mine: true,
          sessionId: x.sessionId,
          removedAt: null,
        });
        return {
          key,
          startTime: x.startTime,
          endTime: x.endTime,
          title: x.title,
          lines: lines(x.batchName, x.sectionName ? `Section ${x.sectionName}` : null),
          tone: "theory",
          notes: [{ tone: "green", text: "Extra class" }],
          muted: false,
        };
      });
    const exams = duties.flatMap((x): WeekItem[] => {
      const at = x.date === day.date ? paperTime(x) : null;
      return at
        ? [
            {
              key: `e${x.scheduleId}`,
              startTime: at.startTime,
              endTime: at.endTime,
              title: x.subject,
              lines: lines(x.title, x.batchName),
              tone: "exam",
              notes: [{ tone: "amber", text: "Exam duty" }],
              muted: false,
            },
          ]
        : [];
    });
    return {
      date: day.date,
      banners: [
        ...(day.holidayTitle ? [`No classes: ${day.holidayTitle}`] : []),
        ...staysOn(stays, day.date).map((x) => stayText(x, true)),
      ],
      items: [...items, ...extra, ...stoppedItems(day, (name) => name), ...exams].sort(byTime),
    };
  });
  return { ...sheet(days, []), about };
}

function sheet(days: WeekDay[], breaks: Awaited<ReturnType<typeof getBreaks>>) {
  const all = days.flatMap((d) => d.items);
  const isExam = (x: WeekItem) => x.tone === "exam";
  const columns = myWeekColumns(all.filter((x) => !isExam(x)), all.filter(isExam), all.length > 0 ? breaks : []);
  return { days, columns, breaks };
}
