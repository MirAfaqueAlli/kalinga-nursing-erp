"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import { attendanceSession, course, courseOffering, curriculumCourse } from "@/db/schema";
import { formatTimeShort } from "@/lib/academics";
import { CLASSES_PATH, dayPath } from "@/lib/attendance-day";
import { requirePermission, type SessionUser } from "@/lib/auth";
import { backWithNotice, type TopicInput } from "@/lib/class-topic-rules";
import { writeTopic } from "@/lib/class-topics";
import { isPendingMigration } from "@/lib/db-errors";
import { formatIndiaDate } from "@/lib/leave-rules";
import { canTakeAttendanceFor } from "@/lib/teaching-access";

/** The class's teacher, its substitute, or whoever may mark every class. */
async function saveTopic(session: SessionUser, sessionId: number, input: TopicInput) {
  const [cls] = await db
    .select({
      offeringId: attendanceSession.offeringId,
      batchId: courseOffering.batchId,
      slotId: attendanceSession.slotId,
      sessionDate: attendanceSession.sessionDate,
      startTime: attendanceSession.startTime,
      title: course.title,
    })
    .from(attendanceSession)
    .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(and(eq(attendanceSession.sessionId, sessionId), eq(attendanceSession.isActive, 1)))
    .limit(1);
  if (!cls) return { ok: false as const, error: "The attendance of this class was removed." };
  if (!(await canTakeAttendanceFor(session, cls))) {
    return { ok: false as const, error: "Only the teacher of a class writes what was taught in it." };
  }
  try {
    const done = await withTransaction((tx) => writeTopic({ sessionId, input, actorUserId: session.userId }, tx));
    if (!done.ok) return done;
  } catch (e) {
    if (!isPendingMigration(e)) console.error("topic not saved", e);
    return { ok: false as const, error: "The topic could not be saved. Try again." };
  }
  for (const p of ["/attendance/classes", "/attendance/taken", "/attendance/take"]) revalidatePath(p);
  revalidatePath("/academics/lesson-plans", "layout");
  const time = cls.startTime ? `, ${formatTimeShort(cls.startTime)}` : "";
  return { ok: true as const, cls, notice: `Topic saved: ${cls.title}, ${formatIndiaDate(cls.sessionDate)}${time}.` };
}

/** From the list of a day or a month. */
export async function writeTopicAction(_prev: { error: string } | null, formData: FormData): Promise<{ error: string } | null> {
  const session = await requirePermission("attendance.session.take");
  const text = (name: string) => String(formData.get(name) ?? "");
  const sessionId = Number(text("sessionId"));
  const unitId = text("unitId") ? Number(text("unitId")) : null;
  const planIds = formData.getAll("planId").map(Number);
  if (![sessionId, unitId ?? 1, ...planIds].every((n) => Number.isInteger(n) && n > 0)) return { error: "Open the page again." };
  const saved = await saveTopic(session, sessionId, { planIds, unitId, topic: text("topic") });
  if (!saved.ok) return { error: saved.error };
  redirect(backWithNotice(text("back"), saved.notice, CLASSES_PATH));
}

const topicOnly = z.object({
  sessionId: z.number().int().positive(),
  planIds: z.array(z.number().int().positive()).max(60),
  unitId: z.number().int().positive().nullable(),
  topic: z.string().max(1000),
});

/** From the page of the class, when no mark was changed. */
export async function saveTopicOnlyAction(
  payload: z.infer<typeof topicOnly>,
): Promise<{ ok: true; href: string } | { ok: false; error: string }> {
  const session = await requirePermission("attendance.session.take");
  const parsed = topicOnly.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "Check the topic and try again." };
  const { sessionId, ...input } = parsed.data;
  const saved = await saveTopic(session, sessionId, input);
  if (!saved.ok) return saved;
  const q = new URLSearchParams({ batchId: String(saved.cls.batchId), notice: saved.notice });
  return { ok: true, href: `${dayPath(saved.cls.sessionDate)}&${q}` };
}
