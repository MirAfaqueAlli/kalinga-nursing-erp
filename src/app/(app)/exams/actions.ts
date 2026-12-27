"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { examDaysChanged, examDaysWithoutClasses } from "@/lib/academic-calendar";
import { requireAnyPermission, requireAuth, requirePermission } from "@/lib/auth";
import { followDutiesText } from "@/lib/class-cover";
import { remindMarks, tellAllMarksIn, tellCancelled, tellExamOffice, tellMarksReturned, tellResults, tellReviewAsked, tellReviewDecided, tellTicketsGiven, tellWithdrawn } from "@/lib/exam-tell";
import { hasPermission } from "@/lib/auth/can";
import { getClinicalMarksConfig, listClinicalMarksCourses, listExamTypeNames } from "@/lib/clinical-marks";
import { CLINICAL_MARKS_SETTING, readSplit } from "@/lib/clinical-marks-rules";
import { examEmailNote, type ExamEmailNotice } from "@/lib/exam-rules";
import {
  ExamError,
  canUserEnterPaper,
  changeExamStatus,
  createSupplementaryExam,
  decideReevaluation,
  generateHallTickets,
  getStudentForUser,
  issueMarksheets,
  lockPaper,
  overrideHallTicket,
  publishExam,
  registerSupplementary,
  releaseResult,
  requestReevaluation,
  saveMarks,
  submitReevaluationReview,
  unlockPaper,
  withholdResult,
} from "@/lib/exams";
import { formatRupees } from "@/lib/library-rules";
import { setSetting } from "@/lib/settings";

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}
function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}
function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/exams") && !raw.startsWith("//") && !raw.includes("\\")) return raw;
  return fallback;
}

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof ExamError) return { error: e.message };
    throw e;
  }
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const id = z.coerce.number().int().positive();

function revalidateExams(examId?: number | null) {
  for (const p of [
    "/exams",
    "/exams/marks",
    "/exams/my",
    "/exams/my/[examId]",
    "/exams/reevaluation",
    "/dashboard",
    // Exams stand on the calendar and can stop classes.
    "/academics",
    "/academics/calendar",
    "/academics/timetable",
    "/academics/substitutions",
  ]) {
    revalidatePath(p, p.includes("[") ? "page" : undefined);
  }
  if (examId) {
    revalidatePath(`/exams/${examId}`);
    revalidatePath(`/exams/${examId}/results`);
    revalidatePath(`/exams/${examId}/hall-tickets`);
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- Exams -------------------------------------------------------------------

export async function changeExamStatusAction(formData: FormData) {
  const session = await requireAuth();
  const canManage = hasPermission(session, "exams.exam.manage");
  const canUnpublish = hasPermission(session, "exams.result.publish");
  if (!canManage && !canUnpublish) redirect("/403");
  const examId = Number(formData.get("examId"));
  const to = String(formData.get("to") ?? "");
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const path = back(formData, `/exams/${examId}`);
  if (!Number.isInteger(examId) || examId <= 0) err(path, "Exam not found.");
  const before = await examDaysWithoutClasses(examId);
  const res = await attempt(() => changeExamStatus({ examId, to, reason, canManage, canUnpublish, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  const told = to === "cancelled" && res.value.from !== "draft" ? await tellCancelled(examId, session.userId) : "";
  if (res.value.from === "published") {
    await tellWithdrawn(examId, session.userId);
    await tellExamOffice(examId, "withdrawn", reason, session.userId);
  }
  const more = `${told}${await examDaysChanged(before, await examDaysWithoutClasses(examId), session.userId)}${await followDutiesText(session.userId)}`;
  revalidateExams(examId);
  const done: Record<string, string> = {
    draft: "The exam is a draft again. Check the dates and publish the schedule.",
    ongoing: "Results withdrawn. The students are told that they are being corrected.",
    cancelled: "Exam cancelled.",
  };
  ok(path, `${done[to] ?? "Saved."}${more}`);
}

// ---- Marks -------------------------------------------------------------------

const marksInput = z.object({
  scheduleId: id,
  submit: z.boolean(),
  entries: z.array(z.object({ enrollmentId: id, mark: z.string().max(20), note: z.string().max(255), was: z.string().max(20) })).max(500),
});
export type MarksInput = z.infer<typeof marksInput>;

/** Saves the marks that were changed, and submits the paper when asked to. */
export async function saveMarksAction(input: MarksInput): Promise<{ ok: true; saved: number; submitted: boolean } | { ok: false; error: string; saved: number }> {
  const session = await requireAuth();
  const parsed = marksInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Reload the page and try again.", saved: 0 };
  const { scheduleId, submit, entries } = parsed.data;
  const allowed = await canUserEnterPaper(session.userId, scheduleId, {
    manage: hasPermission(session, "exams.mark.manage"),
    enter: hasPermission(session, "exams.mark.enter"),
  });
  if (!allowed) return { ok: false, error: "You can't enter the marks of this paper.", saved: 0 };
  const done = await attempt(() => saveMarks({ scheduleId, entries, actorUserId: session.userId }));
  if ("error" in done) return { ok: false, error: done.error, saved: 0 };
  const { changed: saved, examId } = done.value;
  if (submit) {
    const locked = await attempt(() => lockPaper({ scheduleId, actorUserId: session.userId }));
    if ("error" in locked) {
      revalidateExams(examId);
      return { ok: false, error: `${saved ? "Your marks are saved, but not submitted: " : ""}${locked.error}`, saved };
    }
    await tellAllMarksIn(examId, session.userId);
  }
  revalidateExams(examId);
  return { ok: true, saved, submitted: submit };
}

/** A bell message to the teachers of the subjects whose marks are missing. */
export async function remindMarksAction(formData: FormData) {
  const session = await requireAuth();
  if (!hasPermission(session, "exams.exam.manage") && !hasPermission(session, "exams.result.publish")) redirect("/403");
  const examId = Number(formData.get("examId"));
  const path = back(formData, `/exams/${examId}`);
  if (!Number.isInteger(examId) || examId <= 0) err(path, "Exam not found.");
  const { told, missing } = await remindMarks(examId, session.userId);
  if (missing === 0) ok(path, "All marks are in.");
  if (told === 0) err(path, "None of these subjects has a teacher with a login.");
  ok(path, `Reminded: ${plural(told, "teacher")}.`);
}

/** Saves how clinical evaluations and case studies count towards practical internal marks (C16i). */
export async function saveClinicalMarksConfigAction(formData: FormData) {
  const session = await requirePermission("exams.exam.manage");
  const path = "/exams/clinical-marks";
  const field = (name: string) => String(formData.get(name) ?? "");
  const examType = field("examType");
  if (!(await listExamTypeNames()).includes(examType)) err(path, "Choose an exam type.");
  const main = readSplit(field("evaluation"), field("caseStudies"));
  if ("error" in main) err(path, main.error);
  if (!main.split) err(path, "Fill in both percentages.");

  const current = await getClinicalMarksConfig();
  const courses = { ...current.courses };
  // The form lists the courses of the exam type that was saved before.
  for (const c of await listClinicalMarksCourses(current.examType)) {
    const own = readSplit(field(`ev_${c.ccId}`), field(`cs_${c.ccId}`));
    if ("error" in own) err(path, `${c.code} ${c.title}: ${own.error}`);
    if (own.split) courses[String(c.ccId)] = own.split;
    else delete courses[String(c.ccId)];
  }
  await setSetting({
    key: CLINICAL_MARKS_SETTING,
    value: {
      enabled: formData.get("enabled") === "on",
      examType,
      roundToWhole: formData.get("roundToWhole") === "on",
      split: main.split,
      courses,
    },
    module: "exams",
    actorUserId: session.userId,
  });
  revalidatePath("/exams", "layout");
  ok(path, "Saved. Marks already entered are not changed.");
}

export async function unlockPaperAction(formData: FormData) {
  const session = await requirePermission("exams.mark.manage");
  const scheduleId = Number(formData.get("scheduleId"));
  const reason = String(formData.get("reason") ?? "");
  const path = back(formData, "/exams");
  const res = await attempt(() => unlockPaper({ scheduleId, reason, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  revalidateExams(res.value);
  ok(path, `The marks are open again.${await tellMarksReturned(scheduleId, res.value, reason.trim(), session.userId)}`);
}

// ---- Results, marksheets and supplementary exams -----------------------------------

export async function publishExamAction(formData: FormData) {
  const session = await requirePermission("exams.result.publish");
  const examId = Number(formData.get("examId"));
  const path = back(formData, `/exams/${examId}/results`);
  const res = await attempt(() => publishExam({ examId, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  await tellResults(examId);
  await tellExamOffice(examId, "published", null, session.userId);
  revalidateExams(examId);
  const t = res.value;
  ok(
    path,
    `Results published: ${t.pass} passed, ${t.fail} not passed${t.absent ? `, ${t.absent} absent` : ""}${
      t.not_permitted ? `, ${t.not_permitted} not permitted` : ""
    }.${examEmailNote(t.emails)}`,
  );
}

export async function withholdResultAction(formData: FormData) {
  const session = await requirePermission("exams.result.publish");
  const resultId = Number(formData.get("resultId"));
  const reason = String(formData.get("reason") ?? "");
  const path = back(formData, "/exams");
  if (!Number.isInteger(resultId) || resultId <= 0) err(path, "Result not found.");
  const res = await attempt(() => withholdResult({ resultId, reason, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  await tellResults(res.value.examId, resultId);
  revalidateExams(res.value.examId);
  ok(path, `The result is on hold. The student sees only that.${examEmailNote(res.value.emails)}`);
}

export async function releaseResultAction(formData: FormData) {
  const session = await requirePermission("exams.result.publish");
  const resultId = Number(formData.get("resultId"));
  const reason = String(formData.get("reason") ?? "");
  const path = back(formData, "/exams");
  if (!Number.isInteger(resultId) || resultId <= 0) err(path, "Result not found.");
  const res = await attempt(() => releaseResult({ resultId, reason, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  await tellResults(res.value.examId, resultId);
  revalidateExams(res.value.examId);
  ok(path, `The result is released. The student can see it again.${examEmailNote(res.value.emails)}`);
}

/** Marksheets and supplementary exams follow from published results: the exam office makes them. */
const RESULT_WORK = ["exams.exam.manage", "exams.result.publish"];

export async function issueMarksheetsAction(formData: FormData) {
  const session = await requireAnyPermission(RESULT_WORK);
  const examId = Number(formData.get("examId"));
  const path = back(formData, `/exams/${examId}/results`);
  const res = await attempt(() => issueMarksheets({ examId, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  revalidateExams(examId);
  ok(path, `${plural(res.value.issued, "marksheet")} issued.`);
}

const suppSchema = z.object({ parentExamId: id, name: text(255) });

export async function createSupplementaryAction(formData: FormData) {
  const session = await requireAnyPermission(RESULT_WORK);
  const parsed = suppSchema.safeParse(Object.fromEntries(formData));
  const path = back(formData, "/exams");
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Check the details.");
  const res = await attempt(() =>
    createSupplementaryExam({ parentExamId: parsed.data.parentExamId, name: parsed.data.name ?? "", actorUserId: session.userId }),
  );
  if ("error" in res) err(path, res.error);
  revalidateExams(parsed.data.parentExamId);
  ok(`/exams/${res.value.examId}`, "Supplementary exam made. Set its dates and publish the schedule; then students can register.");
}

export async function registerSupplementaryAction(formData: FormData) {
  const session = await requirePermission("exams.reevaluation.manage");
  const scheduleId = Number(formData.get("scheduleId"));
  const enrollmentId = Number(formData.get("enrollmentId"));
  const path = back(formData, "/exams");
  const res = await attempt(() => registerSupplementary({ scheduleId, enrollmentId, allowedEnrollmentIds: null, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  revalidateExams(res.value.examId);
  ok(path, res.value.fee > 0 ? `Registered. ${formatRupees(res.value.fee)} added to the fee invoice.` : "Registered.");
}

// ---- Hall tickets ------------------------------------------------------------

export async function generateHallTicketsAction(formData: FormData) {
  const session = await requirePermission("exams.hallticket.manage");
  const examId = Number(formData.get("examId"));
  const path = back(formData, `/exams/${examId}/hall-tickets`);
  const res = await attempt(() => generateHallTickets({ examId, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  revalidateExams(examId);
  const t = res.value;
  ok(path, `${t.issued + t.overridden} given, ${t.blocked} held back.${examEmailNote(t.emails)}`);
}

/** Gives held back tickets anyway, all for the same reason. */
export async function overrideHallTicketAction(formData: FormData) {
  const session = await requirePermission("exams.hallticket.manage");
  const ids = [...new Set(formData.getAll("ticketId").map(Number))];
  const reason = String(formData.get("reason") ?? "");
  const path = back(formData, "/exams");
  if (ids.length === 0) err(path, "Choose the students first.");
  const emails: ExamEmailNotice = { skipped: null, emailed: 0, withoutEmail: [] };
  let given = 0;
  let examId = 0;
  const done: number[] = [];
  let problem: string | null = null;
  for (const ticketId of ids) {
    const res = await attempt(() => overrideHallTicket({ ticketId, reason, actorUserId: session.userId }));
    if ("error" in res) {
      problem = res.error;
      continue;
    }
    given++;
    examId = res.value.examId;
    done.push(ticketId);
    if (given === 1) revalidateExams(res.value.examId);
    emails.emailed += res.value.emails.emailed;
    emails.withoutEmail.push(...res.value.emails.withoutEmail);
  }
  if (given > 0) await tellTicketsGiven(examId, done, reason.trim(), session.userId);
  if (problem) err(path, given ? `${given} given. Not given: ${ids.length - given}. ${problem}` : problem);
  ok(path, `${given === 1 ? "Hall ticket" : `${given} hall tickets`} given.${examEmailNote(emails)}`);
}

// ---- Re-evaluation -----------------------------------------------------------

export async function decideReevaluationAction(formData: FormData) {
  const session = await requirePermission("exams.reevaluation.manage");
  const requestId = Number(formData.get("requestId"));
  const decision = formData.get("decision") === "reject" ? "reject" : "review";
  const rawMarks = String(formData.get("newMarks") ?? "").trim();
  const newMarks = rawMarks === "" ? null : Number(rawMarks);
  const remarks = String(formData.get("remarks") ?? "") || null;
  const path = back(formData, "/exams/reevaluation");
  if (decision === "review" && (newMarks == null || !Number.isFinite(newMarks))) err(path, "Enter the marks after review.");
  const res = await attempt(() => decideReevaluation({ requestId, decision, newMarks, remarks, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  await tellReviewDecided(requestId, session.userId);
  revalidateExams();
  const label = { changed: "The marks are changed and the result is worked out again.", unchanged: "Decided: the marks stay.", rejected: "Request rejected." }[res.value.status];
  ok(path, label ?? "Saved.");
}

export async function submitReevaluationReviewAction(formData: FormData) {
  const session = await requirePermission("exams.mark.enter");
  const requestId = Number(formData.get("requestId"));
  const rawMarks = String(formData.get("reviewMarks") ?? "").trim();
  const reviewMarks = rawMarks === "" ? Number.NaN : Number(rawMarks);
  const remarks = String(formData.get("reviewRemarks") ?? "") || null;
  const path = back(formData, "/exams/reevaluation");
  const res = await attempt(() => submitReevaluationReview({ requestId, reviewMarks, remarks, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  revalidateExams();
  ok(path, res.value.changed ? "Sent to the exam office with new marks." : "Sent to the exam office: the marks stay.");
}

// ---- Student self-service ----------------------------------------------------

async function myEnrollmentIds(userId: number): Promise<number[]> {
  const me = await getStudentForUser(userId);
  return me ? me.enrollments.map((e) => e.enrollmentId) : [];
}

export async function requestReevaluationAction(formData: FormData) {
  const session = await requirePermission("student.self.view");
  const path = back(formData, "/exams/my");
  const markId = Number(formData.get("markId"));
  const typeId = Number(formData.get("typeId"));
  const reason = String(formData.get("reason") ?? "") || null;
  const mine = await myEnrollmentIds(session.userId);
  if (mine.length === 0) err(path, "No student record is linked to your login.");
  const res = await attempt(() => requestReevaluation({ markId, typeId, reason, allowedEnrollmentIds: mine, actorUserId: session.userId }));
  if ("error" in res) err(path, res.error);
  await tellReviewAsked(res.value.requestId);
  revalidateExams();
  ok(path, res.value.fee > 0 ? `Request sent. ${formatRupees(res.value.fee)} is added to your fees.` : "Request sent.");
}

/** A student registers for one or more papers of a supplementary exam: `paper` = "scheduleId-enrollmentId". */
export async function registerMySupplementaryAction(formData: FormData) {
  const session = await requirePermission("student.self.view");
  const path = "/exams/my";
  const mine = await myEnrollmentIds(session.userId);
  if (mine.length === 0) err(path, "No student record is linked to your login.");
  const papers = [...new Set(formData.getAll("paper").map(String))].slice(0, 60);
  if (papers.length === 0) err(path, "Choose a paper first.");
  let fee = 0;
  let done = 0;
  let problem: string | null = null;
  for (const p of papers) {
    const [scheduleId, enrollmentId] = p.split("-").map(Number);
    const res = await attempt(() => registerSupplementary({ scheduleId, enrollmentId, allowedEnrollmentIds: mine, actorUserId: session.userId }));
    if ("error" in res) {
      problem = res.error;
      continue;
    }
    done++;
    fee += res.value.fee;
    if (done === 1) revalidateExams(res.value.examId);
  }
  const text = `Registered for ${done} ${done === 1 ? "paper" : "papers"}.${fee > 0 ? ` ${formatRupees(fee)} is added to your fees.` : ""}`;
  if (problem) err(path, done ? `${text} One was not possible: ${problem}` : problem);
  ok(path, text);
}
