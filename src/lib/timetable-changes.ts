/**
 * Changes to timetable classes that more than one page makes: editing a class,
 * handing it to another teacher, and keeping the subject's teachers in step.
 * All run inside the caller's transaction, after `lockTimetable`.
 */
import { and, eq, gte, lt, max } from "drizzle-orm";

import type { Tx } from "@/db";
import { academicYear, attendanceSession, courseOffering, offeringFaculty, substitution, timetableSlot } from "@/db/schema";
import { cancelCoversOfClasses, type CancelledCover } from "@/lib/academic-calendar";
import { checkTimetableSlotClashes } from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { getMaster } from "@/lib/masters";
import { joinRoles, roleForClass, rolesOf } from "@/lib/subject-rules";
import { addDaysIso, formatTimeShort, lastDayWhenRemoved, planSlotEdit, weekdayLabel, type SlotShape } from "@/lib/timetable-rules";

export class SlotEditError extends Error {}

export const NOT_ITS_TEACHER = "This teacher isn't assigned to the subject. The Principal chooses the teachers.";

type Slot = typeof timetableSlot.$inferSelect;

const shapeOf = (s: Slot): SlotShape => ({
  sectionId: s.sectionId,
  staffId: s.staffId,
  dayOfWeek: s.dayOfWeek,
  startTime: s.startTime,
  endTime: s.endTime,
  slotTypeId: s.slotTypeId,
  validFrom: s.validFrom,
  validTo: s.validTo,
});

/**
 * Changes one class. A class with past records keeps its history: the change
 * starts on a new row and the old row ends the day before (see `planSlotEdit`).
 * Covers to come move along when the teacher and time are the same, and are
 * cancelled otherwise. `teacherOnly`: only the teacher changes, so only that
 * teacher's other classes can be in the way.
 */
export async function changeClass(
  tx: Tx,
  p: {
    slotId: number;
    batchId: number;
    change: Partial<Omit<SlotShape, "validFrom">>;
    /** When the change starts, if not now. For a class that has not begun: its first day. */
    from?: string | null;
    slotTypeCode?: string;
    today: string;
    userId: number;
    teacherOnly?: boolean;
    /** Another subject of the same batch and year. */
    offeringId?: number;
    /** One of several classes changed together: the caller looks for clashes once all are in place. */
    checkedLater?: boolean;
  },
): Promise<{ mode: "in_place" | "split"; coversStale: boolean; newSlotId: number; validFrom: string | null; covers: CancelledCover[] }> {
  const [cur] = await tx.select().from(timetableSlot).where(eq(timetableSlot.slotId, p.slotId)).for("update");
  if (!cur || cur.isActive !== 1) throw new SlotEditError("This class was changed meanwhile. Reload the page.");
  const before = shapeOf(cur);
  const after = { ...before, ...p.change };
  const offeringId = p.offeringId ?? cur.offeringId;

  const { hasHistory, lastHeld } = await classHistory(tx, p.slotId, p.today);
  const [year] = await tx
    .select({ start: academicYear.startDate })
    .from(courseOffering)
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .where(eq(courseOffering.offeringId, cur.offeringId))
    .limit(1);
  const plan = planSlotEdit({
    before,
    after,
    hasHistory,
    lastHeld,
    today: p.today,
    from: p.from,
    yearStart: year?.start,
    otherSubject: offeringId !== cur.offeringId,
  });
  if ("error" in plan) throw new SlotEditError(plan.error);
  const { coversStale } = plan;

  const { clashes } = p.checkedLater
    ? { clashes: [] }
    : await checkTimetableSlotClashes(
        {
          slotId: p.slotId,
          offeringId,
          batchId: p.batchId,
          ...after,
          validFrom: plan.validFrom,
          validTo: plan.validTo,
        },
        tx,
      );
  const inTheWay = p.teacherOnly ? clashes.filter((c) => c.kind === "faculty") : clashes;
  if (inTheWay.length > 0) {
    const text = inTheWay.map((c) => c.message).join(" | ");
    // Someone handing over several classes needs to know which one is meant.
    throw new SlotEditError(p.teacherOnly ? `${weekdayLabel(after.dayOfWeek)} ${formatTimeShort(after.startTime)}: ${text}` : text);
  }

  const values = {
    ...after,
    offeringId,
    slotType: p.slotTypeCode ?? cur.slotType,
    validFrom: plan.validFrom,
    validTo: plan.validTo,
  };
  let newSlotId = p.slotId;
  let coversMoved = 0;
  let covers: CancelledCover[] = [];
  if (plan.mode === "in_place") {
    await tx.update(timetableSlot).set(values).where(eq(timetableSlot.slotId, p.slotId));
    if (coversStale) covers = await cancelCoversOfClasses(tx, [p.slotId], p.today);
  } else {
    await tx.update(timetableSlot).set({ validTo: plan.oldValidTo }).where(eq(timetableSlot.slotId, p.slotId));
    const [ins] = await tx
      .insert(timetableSlot)
      .values({ ...values, isActive: 1, createdBy: p.userId });
    newSlotId = Number(ins.insertId);
    const startsOn = plan.validFrom ?? p.today;
    if (coversStale) covers = await cancelCoversOfClasses(tx, [p.slotId], startsOn);
    else coversMoved = await moveCovers(tx, p.slotId, newSlotId, startsOn);
  }
  // Nothing to cover after a new last day.
  if (values.validTo && values.validTo !== cur.validTo) {
    const after = addDaysIso(values.validTo, 1);
    covers.push(...(await cancelCoversOfClasses(tx, [newSlotId], after > p.today ? after : p.today)));
  }

  await recordAudit(
    {
      userId: p.userId,
      action: "timetable_slot.update",
      entityName: "timetable_slot",
      entityId: p.slotId,
      oldValue: { ...before, offeringId: cur.offeringId },
      newValue: {
        ...values,
        mode: plan.mode,
        newSlotId,
        oldValidTo: plan.oldValidTo ?? null,
        coversMoved,
        coversCancelled: covers.length,
      },
    },
    tx,
  );
  return { mode: plan.mode, coversStale, newSlotId, validFrom: plan.validFrom, covers };
}

/** Lets a class without records begin on a later day, where one that has ended stood in its place. */
export async function beginOn(tx: Tx, p: { slotId: number; validFrom: string; userId: number }): Promise<void> {
  const [cur] = await tx.select({ validFrom: timetableSlot.validFrom }).from(timetableSlot).where(eq(timetableSlot.slotId, p.slotId));
  await tx.update(timetableSlot).set({ validFrom: p.validFrom }).where(eq(timetableSlot.slotId, p.slotId));
  await recordAudit(
    {
      userId: p.userId,
      action: "timetable_slot.update",
      entityName: "timetable_slot",
      entityId: p.slotId,
      oldValue: { validFrom: cur?.validFrom ?? null },
      newValue: { validFrom: p.validFrom },
    },
    tx,
  );
}

/** Whether records hang on a class, and the last day its attendance was taken. */
async function classHistory(tx: Tx, slotId: number, today: string): Promise<{ hasHistory: boolean; lastHeld: string | null }> {
  const [[held], [covered]] = await Promise.all([
    tx
      .select({ last: max(attendanceSession.sessionDate) })
      .from(attendanceSession)
      .where(and(eq(attendanceSession.slotId, slotId), eq(attendanceSession.isActive, 1))),
    tx
      .select({ id: substitution.subId })
      .from(substitution)
      .where(and(eq(substitution.slotId, slotId), lt(substitution.subDate, today)))
      .limit(1),
  ]);
  const lastHeld = held?.last ?? null;
  return { hasHistory: lastHeld !== null || covered !== undefined, lastHeld };
}

/** Takes a class off the timetable. One with past records ends instead, so they stay readable. */
export async function removeClass(
  tx: Tx,
  p: { slotId: number; today: string; userId: number },
): Promise<{ covers: CancelledCover[]; lastHeld: string | null }> {
  const [cur] = await tx.select().from(timetableSlot).where(eq(timetableSlot.slotId, p.slotId)).for("update");
  if (!cur || cur.isActive !== 1) throw new SlotEditError("This class is already gone. Reload the page.");
  const history = await classHistory(tx, p.slotId, p.today);
  const lastDay = lastDayWhenRemoved({ ...history, today: p.today });
  const covers = await cancelCoversOfClasses(tx, [p.slotId], lastDay ? addDaysIso(lastDay, 1) : p.today);
  await tx
    .update(timetableSlot)
    .set(lastDay ? { validTo: lastDay } : { isActive: 0 })
    .where(eq(timetableSlot.slotId, p.slotId));
  await recordAudit(
    {
      userId: p.userId,
      action: "timetable_slot.deactivate",
      entityName: "timetable_slot",
      entityId: p.slotId,
      oldValue: { isActive: 1, validTo: cur.validTo },
      newValue: { isActive: lastDay ? 1 : 0, validTo: lastDay ?? cur.validTo, coversCancelled: covers.length },
    },
    tx,
  );
  return { covers, lastHeld: history.lastHeld };
}

async function moveCovers(tx: Tx, from: number, to: number, startsOn: string): Promise<number> {
  const [moved] = await tx
    .update(substitution)
    .set({ slotId: to })
    .where(and(eq(substitution.slotId, from), gte(substitution.subDate, startsOn)));
  return moved.affectedRows;
}

/**
 * Whoever takes a class of a subject teaches that subject, so they can open
 * its materials, assignments and marks. Returns true when something was added.
 */
export async function ensureTeachesSubject(
  tx: Tx,
  p: {
    offeringId: number;
    staffId: number | null;
    slotTypeCode: string | null;
    userId: number;
    /** False for who makes the timetable but doesn't choose a subject's teachers. */
    mayAdd?: boolean;
  },
): Promise<boolean> {
  const part = roleForClass(p.slotTypeCode);
  if (p.staffId == null || !part) return false;
  const [row] = await tx
    .select()
    .from(offeringFaculty)
    .where(and(eq(offeringFaculty.offeringId, p.offeringId), eq(offeringFaculty.staffId, p.staffId)))
    .limit(1);
  const had = row?.isActive === 1 ? rolesOf(row.role) : [];
  if (had.includes(part)) return false;
  if (p.mayAdd === false) throw new SlotEditError(NOT_ITS_TEACHER);
  const master = await getMaster("offering_faculty_role", { includeInactive: true });
  const role = joinRoles([...had, part], master.map((m) => m.code));
  if (!role) return false;
  await saveTeacher(tx, { ...p, staffId: p.staffId, role, roleId: firstRoleId(role, master) });
  await recordAudit(
    {
      userId: p.userId,
      action: "offering_faculty.from_timetable",
      entityName: "offering_faculty",
      entityId: `${p.offeringId}:${p.staffId}`,
      oldValue: { role: had.join(",") || null },
      newValue: { offeringId: p.offeringId, staffId: p.staffId, role },
    },
    tx,
  );
  return true;
}

/** Whether somebody already teaches the part of a subject that a kind of class belongs to. */
export async function teachesPart(tx: Tx, p: { offeringId: number; staffId: number; slotTypeCode: string | null }): Promise<boolean> {
  const part = roleForClass(p.slotTypeCode);
  if (!part) return true;
  const [row] = await tx
    .select({ role: offeringFaculty.role })
    .from(offeringFaculty)
    .where(and(eq(offeringFaculty.offeringId, p.offeringId), eq(offeringFaculty.staffId, p.staffId), eq(offeringFaculty.isActive, 1)))
    .limit(1);
  return row ? rolesOf(row.role).includes(part) : false;
}

export function firstRoleId(role: string, master: ReadonlyArray<{ code: string; valueId: number }>): number | null {
  return master.find((m) => m.code === rolesOf(role)[0])?.valueId ?? null;
}

export async function saveTeacher(
  tx: Tx,
  p: { offeringId: number; staffId: number; role: string; roleId: number | null; userId: number },
): Promise<void> {
  await tx
    .insert(offeringFaculty)
    .values({ offeringId: p.offeringId, staffId: p.staffId, role: p.role, roleId: p.roleId, isActive: 1, createdBy: p.userId })
    .onDuplicateKeyUpdate({ set: { role: p.role, roleId: p.roleId, isActive: 1 } });
}
