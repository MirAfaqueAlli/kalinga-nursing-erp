"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  attendanceSession,
  batch,
  courseOffering,
  course,
  curriculumCourse,
  section,
  staff,
  timetableSlot,
} from "@/db/schema";
import { listYearSpans, tellCoversCancelled, type CancelledCover } from "@/lib/academic-calendar";
import {
  addDaysIso,
  canTeach,
  checkTimetableSlotClashes,
  formatTimeShort,
  getIsoDayOfWeek,
  leaveCoversClass,
  getHalfDaySplitTime,
  lockTimetable,
  normalizeMysqlTime,
  slotRequirementError,
  syncOpenSubstitutionsForStaffLeave,
  weekdayLabel,
} from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { batchInScope, type BatchScope } from "@/lib/batch-coordination";
import { followDuties, listClassStudentUsers, loadCoverDays, tellClassesHeld } from "@/lib/class-cover";
import { loadClassStops } from "@/lib/duty-days";
import { paperDuring, paperText } from "@/lib/duty-days-rules";
import {
  breakInTheWay,
  checkBreaks,
  emptyRow,
  readLengths,
  weekChanges,
  weekProblems,
  weekStamp,
  type Break,
  type DayRow,
} from "@/lib/day-list-rules";
import { requireBatchTask, TIMETABLE_TASK } from "@/lib/batch-task";
import { whyNoClasses } from "@/lib/days-off";
import { getApprovedLeaveRanges } from "@/lib/leave";
import { formatIndiaDate, isValidIsoDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { listSubjectBatches, syncSubjects } from "@/lib/subjects";
import {
  getBreaks,
  getClassLengths,
  hospitalDutyOn,
  listTimetable,
  otherClasses,
  saveBreaks,
  saveClassLengths,
  toDayRows,
} from "@/lib/timetable";
import { beginOn, changeClass, ensureTeachesSubject, NOT_ITS_TEACHER, removeClass, SlotEditError, teachesPart } from "@/lib/timetable-changes";
import { classState, dayInYear, isExtraClass } from "@/lib/timetable-grid-rules";
import { timesOverlap } from "@/lib/timetable-rules";
import { sendUpdate, sendUpdateOnce } from "@/lib/user-updates";

const HOME = "/academics/timetable";
/** How far ahead approved leave is looked at when a class changes. */
const COVER_DAYS = 180;

type Result = { error: string } | null;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const text = (fd: FormData, name: string) => String(fd.get(name) ?? "").trim();
const asId = (raw: unknown) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const idOf = (fd: FormData, name: string) => asId(text(fd, name));

function done(formData: FormData, message: string): never {
  const raw = text(formData, "returnTo");
  const url = new URL(raw === HOME || raw.startsWith(`${HOME}?`) ? raw : HOME, "http://erp.local");
  url.searchParams.delete("error");
  url.searchParams.set("notice", message);
  redirect(`${url.pathname}${url.search}`);
}

function refresh() {
  for (const p of ["", "/offerings", "/timetable", "/substitutions", "/my-classes", "/student-timetable"]) {
    revalidatePath(`/academics${p}`);
  }
}

const NEW_TEACHER = " The teacher was added to the subject's teachers.";

async function findOffering(offeringId: number | null) {
  if (!offeringId) return null;
  const [row] = await db
    .select({
      offeringId: courseOffering.offeringId,
      isActive: courseOffering.isActive,
      batchId: courseOffering.batchId,
      ayId: courseOffering.ayId,
      ayLabel: academicYear.label,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
      title: course.title,
      batchName: batch.name,
    })
    .from(courseOffering)
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  return row ?? null;
}

type Offering = NonNullable<Awaited<ReturnType<typeof findOffering>>>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d(:\d{2})?$/;

/** Time, teacher, kind and section of a class, checked for the subject's batch. */
async function readClass(get: (name: string) => string, offering: Offering) {
  if (offering.isActive !== 1) return { error: "This subject was removed. Bring it back under Subjects & Teachers first." };
  if (offering.ayEnd && offering.ayEnd < todayKolkataIso()) {
    return { error: `${offering.ayLabel} is over; its timetable stays as it was.` };
  }
  const start = get("startTime");
  const end = get("endTime");
  if (!TIME.test(start) || !TIME.test(end)) return { error: "Enter when the class starts and ends." };
  if (end <= start) return { error: "The class ends before it starts." };
  const type = (await getMaster("slot_type", { includeInactive: true })).find((t) => t.valueId === asId(get("slotTypeId")));
  if (!type) return { error: "Choose the kind of class." };
  const staffId = asId(get("staffId"));
  if (slotRequirementError({ slotTypeCode: type.code, staffId })) return { error: "Choose who teaches this class." };
  if (staffId) {
    const [person] = await db
      .select({ name: staff.name, status: staff.status, staffType: staff.staffType })
      .from(staff)
      .where(eq(staff.staffId, staffId))
      .limit(1);
    if (!person || person.status !== "active") return { error: `${person?.name ?? "That person"} no longer works here.` };
    if (!canTeach(person.staffType)) return { error: `${person.name} is not teaching staff.` };
  }
  const sectionId = asId(get("sectionId"));
  if (sectionId) {
    const [sec] = await db
      .select({ batchId: section.batchId, isActive: section.isActive })
      .from(section)
      .where(eq(section.sectionId, sectionId))
      .limit(1);
    if (sec?.batchId !== offering.batchId || sec.isActive !== 1) return { error: "Choose a section of this batch." };
  }
  return {
    values: {
      startTime: normalizeMysqlTime(start),
      endTime: normalizeMysqlTime(end),
      staffId,
      sectionId,
      slotTypeId: type.valueId,
    },
    typeCode: type.code,
  };
}

/** An optional date that must fall inside the subject's academic year. */
function readDate(formData: FormData, name: string, offering: Offering): { date: string | null } | { error: string } {
  const date = text(formData, name);
  if (!date) return { date: null };
  if (!isValidIsoDate(date)) return { error: "Enter a real date." };
  if ((offering.ayStart && date < offering.ayStart) || (offering.ayEnd && date > offering.ayEnd)) {
    return { error: `${formatIndiaDate(date)} is outside ${offering.ayLabel}.` };
  }
  return { date };
}

/**
 * Whether a teacher new to a subject may be put on it from the timetable: the Principal and the
 * admin for every batch, a coordinator for their own. The office only places those already chosen.
 */
const choosesTeachers = (session: SessionUser, scope: BatchScope) => !scope.all || hasPermission(session, "academics.offering.edit");

type NewClass = Omit<typeof timetableSlot.$inferInsert, "slotId" | "isActive" | "createdBy">;

/** Adds one class if nothing is in the way, and makes its teacher a teacher of the subject. */
async function insertClass(tx: Tx, p: { batchId: number; values: NewClass; userId: number; mayAdd: boolean }): Promise<{ newTeacher: boolean }> {
  const v = p.values;
  // Before anything is written: a refusal here is tried again with a later first day.
  if (!p.mayAdd && v.staffId && !(await teachesPart(tx, { offeringId: v.offeringId, staffId: v.staffId, slotTypeCode: v.slotType ?? null }))) {
    throw new SlotEditError(NOT_ITS_TEACHER);
  }
  const { clashes } = await checkTimetableSlotClashes(
    {
      offeringId: v.offeringId,
      batchId: p.batchId,
      sectionId: v.sectionId ?? null,
      staffId: v.staffId ?? null,
      dayOfWeek: v.dayOfWeek,
      startTime: v.startTime,
      endTime: v.endTime,
      validFrom: v.validFrom ?? null,
      validTo: v.validTo ?? null,
    },
    tx,
  );
  if (clashes.length > 0) throw new SlotEditError(clashes.map((c) => c.message).join(" | "));
  const [res] = await tx.insert(timetableSlot).values({ ...v, isActive: 1, createdBy: p.userId });
  await recordAudit(
    {
      userId: p.userId,
      action: "timetable_slot.create",
      entityName: "timetable_slot",
      entityId: Number(res.insertId),
      newValue: { batchId: p.batchId, ...v },
    },
    tx,
  );
  return {
    newTeacher: await ensureTeachesSubject(tx, {
      offeringId: v.offeringId,
      staffId: v.staffId ?? null,
      slotTypeCode: v.slotType ?? null,
      userId: p.userId,
      mayAdd: p.mayAdd,
    }),
  };
}

/**
 * Adds a weekly class to the year. Without a first day it belongs to the whole
 * year; where an earlier class of the year stood in that place, it starts today
 * or, when that one was still held today, tomorrow.
 */
async function insertWeekly(tx: Tx, p: Parameters<typeof insertClass>[1] & { yearStart: string | null; today: string }) {
  const begun = !p.yearStart || p.yearStart <= p.today;
  const starts = p.values.validFrom || !begun ? [p.values.validFrom ?? null] : [null, p.today, addDaysIso(p.today, 1)];
  for (const [i, validFrom] of starts.entries()) {
    try {
      return await insertClass(tx, { ...p, values: { ...p.values, validFrom } });
    } catch (e) {
      if (!(e instanceof SlotEditError) || i === starts.length - 1) throw e;
    }
  }
  throw new SlotEditError("This class could not be added.");
}

type Touched = { batchId: number; ayId: number; batchName: string; sectionId: number | null; staffId: number | null };

/** Teachers and students hear once that their week changed, however many classes did. */
async function tellTimetable(touched: readonly Touched[], actorId: number) {
  const batches = [...new Map(touched.map((x) => [`${x.batchId}:${x.ayId}`, x])).values()];
  const staffIds = [...new Set(touched.flatMap((x) => (x.staffId ? [x.staffId] : [])))];
  const teachers =
    staffIds.length > 0
      ? await db.select({ staffId: staff.staffId, userId: staff.userId }).from(staff).where(inArray(staff.staffId, staffIds))
      : [];
  for (const t of teachers) {
    if (!t.userId || t.userId === actorId) continue;
    const names = [...new Set(touched.filter((x) => x.staffId === t.staffId).map((x) => x.batchName))];
    await sendUpdateOnce([t.userId], {
      kind: "timetable.changed",
      title: "Your weekly classes changed",
      body: names.join(", "),
      link: `${HOME}?view=teacher&staffId=${t.staffId}`,
    });
  }
  for (const b of batches) {
    const mine = touched.filter((x) => x.batchId === b.batchId && x.ayId === b.ayId);
    const sections = mine.some((x) => x.sectionId === null) ? [null] : [...new Set(mine.map((x) => x.sectionId))];
    const students = await Promise.all(
      sections.map((sectionId) => listClassStudentUsers({ batchId: b.batchId, ayId: b.ayId, sectionId })),
    );
    await sendUpdateOnce(students.flat(), {
      kind: "timetable.changed",
      title: "Your timetable has changed",
      body: b.batchName,
      link: "/academics/student-timetable",
    });
  }
}

/** Cover for the classes teachers miss through leave already approved, hospital duty or exam duty. */
async function lookForCover(staffIds: Iterable<number | null>, userId: number) {
  const today = todayKolkataIso();
  for (const staffId of new Set(staffIds)) {
    if (!staffId) continue;
    await syncOpenSubstitutionsForStaffLeave({
      staffId,
      fromDate: today,
      toDate: addDaysIso(today, COVER_DAYS),
      actorUserId: userId,
    });
  }
  await followDuties(userId);
}

/** Adds a weekly class, or changes one (`slotId`). */
export async function saveClass(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope, notYours } = await requireBatchTask(TIMETABLE_TASK);
  const slotId = idOf(formData, "slotId");
  const [current] = slotId
    ? await db.select().from(timetableSlot).where(eq(timetableSlot.slotId, slotId)).limit(1)
    : [undefined];
  if (slotId && !current) return { error: "Class not found." };
  const offering = await findOffering(current?.offeringId ?? idOf(formData, "offeringId"));
  if (!offering) return { error: "Choose a subject." };
  if (!batchInScope(scope, offering.batchId)) return { error: notYours };
  const read = await readClass((n) => text(formData, n), offering);
  if ("error" in read) return { error: read.error as string };
  const dayOfWeek = Number(text(formData, "dayOfWeek"));
  if (!Number.isInteger(dayOfWeek) || dayOfWeek < 1 || dayOfWeek > 7) return { error: "Choose a day." };
  const from = readDate(formData, "from", offering);
  if ("error" in from) return from;
  const until = readDate(formData, "until", offering);
  if ("error" in until) return until;
  if (from.date && until.date && until.date < from.date) return { error: "The last day is before the first day." };
  if (current && isExtraClass(current)) return { error: "Cancel this extra class and add it again." };

  // Another subject, of the same batch and year only.
  const asked = idOf(formData, "offeringId");
  const target = current && asked && asked !== current.offeringId ? await findOffering(asked) : offering;
  if (!target || target.isActive !== 1 || target.batchId !== offering.batchId || target.ayId !== offering.ayId) {
    return { error: "Choose a subject of this batch." };
  }

  const mayAdd = choosesTeachers(session, scope);
  const { startTime, endTime } = read.values;
  const moved =
    !current ||
    current.dayOfWeek !== dayOfWeek ||
    normalizeMysqlTime(current.startTime) !== startTime ||
    normalizeMysqlTime(current.endTime) !== endTime;
  const pause = moved ? breakInTheWay(await getBreaks(offering.batchId, offering.ayId), { dayOfWeek, startTime, endTime }) : null;
  if (pause) return { error: `This runs into ${pause.name} (${pause.start}–${pause.end}).` };

  const today = todayKolkataIso();
  const what = `${weekdayLabel(dayOfWeek)} ${formatTimeShort(startTime)}`;
  let message: string;
  try {
    if (current) {
      const res = await withTransaction(async (tx) => {
        await lockTimetable(tx);
        const changed = await changeClass(tx, {
          slotId: current.slotId,
          batchId: offering.batchId,
          change: { ...read.values, dayOfWeek, validTo: until.date },
          from: from.date,
          slotTypeCode: read.typeCode,
          offeringId: target.offeringId,
          today,
          userId: session.userId,
        });
        const newTeacher = await ensureTeachesSubject(tx, {
          offeringId: target.offeringId,
          staffId: read.values.staffId,
          slotTypeCode: read.typeCode,
          userId: session.userId,
          // A class that keeps its teacher may be moved by anybody who makes the timetable.
          mayAdd: mayAdd || (current.staffId === read.values.staffId && target.offeringId === offering.offeringId),
        });
        return { ...changed, newTeacher };
      });
      await tellCoversCancelled(res.covers, "The class changed on the timetable");
      // Days called off are on again when the class itself stays where it was.
      if (
        current.dayOfWeek === dayOfWeek &&
        normalizeMysqlTime(current.startTime) === read.values.startTime &&
        target.offeringId === offering.offeringId
      ) {
        await tellClassesHeld(res.covers);
      }
      message = `${target.title}, ${what} saved.${
        res.mode === "split" && res.validFrom ? ` The change starts on ${formatIndiaDate(res.validFrom)}.` : ""
      }${res.newTeacher ? NEW_TEACHER : ""}`;
    } else {
      const res = await withTransaction(async (tx) => {
        await lockTimetable(tx);
        return insertWeekly(tx, {
          yearStart: offering.ayStart,
          today,
          batchId: offering.batchId,
          values: {
            ...read.values,
            offeringId: offering.offeringId,
            slotType: read.typeCode,
            dayOfWeek,
            validFrom: from.date,
            validTo: until.date,
          },
          userId: session.userId,
          mayAdd,
        });
      });
      message = `${offering.title} added on ${what}.${res.newTeacher ? NEW_TEACHER : ""}`;
    }
  } catch (e) {
    if (e instanceof SlotEditError) return { error: e.message };
    throw e;
  }
  await lookForCover([read.values.staffId], session.userId);
  const place = { batchId: offering.batchId, ayId: offering.ayId, batchName: offering.batchName };
  await tellTimetable(
    [
      { ...place, sectionId: read.values.sectionId, staffId: read.values.staffId },
      ...(current ? [{ ...place, sectionId: current.sectionId, staffId: current.staffId }] : []),
    ],
    session.userId,
  );
  refresh();
  done(formData, message);
}

/** Students of the class and its teacher hear about an extra class. */
async function tellExtraClass(p: {
  offering: Offering;
  sectionId: number | null;
  staffId: number | null;
  date: string;
  time: string;
  cancelled: boolean;
  actorId: number;
}) {
  const [students, [teacher]] = await Promise.all([
    listClassStudentUsers({ batchId: p.offering.batchId, ayId: p.offering.ayId, sectionId: p.sectionId }),
    p.staffId
      ? db.select({ userId: staff.userId }).from(staff).where(eq(staff.staffId, p.staffId)).limit(1)
      : Promise.resolve([]),
  ]);
  const update = {
    kind: p.cancelled ? "class.cancelled" : "class.extra",
    title: `${p.cancelled ? "Extra class cancelled" : "Extra class"}: ${p.offering.title}`,
    body: `${weekdayLabel(getIsoDayOfWeek(p.date))}, ${formatIndiaDate(p.date)} at ${p.time}`,
  };
  await sendUpdate(students, { ...update, link: `/academics/student-timetable?date=${p.date}` });
  if (teacher && teacher.userId !== p.actorId) {
    await sendUpdate([teacher.userId], {
      ...update,
      body: `${update.body}, ${p.offering.batchName}`,
      link: `/academics/my-classes?date=${p.date}`,
    });
  }
}

/** One class on one date, outside the normal week. */
export async function addExtraClass(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope, notYours } = await requireBatchTask(TIMETABLE_TASK);
  const offering = await findOffering(idOf(formData, "offeringId"));
  if (!offering) return { error: "Choose a subject." };
  if (!batchInScope(scope, offering.batchId)) return { error: notYours };
  const read = await readClass((n) => text(formData, n), offering);
  if ("error" in read) return { error: read.error as string };
  const on = readDate(formData, "date", offering);
  if ("error" in on) return on;
  const date = on.date;
  if (!date) return { error: "Choose the date." };
  if (date < todayKolkataIso()) return { error: "Choose today or a later day." };
  const off = await whyNoClasses(date, offering.batchId);
  if (off) return { error: `${formatIndiaDate(date)} has no classes: ${off}.` };
  const { staffId, sectionId, startTime, endTime } = read.values;
  const { papers } = await loadClassStops({ from: date, to: date, batchIds: [offering.batchId] });
  const paper = paperDuring(papers, date, { batchId: offering.batchId, startTime, endTime });
  if (paper) return { error: `${offering.batchName} writes an exam then: ${paperText(paper)}.` };
  if (staffId) {
    const day = (await loadCoverDays([date])).get(date);
    if (day?.exams.some((x) => x.staffId === staffId && timesOverlap(x.startTime, x.endTime, startTime, endTime))) {
      return { error: "This teacher is on exam duty then. Choose another teacher or time." };
    }
    const [leaves, split] = await Promise.all([getApprovedLeaveRanges(staffId, date, date), getHalfDaySplitTime()]);
    if (leaves.some((l) => leaveCoversClass(l, startTime, endTime, split))) {
      return { error: "This teacher is on leave then. Choose another teacher or day." };
    }
  }

  let newTeacher: boolean;
  try {
    ({ newTeacher } = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      return insertClass(tx, {
        batchId: offering.batchId,
        values: {
          ...read.values,
          offeringId: offering.offeringId,
          slotType: read.typeCode,
          dayOfWeek: getIsoDayOfWeek(date),
          validFrom: date,
          validTo: date,
        },
        userId: session.userId,
        mayAdd: choosesTeachers(session, scope),
      });
    }));
  } catch (e) {
    if (e instanceof SlotEditError) return { error: e.message };
    throw e;
  }
  await tellExtraClass({
    offering,
    sectionId,
    staffId,
    date,
    time: formatTimeShort(startTime),
    cancelled: false,
    actorId: session.userId,
  });
  const duty = await hospitalDutyOn(offering.batchId, sectionId, date);
  refresh();
  done(
    formData,
    `Extra class of ${offering.title} added on ${formatIndiaDate(date)}. Its students and teacher are told.${
      newTeacher ? NEW_TEACHER : ""
    }${duty.length > 0 ? ` Some students are on hospital duty that day (${duty.join(", ")}).` : ""}`,
  );
}

/** Takes a class off the timetable, or cancels an extra class. */
export async function removeTimetableClass(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope, notYours } = await requireBatchTask(TIMETABLE_TASK);
  const slotId = idOf(formData, "slotId");
  const [slot] = slotId
    ? await db.select().from(timetableSlot).where(eq(timetableSlot.slotId, slotId)).limit(1)
    : [undefined];
  const offering = await findOffering(slot?.offeringId ?? null);
  if (!slot || !offering) return { error: "Class not found." };
  if (!batchInScope(scope, offering.batchId)) return { error: notYours };
  const today = todayKolkataIso();
  if (offering.ayEnd && offering.ayEnd < today) {
    return { error: `${offering.ayLabel} is over; its timetable stays as it was.` };
  }
  const extra = isExtraClass(slot);
  try {
    const res = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      if (extra && slot.validFrom && slot.validFrom < today) throw new SlotEditError("That day is over.");
      const removed = await removeClass(tx, { slotId: slot.slotId, today, userId: session.userId });
      if (extra && removed.lastHeld) throw new SlotEditError("Its attendance is already taken, so it can't be cancelled.");
      return removed;
    });
    await tellCoversCancelled(res.covers, "The class was taken off the timetable");
  } catch (e) {
    if (e instanceof SlotEditError) return { error: e.message };
    throw e;
  }
  if (extra && slot.validFrom) {
    await tellExtraClass({
      offering,
      sectionId: slot.sectionId,
      staffId: slot.staffId,
      date: slot.validFrom,
      time: formatTimeShort(slot.startTime),
      cancelled: true,
      actorId: session.userId,
    });
  } else {
    await tellTimetable([{ ...offering, sectionId: slot.sectionId, staffId: slot.staffId }], session.userId);
  }
  refresh();
  done(
    formData,
    extra && slot.validFrom
      ? `Extra class of ${offering.title} on ${formatIndiaDate(slot.validFrom)} cancelled. Its students and teacher are told.`
      : `${offering.title}, ${weekdayLabel(slot.dayOfWeek)} ${formatTimeShort(slot.startTime)} taken off the timetable.`,
  );
}

/**
 * Copies a batch's weekly classes to another batch in the same year of study
 * (this year or a later one), or one section's classes to another section.
 */
export async function copyTimetable(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope, notYours } = await requireBatchTask(TIMETABLE_TASK);
  const today = todayKolkataIso();
  const fromBatchId = idOf(formData, "batchId");
  const fromAyId = idOf(formData, "ayId");
  const fromSectionId = idOf(formData, "sectionId");
  const [toBatchId, toAyId, toSectionId] = text(formData, "to").split(":").map((x) => Number(x) || null);
  const withTeachers = text(formData, "teachers") === "1";
  if (!fromBatchId || !fromAyId || !toBatchId || !toAyId) return { error: "Choose where to copy it." };
  if (!batchInScope(scope, toBatchId)) return { error: notYours };

  const years = await db.select().from(academicYear);
  const fromAy = years.find((y) => y.ayId === fromAyId);
  const toAy = years.find((y) => y.ayId === toAyId);
  if (!fromAy || !toAy) return { error: "Choose where to copy it." };
  if (toAy.endDate && toAy.endDate < today) return { error: `${toAy.label} is over.` };
  const [fromBatches, toBatches] = await Promise.all([listSubjectBatches(fromAy), listSubjectBatches(toAy)]);
  const source = fromBatches.find((b) => b.batchId === fromBatchId);
  const target = toBatches.find((b) => b.batchId === toBatchId);
  if (!source || !target || source.programmeId !== target.programmeId || source.yearNo !== target.yearNo) {
    return { error: "Choose a batch of the same programme and year of study." };
  }
  const sections = await db.select().from(section).where(eq(section.isActive, 1));
  const toSection = toSectionId ? sections.find((s) => s.sectionId === toSectionId) : null;
  if (toSectionId ? toSection?.batchId !== toBatchId || !fromSectionId || fromSectionId === toSectionId : fromBatchId === toBatchId) {
    return { error: "Choose another batch or section." };
  }

  // For a later year: the timetable as the source year ends; else what runs now or is coming.
  const day = toAyId === fromAyId ? dayInYear(today, fromAy) : (fromAy.endDate ?? today);
  const classes = (await listTimetable(fromAyId)).filter(
    (c) =>
      c.batchId === fromBatchId &&
      !isExtraClass(c) &&
      classState(c, fromAy, day) !== "over" &&
      (!toSectionId || c.sectionId === fromSectionId),
  );
  if (classes.length === 0) return { error: "There are no classes to copy." };

  await syncSubjects(toAy, session.userId, today);
  const [fromSubjects, toSubjects] = await Promise.all(
    [
      [fromBatchId, fromAyId],
      [toBatchId, toAyId],
    ].map(([batchId, ayId]) =>
      db
        .select({ offeringId: courseOffering.offeringId, courseId: curriculumCourse.courseId })
        .from(courseOffering)
        .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
        .where(and(eq(courseOffering.batchId, batchId), eq(courseOffering.ayId, ayId), eq(courseOffering.isActive, 1))),
    ),
  );
  const offeringFor = (offeringId: number) => {
    const courseId = fromSubjects.find((x) => x.offeringId === offeringId)?.courseId;
    return toSubjects.find((x) => x.courseId === courseId)?.offeringId ?? null;
  };
  const sectionFor = (c: (typeof classes)[number]): number | null | undefined => {
    if (toSectionId) return toSectionId;
    if (c.sectionId === null) return null;
    return sections.find((s) => s.batchId === toBatchId && s.name === c.sectionName)?.sectionId;
  };

  // A batch without breaks of its own takes them along.
  const [fromBreaks, ownBreaks] = toSectionId
    ? [[], await getBreaks(toBatchId, toAyId)]
    : await Promise.all([getBreaks(fromBatchId, fromAyId), getBreaks(toBatchId, toAyId)]);
  const missing = new Set<string>();
  const noSection = new Set<string>();
  const mayAdd = choosesTeachers(session, scope);
  let copied = 0;
  let taken = 0;
  let withoutTeacher = 0;
  const touched: Touched[] = [];
  await withTransaction(async (tx) => {
    await lockTimetable(tx);
    for (const c of classes) {
      const offeringId = offeringFor(c.offeringId);
      const sectionId = sectionFor(c);
      if (!offeringId) {
        missing.add(c.title);
        continue;
      }
      if (sectionId === undefined) {
        noSection.add(c.sectionName ?? "");
        continue;
      }
      if (breakInTheWay(ownBreaks, c)) {
        taken += 1;
        continue;
      }
      try {
        let staffId = withTeachers && !c.staffLeft ? c.staffId : null;
        if (staffId && !mayAdd && !(await teachesPart(tx, { offeringId, staffId, slotTypeCode: c.slotType }))) {
          staffId = null;
          withoutTeacher += 1;
        }
        await insertWeekly(tx, {
          yearStart: toAy.startDate,
          today,
          batchId: toBatchId,
          values: {
            offeringId,
            sectionId,
            staffId,
            dayOfWeek: c.dayOfWeek,
            startTime: c.startTime,
            endTime: c.endTime,
            slotType: c.slotType,
            slotTypeId: c.slotTypeId,
            validFrom: toAyId === fromAyId ? c.validFrom : null,
            validTo: toAyId === fromAyId ? c.validTo : null,
          },
          userId: session.userId,
          mayAdd,
        });
        copied += 1;
        touched.push({ batchId: toBatchId, ayId: toAyId, batchName: target.name, sectionId, staffId });
      } catch (e) {
        if (!(e instanceof SlotEditError)) throw e;
        taken += 1;
      }
    }
    if (copied > 0 && ownBreaks.length === 0 && fromBreaks.length > 0) {
      await saveBreaks(tx, { batchId: toBatchId, ayId: toAyId, breaks: fromBreaks, userId: session.userId });
    }
  });
  const left: string[] = [];
  if (taken > 0) left.push(`${plural(taken, "class", "classes")} not copied: the time or the teacher is taken, or there is a break.`);
  if (withoutTeacher > 0) left.push(`${plural(withoutTeacher, "class has", "classes have")} no teacher yet: the Principal chooses the teachers.`);
  if (missing.size > 0) left.push(`Not copied, the subject isn't taught there: ${[...missing].join(", ")}.`);
  if (noSection.size > 0) left.push(`Not copied, no such section there: ${[...noSection].join(", ")}.`);
  if (copied === 0) return { error: left.join(" ") };
  await tellTimetable(touched, session.userId);
  await lookForCover(touched.map((x) => x.staffId), session.userId);
  refresh();
  done(formData, `${plural(copied, "class", "classes")} copied to ${target.name}, ${toAy.label}. ${left.join(" ")}`.trim());
}

const MEANWHILE = "The timetable was changed meanwhile. Reload the page.";
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A batch's whole week as edited day by day: classes, breaks and class lengths, saved together or not at all. */
export async function saveWeek(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope, notYours } = await requireBatchTask(TIMETABLE_TASK);
  const { userId } = session;
  const batchId = idOf(formData, "batchId");
  const ayId = idOf(formData, "ayId");
  let plan: { stamp?: unknown; lengths?: unknown; breaks?: unknown; rows?: unknown } | null = null;
  try {
    plan = JSON.parse(text(formData, "plan"));
  } catch {
    // Reported below.
  }
  const ay = (await listYearSpans()).find((y) => y.ayId === ayId);
  if (!batchId || !ay || !Array.isArray(plan?.rows) || plan.rows.length > 200) return { error: "Reload the page and try again." };
  if (!batchInScope(scope, batchId)) return { error: notYours };
  const today = todayKolkataIso();
  if (ay.endDate && ay.endDate < today) return { error: `${ay.label} is over; its timetable stays as it was.` };
  const batches = await listSubjectBatches(ay);
  const target = batches.find((b) => b.batchId === batchId);
  if (!target) return { error: "Reload the page and try again." };
  const checked = checkBreaks(plan.breaks);
  if ("error" in checked) return checked;
  const { breaks } = checked;

  const [types, sections, lengthsBefore] = await Promise.all([
    getMaster("slot_type", { includeInactive: true }),
    db.select({ sectionId: section.sectionId, name: section.name }).from(section).where(eq(section.batchId, batchId)),
    getClassLengths(target.programmeId),
  ]);
  const load = async (exec?: Tx) => {
    const [classes, had] = await Promise.all([listTimetable(ay.ayId, exec), getBreaks(batchId, ay.ayId)]);
    return { classes, breaks: had, rows: toDayRows({ classes, breaks: had, batchId, ay, types, today }) };
  };
  const now = await load();
  const stamp = weekStamp(now.rows);
  if (stamp !== plan.stamp) return { error: MEANWHILE };

  const rows = (plan.rows as Array<Partial<Record<keyof DayRow, unknown>> | null>).map((x, i) => {
    const slotId = asId(x?.slotId);
    const before = now.rows.find((y) => slotId !== null && y.slotId === slotId);
    return emptyRow(`r${i}`, Number(x?.day), {
      slotId,
      offeringId: asId(x?.offeringId),
      typeId: asId(x?.typeId),
      staffId: asId(x?.staffId),
      sectionId: asId(x?.sectionId),
      start: String(x?.start ?? ""),
      end: String(x?.end ?? ""),
      validFrom: before?.validFrom ?? null,
      validTo: before?.validTo ?? null,
    });
  });
  const changes = weekChanges(now.rows, rows);
  const known = rows.flatMap((x) => (x.slotId === null ? [] : [x.slotId]));
  if (!changes || new Set(known).size !== known.length) return { error: MEANWHILE };
  const { removed, changed, added } = changes;
  const lengths = readLengths(plan.lengths);
  const newLengths = !sameJson(Object.entries(lengths).sort(), Object.entries(lengthsBefore).sort());
  const newBreaks = !sameJson(breaks, now.breaks);
  if (removed.length + changed.length + added.length === 0 && !newLengths && !newBreaks) return { error: "Nothing was changed." };

  // Each class by itself, then all of them beside each other.
  const offerings = new Map<number, Offering>();
  const ready = new Map<string, { offering: Offering; values: NewClass; what: string }>();
  for (const x of [...changed.map((y) => y.to), ...added]) {
    const day = weekdayLabel(x.day);
    if (!Number.isInteger(x.day) || x.day < 1 || x.day > 7) return { error: "Choose a day." };
    const offering = (x.offeringId && offerings.get(x.offeringId)) || (await findOffering(x.offeringId));
    if (!offering || offering.batchId !== batchId || offering.ayId !== ay.ayId) return { error: `${day}: choose subjects of this batch.` };
    offerings.set(offering.offeringId, offering);
    const what = `${day} ${x.start}, ${offering.title}`;
    const values: Record<string, unknown> = { startTime: x.start, endTime: x.end, slotTypeId: x.typeId, staffId: x.staffId, sectionId: x.sectionId };
    const read = await readClass((name) => String(values[name] ?? ""), offering);
    if ("error" in read) return { error: `${what}: ${read.error}` };
    ready.set(x.key, {
      offering,
      what,
      values: {
        ...read.values,
        offeringId: offering.offeringId,
        slotType: read.typeCode,
        dayOfWeek: x.day,
        validFrom: x.validFrom,
        validTo: x.validTo,
      },
    });
  }
  const breakRows = breaks.map((b, i) => emptyRow(`k${i}`, b.day, { isBreak: true, name: b.name, start: b.start, end: b.end }));
  const isNewBreak = (b: Break) => !now.breaks.some((k) => sameJson([k.day, k.start, k.end], [b.day, b.start, b.end]));
  const teacherIds = [...new Set(rows.flatMap((x) => x.staffId ?? []))];
  const teachers =
    teacherIds.length > 0
      ? await db.select({ staffId: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, teacherIds))
      : [];
  const [problem] = weekProblems({
    rows: [...rows, ...breakRows],
    isChanged: (x) => (x.isBreak ? isNewBreak(x) : ready.has(x.key)),
    others: otherClasses({ classes: now.classes, batchId, ay, batches, today }),
    names: {
      subject: (id) => now.classes.find((k) => k.offeringId === id)?.title ?? offerings.get(id ?? 0)?.title ?? "Another class",
      teacher: (id) => teachers.find((t) => t.staffId === id)?.name ?? "The teacher",
      section: (id) => sections.find((s) => s.sectionId === id)?.name ?? "",
    },
  });
  if (problem) {
    const at = [...rows, ...breakRows].find((x) => x.key === problem[0]);
    return { error: `${at ? `${weekdayLabel(at.day)} ${at.start}: ` : ""}${problem[1][0]}. Nothing was saved.` };
  }

  // Once attendance is taken today, today's classes keep their times and change from tomorrow.
  const weekday = getIsoDayOfWeek(today);
  const ofBatch = [...new Set(now.classes.filter((x) => x.batchId === batchId).map((x) => x.offeringId))];
  const [held] =
    ofBatch.length > 0
      ? await db
          .select({ id: attendanceSession.sessionId })
          .from(attendanceSession)
          .where(
            and(
              eq(attendanceSession.sessionDate, today),
              eq(attendanceSession.isActive, 1),
              inArray(attendanceSession.offeringId, ofBatch),
            ),
          )
          .limit(1)
      : [];
  const tomorrow = addDaysIso(today, 1);
  const waits = (from: DayRow, to: DayRow) =>
    !!held && [from.day, to.day].includes(weekday) && (from.validFrom ?? ay.startDate ?? "") <= today;

  const mayAdd = choosesTeachers(session, scope);
  let at = "";
  let newTeachers = 0;
  let fromTomorrow = false;
  let results;
  try {
    results = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      if (weekStamp((await load(tx)).rows) !== stamp) throw new SlotEditError(MEANWHILE);
      const gone: CancelledCover[] = [];
      const moved: CancelledCover[] = [];
      const stays: CancelledCover[] = [];
      for (const x of removed) gone.push(...(await removeClass(tx, { slotId: x.slotId as number, today, userId })).covers);
      const placed: Array<{ slotId: number; to: DayRow; mode: string; validFrom: string | null }> = [];
      const kept = new Set(changed.filter((x) => x.from.staffId === x.to.staffId && x.from.offeringId === x.to.offeringId).map((x) => x.to.key));
      for (const { from, to } of changed) {
        const { offering, values, what } = ready.get(to.key)!;
        at = `${what}: `;
        const res = await changeClass(tx, {
          slotId: from.slotId as number,
          batchId,
          change: {
            startTime: values.startTime,
            endTime: values.endTime,
            staffId: values.staffId,
            sectionId: values.sectionId,
            slotTypeId: values.slotTypeId,
            dayOfWeek: values.dayOfWeek,
          },
          from: waits(from, to) ? tomorrow : null,
          slotTypeCode: values.slotType ?? undefined,
          offeringId: offering.offeringId,
          today,
          userId,
          checkedLater: true,
        });
        (from.day === to.day && from.start === to.start && from.offeringId === to.offeringId ? stays : moved).push(...res.covers);
        placed.push({ slotId: res.newSlotId, to, mode: res.mode, validFrom: res.validFrom });
        if (res.validFrom === tomorrow) fromTomorrow = true;
      }
      // Looked at once all are in their new place, so that neighbours don't block each other.
      for (const x of placed) {
        const { values, what } = ready.get(x.to.key)!;
        at = `${what}: `;
        // A class without records begins today or tomorrow where one that has ended stood until now.
        const begun = (x.validFrom ?? ay.startDate ?? "") <= today;
        const starts = [x.validFrom, ...(x.mode === "in_place" && begun ? [today, tomorrow] : [])];
        for (const [i, validFrom] of starts.entries()) {
          const { clashes } = await checkTimetableSlotClashes(
            {
              slotId: x.slotId,
              offeringId: values.offeringId,
              batchId,
              sectionId: values.sectionId ?? null,
              staffId: values.staffId ?? null,
              dayOfWeek: values.dayOfWeek,
              startTime: values.startTime,
              endTime: values.endTime,
              validFrom,
              validTo: x.to.validTo,
            },
            tx,
          );
          if (clashes.length === 0) {
            if (i > 0 && validFrom) await beginOn(tx, { slotId: x.slotId, validFrom, userId });
            break;
          }
          if (i === starts.length - 1) throw new SlotEditError(clashes.map((k) => k.message).join(" | "));
        }
        const isNew = await ensureTeachesSubject(tx, {
          offeringId: values.offeringId,
          staffId: values.staffId ?? null,
          slotTypeCode: values.slotType ?? null,
          userId,
          mayAdd: mayAdd || kept.has(x.to.key),
        });
        if (isNew) newTeachers += 1;
      }
      for (const x of added) {
        const { values, what } = ready.get(x.key)!;
        at = `${what}: `;
        const res = await insertWeekly(tx, { batchId, values, userId, mayAdd, yearStart: ay.startDate, today });
        if (res.newTeacher) newTeachers += 1;
      }
      at = "";
      if (newBreaks) await saveBreaks(tx, { batchId, ayId: ay.ayId, breaks, userId });
      if (newLengths) await saveClassLengths(tx, { programmeId: target.programmeId, lengths, userId });
      return { gone, moved, stays };
    });
  } catch (e) {
    if (e instanceof SlotEditError) return { error: `${at}${e.message}${e.message === MEANWHILE ? "" : " Nothing was saved."}` };
    throw e;
  }
  await tellCoversCancelled(results.gone, "The class was taken off the timetable");
  await tellCoversCancelled([...results.moved, ...results.stays], "The class changed on the timetable");
  // Days called off are on again when the class itself stays where it was.
  await tellClassesHeld(results.stays);

  const place = { batchId, ayId: ay.ayId, batchName: target.name };
  await tellTimetable(
    [...removed, ...changed.flatMap((x) => [x.from, x.to]), ...added].map(({ sectionId, staffId }) => ({ ...place, sectionId, staffId })),
    userId,
  );
  await lookForCover([...changed.map((x) => x.to.staffId), ...added.map((x) => x.staffId)], userId);
  refresh();
  const parts = [
    added.length > 0 ? `${plural(added.length, "class", "classes")} added` : "",
    changed.length > 0 ? `${plural(changed.length, "class", "classes")} changed` : "",
    removed.length > 0 ? `${plural(removed.length, "class", "classes")} taken off` : "",
  ].filter(Boolean);
  done(
    formData,
    [
      parts.length > 0 ? `Timetable saved: ${parts.join(", ")}. Its teachers and students are told.` : "Timetable saved.",
      fromTomorrow ? "Today's classes stay as they were." : "",
      newTeachers > 0 ? "Teachers new to a subject were added to its teachers." : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
}
