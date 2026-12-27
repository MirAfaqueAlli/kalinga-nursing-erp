"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { withTransaction, type Tx } from "@/db";
import { courseOffering, lessonPlan } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { nowIndia } from "@/lib/class-cover";
import { isPendingMigration } from "@/lib/db-errors";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { readRows, rowsKey, topicsFromSyllabus, type TopicRow } from "@/lib/lesson-plan-rules";
import {
  classMinutes,
  findPlanSubject,
  listPlanRows,
  listTaughtInClass,
  listUnitsOfOtherYears,
  mayPlan,
  PLANS_PATH,
  planPath,
  type PlanSubject,
} from "@/lib/lesson-plans";
import { listSyllabusUnits, PLANS_PENDING } from "@/lib/syllabus-units";

type Result = { error: string } | null;
/** Why nothing was saved, in words for the person. */
class Refused extends Error {}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const CHANGED = "Someone changed this plan meanwhile. Open the page again.";

function refresh() {
  revalidatePath(PLANS_PATH, "layout");
  for (const p of ["/academics", "/attendance/take", "/attendance/classes", "/attendance/taken"]) revalidatePath(p);
}

/** Checks who may change the plan of a subject and runs the change with the subject locked. */
async function changePlan(
  offeringId: number,
  change: (tx: Tx, x: PlanSubject, userId: number) => Promise<void>,
): Promise<Result> {
  const session = await requirePermission("assignments.lesson.edit");
  const x = await findPlanSubject(offeringId);
  if (!x) return { error: "This subject was not found." };
  if (!(await mayPlan(session, x))) {
    return {
      error:
        x.endDate && x.endDate < nowIndia().date
          ? `${x.ayLabel} is over; its plans stay as they were.`
          : "Only a teacher of this subject can change its plan.",
    };
  }
  try {
    await withTransaction(async (tx) => {
      await tx.select({ id: courseOffering.offeringId }).from(courseOffering).where(eq(courseOffering.offeringId, offeringId)).for("update");
      await change(tx, x, session.userId);
    });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    if (isPendingMigration(e)) return { error: PLANS_PENDING };
    throw e;
  }
  refresh();
  return null;
}

const idOf = (formData: FormData, name: string) => {
  const n = Number(formData.get(name));
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const withNotice = (path: string, notice: string, more: Record<string, string> = {}) =>
  `${path}?${new URLSearchParams({ ...more, notice })}`;

type NewRow = Omit<typeof lessonPlan.$inferInsert, "offeringId" | "createdBy">;

/** Adds the first topics of a plan; refuses when there are some already. */
async function addFirst(tx: Tx, x: PlanSubject, userId: number, rows: NewRow[], audit: { action: string; value: object }) {
  const there = await listPlanRows([x.offeringId], tx);
  if (there === null) throw new Refused(PLANS_PENDING);
  if ((there.get(x.offeringId)?.length ?? 0) > 0) throw new Refused("This subject has a plan already.");
  if (rows.length === 0) throw new Refused("There is nothing to plan: the units have no topics here.");
  await tx.insert(lessonPlan).values(rows.map((r) => ({ ...r, offeringId: x.offeringId, createdBy: userId })));
  await recordAudit(
    { userId, action: audit.action, entityName: "course_offering", entityId: x.offeringId, newValue: { ...audit.value, topics: rows.length } },
    tx,
  );
}

/** A first plan from the units of the syllabus, with as many classes as their hours need. */
export async function startPlan(_prev: Result, formData: FormData): Promise<Result> {
  const offeringId = idOf(formData, "offeringId");
  const chosen = new Set(formData.getAll("unitId").map(Number));
  if (formData.get("choose") && chosen.size === 0) return { error: "Tick the units taught in this year." };
  let topics = 0;
  const failed = await changePlan(offeringId, async (tx, x, userId) => {
    const [{ units }, elsewhere, minutes] = await Promise.all([
      listSyllabusUnits([x.courseId], {}, tx),
      listUnitsOfOtherYears(x, tx),
      classMinutes(x),
    ]);
    // Only for a subject of two years the units are chosen.
    const own = units.filter((u) => !elsewhere.has(u.unitId) && (chosen.size === 0 || chosen.has(u.unitId)));
    const rows = own.flatMap((u) => topicsFromSyllabus(u, minutes).map((t, i) => ({ unitId: u.unitId, ...t, sortOrder: i + 1 })));
    topics = rows.length;
    await addFirst(tx, x, userId, rows, { action: "lesson_plan.start", value: { units: own.length } });
  });
  if (failed) return failed;
  redirect(withNotice(planPath(offeringId), `Plan made with ${plural(topics, "topic")}. Change what you teach differently.`));
}

/** Takes over the plan of the same subject made for another batch, without its dates. */
export async function copyPlan(_prev: Result, formData: FormData): Promise<Result> {
  const offeringId = idOf(formData, "offeringId");
  const fromId = idOf(formData, "fromId");
  if (!fromId) return { error: "Choose the plan to copy." };
  let done = { topics: 0, left: 0 };
  const failed = await changePlan(offeringId, async (tx, x, userId) => {
    const from = await findPlanSubject(fromId, tx);
    if (!from || from.courseId !== x.courseId) throw new Refused("This plan is of another subject.");
    const [{ units }, rows] = await Promise.all([
      listSyllabusUnits([x.courseId], {}, tx),
      tx
        .select()
        .from(lessonPlan)
        .where(and(eq(lessonPlan.offeringId, fromId), eq(lessonPlan.isActive, 1)))
        .orderBy(lessonPlan.sortOrder, lessonPlan.planId),
    ]);
    const inUse = new Set(units.map((u) => u.unitId));
    const own = rows.filter((r) => inUse.has(r.unitId));
    done = { topics: own.length, left: rows.length - own.length };
    await addFirst(
      tx,
      x,
      userId,
      own.map((r) => ({
        unitId: r.unitId,
        topic: r.topic,
        kind: r.kind,
        classes: r.classes,
        sortOrder: r.sortOrder,
        objectives: r.objectives,
        method: r.method,
        aids: r.aids,
        evaluation: r.evaluation,
        books: r.books,
      })),
      { action: "lesson_plan.copy", value: { fromOfferingId: fromId } },
    );
  });
  if (failed) return failed;
  const left = done.left > 0 ? ` ${plural(done.left, "topic")} of units no longer in the syllabus ${done.left === 1 ? "was" : "were"} left out.` : "";
  redirect(withNotice(planPath(offeringId), `Plan copied with ${plural(done.topics, "topic")}.${left}`));
}

const unitTopics = z.object({
  offeringId: z.number().int().positive(),
  unitId: z.number().int().positive(),
  was: z.string().max(60000),
  rows: z
    .array(
      z.object({
        planId: z.number().int().positive().nullable(),
        topic: z.string().max(1000),
        kind: z.enum(["theory", "practical"]),
        classes: z.number(),
      }),
    )
    .max(200),
});

/** Saves all topics of a unit at once, in the order given. A topic taken out stays in the records. */
export async function saveUnitTopics(payload: z.infer<typeof unitTopics>): Promise<Result> {
  const parsed = unitTopics.safeParse(payload);
  if (!parsed.success) return { error: "Check the topics and try again." };
  const { offeringId, unitId, was } = parsed.data;
  const read = readRows(parsed.data.rows);
  if (!read.ok) return { error: read.error };

  const failed = await changePlan(offeringId, async (tx, x, userId) => {
    const all = await listPlanRows([offeringId], tx);
    if (all === null) throw new Refused(PLANS_PENDING);
    const { units } = await listSyllabusUnits([x.courseId], { includeInactive: true }, tx);
    const unit = units.find((u) => u.unitId === unitId);
    if (!unit) throw new Refused("This unit is not in the syllabus of the subject.");
    const before = (all.get(offeringId) ?? []).filter((r) => r.unitId === unitId);
    const asRow = ({ planId, topic, kind, classes }: TopicRow): TopicRow => ({ planId, topic, kind, classes });
    if (rowsKey(before.map(asRow)) !== was) throw new Refused(CHANGED);
    if (before.length === 0 && !unit.isActive) throw new Refused("This unit was switched off in the Curriculum.");
    const known = new Map(before.map((r) => [r.planId, r]));
    if (read.rows.some((r) => r.planId !== null && !known.has(r.planId))) throw new Refused(CHANGED);

    const kept = new Set(read.rows.map((r) => r.planId));
    const removed = before.filter((r) => !kept.has(r.planId));
    const taught = await listTaughtInClass(removed.map((r) => r.planId), tx);
    const stays = removed.find((r) => r.taughtBefore !== null || taught.has(r.planId));
    if (stays) throw new Refused(`“${stays.topic}” was taught already, so it stays in the plan.`);

    if (removed.length > 0) {
      await tx.update(lessonPlan).set({ isActive: 0 }).where(inArray(lessonPlan.planId, removed.map((r) => r.planId)));
    }
    for (const [i, r] of read.rows.entries()) {
      const values = { topic: r.topic, kind: r.kind, classes: r.classes, sortOrder: i + 1 };
      const old = r.planId === null ? null : known.get(r.planId)!;
      if (!old) await tx.insert(lessonPlan).values({ ...values, offeringId, unitId, createdBy: userId });
      else if (old.topic !== r.topic || old.kind !== r.kind || old.classes !== r.classes || old.sortOrder !== i + 1) {
        await tx.update(lessonPlan).set(values).where(eq(lessonPlan.planId, old.planId));
      }
    }
    await recordAudit(
      {
        userId,
        action: "lesson_plan.unit.save",
        entityName: "course_offering",
        entityId: offeringId,
        oldValue: { unitId, topics: before.map(asRow) },
        newValue: { unitId, topics: read.rows },
      },
      tx,
    );
  });
  if (failed) return failed;
  redirect(withNotice(planPath(offeringId), "Topics saved.", { unit: String(unitId) }));
}

const taughtBefore = z.object({
  offeringId: z.number().int().positive(),
  date: z.string(),
  mark: z.array(z.number().int().positive()).max(2000),
  undo: z.array(z.number().int().positive()).max(2000),
});

/** Topics taught in classes whose attendance is not in the ERP: marked with a day, or the mark taken back. */
export async function saveTaughtBefore(payload: z.infer<typeof taughtBefore>): Promise<Result> {
  const parsed = taughtBefore.safeParse(payload);
  if (!parsed.success) return { error: "Open the page again." };
  const { offeringId, date, mark, undo } = parsed.data;
  if (mark.length + undo.length === 0) return { error: "Nothing was changed." };
  const failed = await changePlan(offeringId, async (tx, x, userId) => {
    if (mark.length > 0) {
      const today = nowIndia().date;
      if (!isValidIsoDate(date)) throw new Refused("Choose the day up to which these topics were taught.");
      if (date > today) throw new Refused("The day cannot be after today.");
      if (x.startDate && date < x.startDate) throw new Refused(`${x.ayLabel} began on ${formatIndiaDate(x.startDate)}.`);
    }
    const all = (await listPlanRows([offeringId], tx))?.get(offeringId) ?? [];
    const known = new Map(all.map((r) => [r.planId, r]));
    if ([...mark, ...undo].some((id) => !known.has(id))) throw new Refused(CHANGED);
    const toMark = mark.filter((id) => known.get(id)!.taughtBefore === null);
    const toUndo = undo.filter((id) => known.get(id)!.taughtBefore !== null);
    if (toMark.length > 0) {
      await tx
        .update(lessonPlan)
        .set({ deliveredOn: date, status: "delivered" })
        .where(and(inArray(lessonPlan.planId, toMark), isNull(lessonPlan.deliveredOn)));
    }
    if (toUndo.length > 0) {
      await tx.update(lessonPlan).set({ deliveredOn: null, status: "planned" }).where(inArray(lessonPlan.planId, toUndo));
    }
    await recordAudit(
      {
        userId,
        action: "lesson_plan.taught_before",
        entityName: "course_offering",
        entityId: offeringId,
        oldValue: { undone: toUndo.map((id) => ({ planId: id, date: known.get(id)!.taughtBefore })) },
        newValue: { marked: toMark, date: toMark.length > 0 ? date : null },
      },
      tx,
    );
  });
  if (failed) return failed;
  redirect(withNotice(planPath(offeringId), "Saved."));
}

const text = (max: number, what: string) =>
  z
    .string()
    .trim()
    .max(max, `${what}: ${max} letters at most.`)
    .transform((x) => x || null);
const details = z.object({
  objectives: text(4000, "Objectives"),
  method: text(255, "Teaching method"),
  aids: text(255, "Teaching aids"),
  evaluation: text(500, "Evaluation"),
  books: text(500, "Books"),
});

/** The written lesson plan of one topic; every part is optional. */
export async function saveTopicDetails(_prev: Result, formData: FormData): Promise<Result> {
  const offeringId = idOf(formData, "offeringId");
  const planId = idOf(formData, "planId");
  const field = (name: string) => String(formData.get(name) ?? "").replace(/\r\n/g, "\n");
  const parsed = details.safeParse({
    objectives: field("objectives"),
    method: field("method"),
    aids: field("aids"),
    evaluation: field("evaluation"),
    books: field("books"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const failed = await changePlan(offeringId, async (tx, _x, userId) => {
    const columns = {
      objectives: lessonPlan.objectives,
      method: lessonPlan.method,
      aids: lessonPlan.aids,
      evaluation: lessonPlan.evaluation,
      books: lessonPlan.books,
    };
    const own = and(eq(lessonPlan.planId, planId), eq(lessonPlan.offeringId, offeringId), eq(lessonPlan.isActive, 1));
    const [before] = await tx.select(columns).from(lessonPlan).where(own).limit(1);
    if (!before) throw new Refused("This topic is not in the plan any more.");
    await tx.update(lessonPlan).set(parsed.data).where(own);
    await recordAudit(
      { userId, action: "lesson_plan.details.save", entityName: "lesson_plan", entityId: planId, oldValue: before, newValue: parsed.data },
      tx,
    );
  });
  if (failed) return failed;
  redirect(withNotice(`${planPath(offeringId)}/topics/${planId}`, "Lesson plan saved."));
}
