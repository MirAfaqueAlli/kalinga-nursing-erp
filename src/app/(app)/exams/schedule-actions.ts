"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { examDaysChanged, examDaysWithoutClasses } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { followDutiesText } from "@/lib/class-cover";
import { MARKS_BY } from "@/lib/exam-rules";
import { EXAMS_PENDING, examsReady, publishSchedule, saveExam } from "@/lib/exam-schedule";
import { tellChanged, tellPublished } from "@/lib/exam-tell";
import type { ExamDraft } from "@/lib/exam-schedule-rules";
import { ExamError } from "@/lib/exams";

const id = z.number().int().positive();
const text = z.string().trim().max(10);
const draftSchema = z.object({
  examId: id.nullable(),
  was: z.string().max(30).nullable(),
  batchId: id,
  ayId: id,
  yearNo: z.number().int().min(1).max(10),
  name: z.string().max(400),
  kind: z.enum(["internal", "final"]),
  noClasses: z.boolean(),
  hallTicket: z.boolean(),
  marksBy: z.enum(MARKS_BY),
  counts: z.boolean(),
  withInternal: z.boolean(),
  papers: z
    .array(z.object({ offeringId: id, examTypeId: id, date: text, start: text, end: text, max: text, pass: text }))
    .max(200),
});

function refresh(examId: number) {
  // Exams stand on the calendar and stop classes.
  for (const p of ["/exams", "/exams/marks", "/exams/my", "/exams/duties", "/dashboard", "/attendance", "/attendance/classes"]) revalidatePath(p);
  for (const p of ["", "/calendar", "/timetable", "/substitutions", "/my-classes", "/student-timetable"]) revalidatePath(`/academics${p}`);
  revalidatePath(`/exams/${examId}`, "layout");
}

/** Saves the whole schedule; with `publish` students and teachers see it and are told. */
export async function saveExamAction(input: ExamDraft, publish: boolean): Promise<{ error: string }> {
  const session = await requirePermission("exams.exam.manage");
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { error: "Something on this page isn't right. Reload it and try again." };
  if (!(await examsReady())) return { error: EXAMS_PENDING };
  const d = parsed.data;
  const daysBefore = d.examId ? await examDaysWithoutClasses(d.examId) : null;
  let saved: Awaited<ReturnType<typeof saveExam>>;
  try {
    saved = await saveExam(d, { publish: publish === true, userId: session.userId });
  } catch (e) {
    if (e instanceof ExamError) return { error: e.message };
    throw e;
  }
  const told = saved.published ? await tellPublished(saved.examId, session.userId) : await tellChanged(saved.examId, saved.before, session.userId);
  const more = `${told}${await examDaysChanged(daysBefore, await examDaysWithoutClasses(saved.examId), session.userId)}${await followDutiesText(session.userId)}`;
  refresh(saved.examId);
  const notice = `${saved.published ? "Schedule published." : "Saved."}${more}`;
  redirect(`/exams/${saved.examId}?${new URLSearchParams({ notice })}`);
}

export async function publishScheduleAction(formData: FormData) {
  const session = await requirePermission("exams.exam.manage");
  const examId = Number(formData.get("examId"));
  try {
    await publishSchedule(examId, session.userId);
  } catch (e) {
    if (e instanceof ExamError) redirect(`/exams/${examId}?${new URLSearchParams({ error: e.message })}`);
    throw e;
  }
  const more = `${await tellPublished(examId, session.userId)}${await examDaysChanged(null, await examDaysWithoutClasses(examId), session.userId)}${await followDutiesText(session.userId)}`;
  refresh(examId);
  redirect(`/exams/${examId}?${new URLSearchParams({ notice: `Schedule published.${more}` })}`);
}
