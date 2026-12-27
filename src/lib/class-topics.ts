/** What was taught in each class: read and written with its attendance. Rules: `class-topic-rules.ts`. */
import { and, eq, inArray } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { attendanceSession, classLesson, classTopic, courseOffering, curriculumCourse, lessonPlan, syllabusUnit } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { plannedText, readTopic, type Taught, type TopicInput, type UnitChoice } from "@/lib/class-topic-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { listSyllabusUnits, unitNames } from "@/lib/syllabus-units";

type Exec = typeof db | Tx;

/** What was taught in these classes; null while migration 63 has not been run. */
export async function loadTopics(sessionIds: readonly number[], q: Exec = db): Promise<Map<number, Taught> | null> {
  try {
    const rows = await q
      .select({ sessionId: classTopic.sessionId, topic: classTopic.topic, unitId: classTopic.unitId })
      .from(classTopic)
      // Also asked without a class, to know whether topics can be written at all.
      .where(inArray(classTopic.sessionId, sessionIds.length > 0 ? [...sessionIds] : [0]));
    const [units, planned] = await Promise.all([
      unitNames(rows.flatMap((x) => x.unitId ?? []), q),
      loadPlanned(rows.map((x) => x.sessionId), q),
    ]);
    return new Map(
      rows.map((x) => [
        x.sessionId,
        { unit: units.get(x.unitId ?? 0) ?? null, topic: x.topic, planIds: planned.get(x.sessionId) ?? [] },
      ]),
    );
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** The topics of the lesson plan taught in each class; none while migration 65 has not been run. */
async function loadPlanned(sessionIds: readonly number[], q: Exec): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (sessionIds.length === 0) return out;
  try {
    const rows = await q
      .select({ sessionId: classLesson.sessionId, planId: classLesson.planId })
      .from(classLesson)
      .where(inArray(classLesson.sessionId, [...sessionIds]));
    for (const x of rows) out.set(x.sessionId, [...(out.get(x.sessionId) ?? []), x.planId]);
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
  return out;
}

/** The units of the syllabus of each subject; subjects without any are left out. */
export async function listUnits(offeringIds: readonly number[], q: Exec = db): Promise<Map<number, UnitChoice[]>> {
  const out = new Map<number, UnitChoice[]>();
  if (offeringIds.length === 0) return out;
  const subjects = await q
    .select({ offeringId: courseOffering.offeringId, courseId: curriculumCourse.courseId })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(inArray(courseOffering.offeringId, [...new Set(offeringIds)]));
  const { units } = await listSyllabusUnits(subjects.map((x) => x.courseId), {}, q);
  for (const { offeringId, courseId } of subjects) {
    const own = units.filter((u) => u.courseId === courseId);
    if (own.length > 0) out.set(offeringId, own.map(({ unitId, part, unitNo, title }) => ({ unitId, part, unitNo, title })));
  }
  return out;
}

/** The chosen topics as they are kept with the class, or why they can't be: each must be in the plan, or was linked before. */
async function readPlanned(tx: Tx, offeringId: number, planIds: readonly number[], before: readonly number[]) {
  const ids = [...new Set(planIds)];
  const rows = await tx
    .select({
      planId: lessonPlan.planId,
      topic: lessonPlan.topic,
      isActive: lessonPlan.isActive,
      unitId: lessonPlan.unitId,
      unitTitle: syllabusUnit.title,
    })
    .from(lessonPlan)
    .innerJoin(syllabusUnit, eq(lessonPlan.unitId, syllabusUnit.unitId))
    .where(and(inArray(lessonPlan.planId, ids), eq(lessonPlan.offeringId, offeringId)));
  const chosen = ids.flatMap((id) => rows.find((x) => x.planId === id && (x.isActive === 1 || before.includes(id))) ?? []);
  if (chosen.length !== ids.length) {
    return { ok: false as const, error: "This topic is not in the lesson plan any more. Open the page again." };
  }
  return { ok: true as const, ids, ...plannedText(chosen.map((x) => ({ ...x, topic: x.topic ?? x.unitTitle }))) };
}

/** Saves what was taught in a class that has attendance. The caller checks who may. */
export async function writeTopic(
  p: { sessionId: number; input: TopicInput; actorUserId: number },
  tx: Tx,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [cls] = await tx
    .select({ offeringId: attendanceSession.offeringId })
    .from(attendanceSession)
    .where(and(eq(attendanceSession.sessionId, p.sessionId), eq(attendanceSession.isActive, 1)))
    .for("update");
  if (!cls) return { ok: false, error: "The attendance of this class was removed." };
  const [units, [before], linked] = await Promise.all([
    listUnits([cls.offeringId], tx),
    tx
      .select({ unitId: classTopic.unitId, topic: classTopic.topic })
      .from(classTopic)
      .where(eq(classTopic.sessionId, p.sessionId)),
    loadPlanned([p.sessionId], tx),
  ]);
  const was = linked.get(p.sessionId) ?? [];
  const read: { ok: false; error: string } | { ok: true; unitId: number | null; topic: string | null; ids?: number[] } =
    p.input.planIds.length > 0
      ? await readPlanned(tx, cls.offeringId, p.input.planIds, was)
      : readTopic(p.input, units.get(cls.offeringId) ?? [], before?.unitId ?? null);
  if (!read.ok) return read;
  const now = { unitId: read.unitId, topic: read.topic };
  const planIds = read.ids ?? [];
  const sameLinks = was.length === planIds.length && was.every((id) => planIds.includes(id));
  if (before && sameLinks && (planIds.length > 0 || (before.unitId === now.unitId && before.topic === now.topic))) return { ok: true };
  await tx
    .insert(classTopic)
    .values({ sessionId: p.sessionId, ...now, writtenBy: p.actorUserId })
    .onDuplicateKeyUpdate({ set: { ...now, writtenBy: p.actorUserId } });
  if (!sameLinks) {
    // Only which topics this class taught; the old ones stay in the audit log.
    if (was.length > 0) await tx.delete(classLesson).where(eq(classLesson.sessionId, p.sessionId));
    if (planIds.length > 0) await tx.insert(classLesson).values(planIds.map((planId) => ({ sessionId: p.sessionId, planId })));
  }
  await recordAudit(
    {
      userId: p.actorUserId,
      action: "attendance.topic.save",
      entityName: "attendance_session",
      entityId: p.sessionId,
      oldValue: before ? { ...before, planIds: was } : null,
      newValue: { ...now, planIds },
    },
    tx,
  );
  return { ok: true };
}
