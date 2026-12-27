/** Reading the weekly timetable: classes of a year, hospital duty beside them, and the hours they add up to. */
import { and, asc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  attendanceSession,
  batch,
  clinicalArea,
  clinicalRotation,
  course,
  courseOffering,
  curriculumCourse,
  curriculumHours,
  designation,
  masterValue,
  section,
  staff,
  timetableSlot,
} from "@/db/schema";
import { ordinalYear } from "@/lib/batch-rules";
import {
  emptyRow,
  minutesOf,
  readBreaks,
  readLengths,
  type Break,
  type ClassLengths,
  type DayRow,
  type OtherClass,
} from "@/lib/day-list-rules";
import { daysOffBetween } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { paperDuring } from "@/lib/duty-days-rules";
import { getMaster } from "@/lib/masters";
import { getSetting, setSettingIn } from "@/lib/settings";
import { roleForClass } from "@/lib/subject-rules";
import {
  classState,
  dayInYear,
  hoursAdvice,
  isExtraClass,
  weeksLeft,
  yearHours,
  type HeldSession,
  type HoursAdvice,
} from "@/lib/timetable-grid-rules";
import { TEACHING_STAFF_TYPES } from "@/lib/timetable-rules";

const LENGTHS = "academics.class_lengths";
const BREAKS = "academics.breaks.";
const breaksKey = (batchId: number, ayId: number) => `${BREAKS}${batchId}.${ayId}`;
/** Entered on the timetable itself, so not shown under Settings. */
export const isTimetableSetting = (key: string) => key === LENGTHS || key.startsWith(BREAKS);

/** Minutes a class of each kind takes in a course; empty until the college enters them. */
export async function getClassLengths(programmeId: number): Promise<ClassLengths> {
  const all = await getSetting<Record<string, unknown>>(LENGTHS, {});
  return readLengths(all?.[programmeId]);
}

export async function saveClassLengths(tx: Tx, p: { programmeId: number; lengths: ClassLengths; userId: number }) {
  const all = await getSetting<Record<string, unknown>>(LENGTHS, {});
  await setSettingIn(tx, {
    key: LENGTHS,
    value: { ...all, [p.programmeId]: p.lengths },
    description: "Minutes a class takes, by course and kind of class",
    module: "academics",
    actorUserId: p.userId,
  });
}

/** Breaks in the week of a batch, in one academic year. */
export async function getBreaks(batchId: number, ayId: number): Promise<Break[]> {
  return readBreaks(await getSetting<unknown>(breaksKey(batchId, ayId), []));
}

export async function saveBreaks(tx: Tx, p: { batchId: number; ayId: number; breaks: Break[]; userId: number }) {
  await setSettingIn(tx, {
    key: breaksKey(p.batchId, p.ayId),
    value: p.breaks,
    description: "Breaks in the weekly timetable of a batch",
    module: "academics",
    actorUserId: p.userId,
  });
}

/** Everyone who can take classes, by name. */
export function listTeachingStaff() {
  return db
    .select({ staffId: staff.staffId, name: staff.name, userId: staff.userId, post: designation.title })
    .from(staff)
    .leftJoin(designation, eq(staff.designationId, designation.designationId))
    .where(and(eq(staff.status, "active"), inArray(staff.staffType, [...TEACHING_STAFF_TYPES])))
    .orderBy(asc(staff.name));
}

export function listSections(batchId: number) {
  return db
    .select({ sectionId: section.sectionId, name: section.name })
    .from(section)
    .where(and(eq(section.batchId, batchId), eq(section.isActive, 1)))
    .orderBy(asc(section.name));
}

/** Every class on the timetable of an academic year, ended versions included. */
export async function listTimetable(ayId: number, exec: typeof db | Tx = db) {
  const rows = await exec
    .select({
      slotId: timetableSlot.slotId,
      offeringId: timetableSlot.offeringId,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      sectionId: timetableSlot.sectionId,
      sectionName: section.name,
      staffId: timetableSlot.staffId,
      staffName: staff.name,
      staffStatus: staff.status,
      dayOfWeek: timetableSlot.dayOfWeek,
      startTime: timetableSlot.startTime,
      endTime: timetableSlot.endTime,
      slotType: timetableSlot.slotType,
      slotTypeId: timetableSlot.slotTypeId,
      typeCode: masterValue.code,
      typeLabel: masterValue.label,
      code: course.code,
      title: course.title,
      validFrom: timetableSlot.validFrom,
      validTo: timetableSlot.validTo,
    })
    .from(timetableSlot)
    .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .leftJoin(section, eq(timetableSlot.sectionId, section.sectionId))
    .leftJoin(staff, eq(timetableSlot.staffId, staff.staffId))
    .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
    .where(and(eq(courseOffering.ayId, ayId), eq(courseOffering.isActive, 1), eq(timetableSlot.isActive, 1)))
    .orderBy(asc(timetableSlot.dayOfWeek), asc(timetableSlot.startTime), asc(section.name));
  return rows.map(({ staffStatus, ...x }) => ({ ...x, staffLeft: x.staffId !== null && staffStatus !== "active" }));
}

export type TimetableClass = Awaited<ReturnType<typeof listTimetable>>[number];

/** The weekly classes and breaks of a batch, as the lists on the edit page. */
export function toDayRows(p: {
  classes: readonly TimetableClass[];
  breaks: readonly Break[];
  batchId: number;
  ay: { startDate: string | null; endDate: string | null };
  types: ReadonlyArray<{ valueId: number; code: string }>;
  today: string;
}): DayRow[] {
  const day = dayInYear(p.today, p.ay);
  return [
    ...p.classes
      // One that ends today has its follower on the week already, or is gone tomorrow.
      .filter((x) => x.batchId === p.batchId && !isExtraClass(x) && classState(x, p.ay, day) !== "over" && !(x.validTo && x.validTo <= p.today))
      .map((x) =>
        emptyRow(`s${x.slotId}`, x.dayOfWeek, {
          slotId: x.slotId,
          offeringId: x.offeringId,
          typeId: x.slotTypeId ?? p.types.find((t) => t.code === x.slotType)?.valueId ?? null,
          staffId: x.staffId,
          sectionId: x.sectionId,
          start: x.startTime.slice(0, 5),
          end: x.endTime.slice(0, 5),
          validFrom: x.validFrom,
          validTo: x.validTo,
        }),
      ),
    ...p.breaks.map((x, i) => emptyRow(`b${i}`, x.day, { isBreak: true, name: x.name, start: x.start, end: x.end })),
  ];
}

/** What else is in the way of a batch's weekly classes: its teachers in other batches, and extra classes to come. */
export function otherClasses(p: {
  classes: readonly TimetableClass[];
  batchId: number;
  ay: { startDate: string | null; endDate: string | null };
  batches: ReadonlyArray<{ batchId: number; yearNo: number | null }>;
  today: string;
}): OtherClass[] {
  const day = dayInYear(p.today, p.ay);
  return p.classes.flatMap((x) => {
    const ofBatch = x.batchId === p.batchId;
    const extra = isExtraClass(x);
    if (extra ? (x.validFrom ?? "") < p.today : ofBatch || classState(x, p.ay, day) === "over") return [];
    if (!ofBatch && x.staffId === null) return [];
    const yearNo = p.batches.find((b) => b.batchId === x.batchId)?.yearNo;
    return [
      {
        day: x.dayOfWeek,
        start: x.startTime.slice(0, 5),
        end: x.endTime.slice(0, 5),
        staffId: x.staffId,
        ofBatch,
        sectionId: x.sectionId,
        label: ofBatch ? x.title : `${x.batchName}${yearNo ? `, ${ordinalYear(yearNo)}` : ""}`,
        validFrom: x.validFrom,
        validTo: x.validTo,
      },
    ];
  });
}

/** Hospital duty of a batch, or supervised by a teacher, with a day between the two dates. */
export async function listHospitalDuty(p: { batchId?: number; staffId?: number; from: string; to: string }) {
  const [rows, shifts] = await Promise.all([
    db
      .select({
        rotationId: clinicalRotation.rotationId,
        area: clinicalArea.name,
        batchName: batch.name,
        sectionId: clinicalRotation.sectionId,
        sectionName: section.name,
        startDate: clinicalRotation.startDate,
        endDate: clinicalRotation.endDate,
        shiftCode: clinicalRotation.shiftCode,
      })
      .from(clinicalRotation)
      .innerJoin(clinicalArea, eq(clinicalRotation.areaId, clinicalArea.areaId))
      .innerJoin(batch, eq(clinicalRotation.batchId, batch.batchId))
      .leftJoin(section, eq(clinicalRotation.sectionId, section.sectionId))
      .where(
        and(
          eq(clinicalRotation.status, "active"),
          lte(clinicalRotation.startDate, p.to),
          gte(clinicalRotation.endDate, p.from),
          p.batchId ? eq(clinicalRotation.batchId, p.batchId) : undefined,
          p.staffId ? eq(clinicalRotation.supervisorStaffId, p.staffId) : undefined,
        ),
      )
      .orderBy(asc(clinicalRotation.startDate)),
    getMaster("clinical_shift", { includeInactive: true }),
  ]);
  return rows.map(({ shiftCode, ...x }) => ({
    ...x,
    shift: shiftCode ? (shifts.find((s) => s.code === shiftCode)?.label ?? shiftCode) : null,
  }));
}

/** `weeks`: weeks of classes left for this section. */
type SectionHours = { held: number; planned: number; weeks: number; advice: HoursAdvice };
export type HoursPart = {
  code: string;
  label: string;
  needed: number;
  /** By section; 0 when the batch has none. */
  sections: Record<number, SectionHours>;
  /** The section that gets least; null when all get the same. */
  least: SectionHours & { sectionId: number | null };
};
export type HoursRow = { offeringId: number; title: string; code: string; parts: HoursPart[] };

/**
 * Theory and practical hours each subject of a batch gets by the end of the
 * year, against the curriculum, and what to change on the timetable. Days off
 * full hospital duty days and classes at the time of a paper are left out. Clinical hours come from hospital
 * postings, not from the timetable.
 */
export async function loadBatchHours(p: {
  batchId: number;
  ay: { ayId: number; startDate: string | null; endDate: string | null };
  classes: readonly TimetableClass[];
  sectionIds: readonly number[];
  lengths: ClassLengths;
  today: string;
}): Promise<HoursRow[]> {
  const { ay } = p;
  if (!ay.startDate || !ay.endDate) return [];
  const last = ay.endDate;
  const needed = await db
    .select({
      offeringId: courseOffering.offeringId,
      code: course.code,
      title: course.title,
      part: masterValue.code,
      label: masterValue.label,
      hours: curriculumHours.recommendedHours,
    })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(curriculumHours, eq(curriculumHours.ccId, courseOffering.ccId))
    .innerJoin(masterValue, eq(curriculumHours.componentId, masterValue.valueId))
    .where(
      and(
        eq(courseOffering.batchId, p.batchId),
        eq(courseOffering.ayId, ay.ayId),
        eq(courseOffering.isActive, 1),
        inArray(masterValue.code, ["theory", "practical"]),
      ),
    )
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code), asc(masterValue.sortOrder));
  const wanted = needed.filter((x) => x.hours > 0);
  const ids = [...new Set(wanted.map((x) => x.offeringId))];
  if (ids.length === 0) return [];
  const from = p.today > ay.startDate ? p.today : ay.startDate;
  const [sessions, off, stops] = await Promise.all([
    db
      .select({
        slotId: attendanceSession.slotId,
        offeringId: attendanceSession.offeringId,
        sectionId: attendanceSession.sectionId,
        date: attendanceSession.sessionDate,
        hours: attendanceSession.durationHours,
        type: attendanceSession.sessionType,
        typeCode: masterValue.code,
      })
      .from(attendanceSession)
      .leftJoin(masterValue, eq(attendanceSession.sessionTypeId, masterValue.valueId))
      .where(and(inArray(attendanceSession.offeringId, ids), eq(attendanceSession.isActive, 1))),
    daysOffBetween(from, last, { batchId: p.batchId }),
    loadClassStops({ from, to: last, batchIds: [p.batchId] }),
  ]);
  // Section 0 stands for the whole batch, when it has none.
  const isOff = (d: string, sectionId: number) => off.has(d) || stops.duty(d, p.batchId, sectionId || null);
  const held: HeldSession[] = sessions.map((x) => ({
    slotId: x.slotId,
    offeringId: x.offeringId,
    sectionId: x.sectionId,
    date: x.date,
    hours: Number(x.hours) || 0,
    part: roleForClass(x.typeCode ?? x.type ?? "theory"),
  }));
  const got = yearHours({
    classes: p.classes.filter((x) => x.batchId === p.batchId),
    held,
    from,
    to: last,
    isOff: (d, s, x) => isOff(d, s) || paperDuring(stops.papers, d, { ...x, batchId: p.batchId }) !== null,
    sectionIds: p.sectionIds,
  });
  const everyone = p.sectionIds.length > 0 ? p.sectionIds : [0];
  const mineNow = toDayRows({ classes: p.classes, breaks: [], batchId: p.batchId, ay, types: [], today: p.today });
  const used = [...new Set(mineNow.map((x) => x.day))];
  const days = used.length > 0 ? used : [1, 2, 3, 4, 5, 6];
  /** The usual length of a class of a part, else of the classes it has. */
  const hoursOf = (offeringId: number, part: string | null): number | null => {
    const set = Object.entries(p.lengths).find(([code]) => roleForClass(code) === part)?.[1];
    if (set) return set / 60;
    const own = p.classes.filter((x) => x.batchId === p.batchId && x.offeringId === offeringId && roleForClass(x.slotType) === part);
    const minutes = own.reduce((n, x) => n + minutesOf(x.endTime) - minutesOf(x.startTime), 0);
    return own.length > 0 ? minutes / own.length / 60 : null;
  };
  const weeks = new Map(everyone.map((s) => [s, weeksLeft({ days, from, to: last, isOff: (d) => isOff(d, s) })]));
  return ids.map((offeringId) => {
    const mine = wanted.filter((x) => x.offeringId === offeringId);
    return {
      offeringId,
      title: mine[0].title,
      code: mine[0].code,
      parts: mine.map((x) => {
        const sections: Record<number, SectionHours> = {};
        for (const s of everyone) {
          const h = got.get(`${offeringId}:${x.part}`)?.get(s) ?? { held: 0, planned: 0 };
          const advice = hoursAdvice({
            needed: x.hours,
            got: h.held + h.planned,
            weeks: weeks.get(s) ?? 0,
            classHours: hoursOf(offeringId, x.part),
          });
          sections[s] = { ...h, weeks: weeks.get(s) ?? 0, advice };
        }
        const total = (s: number) => sections[s].held + sections[s].planned;
        const least = [...everyone].sort((a, b) => total(a) - total(b))[0];
        const same = everyone.every((s) => total(s) === total(least));
        return {
          code: x.part ?? "",
          label: x.label ?? "",
          needed: x.hours,
          sections,
          least: { ...sections[least], sectionId: same ? null : least },
        };
      }),
    };
  });
}

/** Where some of a batch's students are on hospital duty on a day. */
export async function hospitalDutyOn(batchId: number, sectionId: number | null, date: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ area: clinicalArea.name })
    .from(clinicalRotation)
    .innerJoin(clinicalArea, eq(clinicalRotation.areaId, clinicalArea.areaId))
    .where(
      and(
        eq(clinicalRotation.status, "active"),
        eq(clinicalRotation.batchId, batchId),
        lte(clinicalRotation.startDate, date),
        gte(clinicalRotation.endDate, date),
        sectionId ? or(isNull(clinicalRotation.sectionId), eq(clinicalRotation.sectionId, sectionId)) : undefined,
      ),
    );
  return rows.map((x) => x.area);
}
