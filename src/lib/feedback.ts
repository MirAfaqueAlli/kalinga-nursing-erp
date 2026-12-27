/**
 * Feedback forms: the office makes a form (about teachers, subjects or the
 * college), publishes it to the students of an academic year or of one batch,
 * and each student answers once per teacher or subject. Results open when the
 * form has closed, combined, and only for a teacher or subject that at least
 * `feedback.min_responses_to_show` students answered for.
 *
 * This module owns `feedback_form`, `feedback_question`, `feedback_asked`,
 * `feedback_submission`, `feedback_response` and `feedback_answer`.
 *
 * Without names: `feedback_submission` says who has answered (so nobody answers
 * twice), the answers carry no student. Nothing may let the two be matched, so
 * answers get a random number and the day the form opened instead of a running
 * number and a time, and answering is not written to the audit log.
 */
import { randomInt } from "node:crypto";

import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  academicYear,
  auditLog,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  feedbackAnswer,
  feedbackAsked,
  feedbackForm,
  feedbackQuestion,
  feedbackResponse,
  feedbackSubmission,
  offeringFaculty,
  staff,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { closedBatchProblem, onlyOpen } from "@/lib/batch-states";
import { isDuplicate, isPendingMigration } from "@/lib/db-errors";
import {
  averageOf,
  canShowResults,
  countAnswers,
  countByBatch,
  formDetailsError,
  formPhase,
  isFeedbackType,
  isFinished,
  parseAnswers,
  parseQuestionLines,
  parseTargetKey,
  publishError,
  questionError,
  READY_QUESTIONS,
  summarizeRatings,
  targetKey,
  targetTypeFor,
  type AskedPerson,
  type Counts,
  type FeedbackType,
  type FormPhase,
  type NewQuestion,
  type TargetResult,
  type TargetType,
} from "@/lib/feedback-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { getSetting } from "@/lib/settings";
import { sendUpdate } from "@/lib/user-updates";

export const FEEDBACK_PATH = "/feedback";
export const FORMS_PATH = "/feedback/forms";
export const FORMS_VIEW = ["feedback.form.view", "feedback.form.manage", "feedback.result.view"];
export const formHref = (formId: number, tab?: "answered" | "results") => `${FORMS_PATH}/${formId}${tab ? `/${tab}` : ""}`;

/** A rule broken by a feedback write; the message is safe to show. */
export class FeedbackError extends Error {}

type Tx = Parameters<Parameters<typeof withTransaction>[0]>[0];

/** Everybody who studied in the year, also after they moved up or finished; not who left. */
const STUDIED = ["active", "promoted", "detained", "passed_out"];

export async function getFeedbackConfig() {
  const [min, share] = await Promise.all([
    getSetting<number>("feedback.min_responses_to_show", 3),
    getSetting<boolean>("feedback.share_results_with_faculty", true),
  ]);
  const n = Number(min);
  return { minResponses: Number.isFinite(n) && n >= 1 ? Math.floor(n) : 3, shareWithFaculty: share !== false };
}

/** Years (the current one first) and open batches to choose from. */
export async function getFormOptions() {
  const [ays, batches] = await Promise.all([
    db.select({ ayId: academicYear.ayId, label: academicYear.label, isCurrent: academicYear.isCurrent }).from(academicYear).orderBy(desc(academicYear.isCurrent), desc(academicYear.label)),
    db.select({ batchId: batch.batchId, name: batch.name }).from(batch).where(eq(batch.isActive, 1)).orderBy(desc(batch.startYear), asc(batch.name)),
  ]);
  return { ays, batches: await onlyOpen(batches) };
}

// ---- Forms ---------------------------------------------------------------------

export type FormHeader = {
  formId: number;
  ayId: number;
  ayLabel: string;
  batchId: number | null;
  batchName: string | null;
  title: string;
  instructions: string | null;
  formType: FeedbackType;
  isAnonymous: boolean;
  opensOn: string | null;
  closesOn: string | null;
  status: string;
  phase: FormPhase;
  publishedAt: string | null;
  closedAt: string | null;
};

const LIVE = ["published", "closed"];

function headerQuery() {
  return db
    .select({
      formId: feedbackForm.formId,
      ayId: feedbackForm.ayId,
      ayLabel: academicYear.label,
      batchId: feedbackForm.batchId,
      batchName: batch.name,
      title: feedbackForm.title,
      instructions: feedbackForm.instructions,
      formType: feedbackForm.formType,
      isAnonymous: feedbackForm.isAnonymous,
      opensOn: feedbackForm.opensOn,
      closesOn: feedbackForm.closesOn,
      status: feedbackForm.status,
      publishedAt: feedbackForm.publishedAt,
      closedAt: feedbackForm.closedAt,
    })
    .from(feedbackForm)
    .innerJoin(academicYear, eq(academicYear.ayId, feedbackForm.ayId))
    .leftJoin(batch, eq(batch.batchId, feedbackForm.batchId))
    .$dynamic();
}

function toHeader(r: Awaited<ReturnType<typeof headerQuery>>[number], today: string): FormHeader {
  return {
    ...r,
    formType: isFeedbackType(r.formType) ? r.formType : "general",
    isAnonymous: r.isAnonymous === 1,
    phase: formPhase(r, today),
  };
}

export async function getFormHeader(formId: number): Promise<FormHeader | null> {
  const [r] = await headerQuery().where(and(eq(feedbackForm.formId, formId), ne(feedbackForm.status, "deleted"))).limit(1);
  return r ? toHeader(r, todayKolkataIso()) : null;
}

export type FormRow = FormHeader & { questions: number; counts: Counts };

/** The forms of one year, newest first, with how many answered. */
export async function listForms(ayId: number | null): Promise<FormRow[]> {
  const today = todayKolkataIso();
  const rows = await headerQuery()
    .where(and(ayId ? eq(feedbackForm.ayId, ayId) : undefined, ne(feedbackForm.status, "deleted")))
    .orderBy(desc(feedbackForm.formId));
  if (rows.length === 0) return [];
  const forms = rows.map((r) => toHeader(r, today));
  const [questions, counts] = await Promise.all([
    db
      .select({ formId: feedbackQuestion.formId, n: sql<number>`COUNT(*)` })
      .from(feedbackQuestion)
      .where(and(inArray(feedbackQuestion.formId, forms.map((f) => f.formId)), eq(feedbackQuestion.isActive, 1)))
      .groupBy(feedbackQuestion.formId),
    getCounts(forms),
  ]);
  const n = new Map(questions.map((q) => [q.formId, Number(q.n)]));
  return forms.map((f) => ({ ...f, questions: n.get(f.formId) ?? 0, counts: counts.get(f.formId)! }));
}

export type QuestionRow = { questionId: number; questionText: string; answerType: string; isRequired: boolean; sortOrder: number };

export async function getQuestions(formId: number, exec: Pick<typeof db, "select"> = db): Promise<QuestionRow[]> {
  const rows = await exec
    .select({
      questionId: feedbackQuestion.questionId,
      questionText: feedbackQuestion.questionText,
      answerType: feedbackQuestion.answerType,
      isRequired: feedbackQuestion.isRequired,
      sortOrder: feedbackQuestion.sortOrder,
    })
    .from(feedbackQuestion)
    .where(and(eq(feedbackQuestion.formId, formId), eq(feedbackQuestion.isActive, 1)))
    .orderBy(asc(feedbackQuestion.sortOrder), asc(feedbackQuestion.questionId));
  return rows.map((r) => ({ ...r, isRequired: r.isRequired === 1 }));
}

/** Holds the form until the change is saved, so two people can't change it at once. */
async function lockForm(tx: Tx, formId: number) {
  const [f] = await tx.select().from(feedbackForm).where(and(eq(feedbackForm.formId, formId), ne(feedbackForm.status, "deleted"))).limit(1).for("update");
  if (!f) throw new FeedbackError("This form is not there any more.");
  return f;
}

async function lockDraft(tx: Tx, formId: number) {
  const f = await lockForm(tx, formId);
  if (f.status !== "draft") throw new FeedbackError("This form is published already, so its questions can't change.");
  return f;
}

async function checkTitle(tx: Tx, ayId: number, title: string, except = 0) {
  // One at a time per year: two forms with the same name can't slip in together.
  const [ay] = await tx.select({ label: academicYear.label }).from(academicYear).where(eq(academicYear.ayId, ayId)).for("update");
  if (!ay) throw new FeedbackError("Choose the academic year.");
  const [same] = await tx
    .select({ id: feedbackForm.formId })
    .from(feedbackForm)
    .where(and(eq(feedbackForm.ayId, ayId), eq(feedbackForm.title, title), ne(feedbackForm.status, "deleted"), ne(feedbackForm.formId, except)))
    .limit(1);
  if (same) throw new FeedbackError(`${ay.label} already has a form with this name. Choose another name.`);
}

export type FormInput = {
  ayId: number;
  batchId: number | null;
  title: string;
  instructions: string | null;
  formType: string;
  isAnonymous: boolean;
  opensOn: string | null;
  closesOn: string | null;
};

const text = (v: string | null) => v?.trim() || null;

/** `start`: "ready", "empty", or the number of an older form whose questions are taken over. */
export async function createForm(input: FormInput & { start: string; actorUserId: number }): Promise<number> {
  const { formType } = input;
  if (!isFeedbackType(formType)) throw new FeedbackError("Choose what the form is about.");
  const why = formDetailsError(input) ?? (input.closesOn && input.closesOn < todayKolkataIso() ? "The closing date has already passed." : null);
  if (why) throw new FeedbackError(why);
  if (input.batchId) {
    const closed = await closedBatchProblem(input.batchId);
    if (closed) throw new FeedbackError(closed);
  }
  let questions: NewQuestion[] = [];
  let startedFrom: number | null = null;
  if (input.start === "ready") questions = READY_QUESTIONS[formType];
  else if (input.start !== "empty") {
    const old = await getFormHeader(Number(input.start) || 0);
    if (!old || old.formType !== formType) throw new FeedbackError("Choose what the form starts with.");
    startedFrom = old.formId;
    questions = (await getQuestions(old.formId)).map((q) => ({ text: q.questionText, answerType: q.answerType === "text" ? "text" : "rating", isRequired: q.isRequired }));
  }
  return withTransaction(async (tx) => {
    const now = utcNowSql();
    const title = input.title.trim();
    await checkTitle(tx, input.ayId, title);
    const values = {
      ayId: input.ayId,
      batchId: input.batchId,
      title,
      instructions: text(input.instructions),
      formType,
      isAnonymous: input.isAnonymous ? 1 : 0,
      opensOn: input.opensOn,
      closesOn: input.closesOn,
    };
    const [ins] = await tx.insert(feedbackForm).values({ ...values, status: "draft", createdBy: input.actorUserId, createdAt: now, updatedAt: now });
    const formId = Number(ins.insertId);
    if (questions.length > 0) {
      await tx.insert(feedbackQuestion).values(
        questions.map((q, i) => ({ formId, questionText: q.text, answerType: q.answerType, isRequired: q.isRequired ? 1 : 0, sortOrder: i + 1, isActive: 1 })),
      );
    }
    await recordAudit({ userId: input.actorUserId, action: "feedback.form.create", entityName: "feedback_form", entityId: formId, newValue: { ...values, questions: questions.length, startedFrom } }, tx);
    return formId;
  });
}

/**
 * A draft can change in everything. Once published, students were promised who
 * is asked about what and whether their name is kept: only the name of the
 * form, the note, the closing date and, before it opens, the opening date.
 */
export async function updateForm(formId: number, input: FormInput, actorUserId: number) {
  const why = formDetailsError(input);
  if (why) throw new FeedbackError(why);
  const today = todayKolkataIso();
  await withTransaction(async (tx) => {
    const cur = await lockForm(tx, formId);
    const phase = formPhase(cur, today);
    if (phase === "closed") throw new FeedbackError("A closed form can't change.");
    if (input.closesOn !== cur.closesOn && input.closesOn && input.closesOn < today) throw new FeedbackError("The closing date has already passed.");
    const title = input.title.trim();
    let next: Partial<typeof feedbackForm.$inferInsert> = { title, instructions: text(input.instructions), closesOn: input.closesOn };
    if (phase === "draft") {
      if (!isFeedbackType(input.formType)) throw new FeedbackError("Choose what the form is about.");
      if (input.batchId && input.batchId !== cur.batchId) {
        const closed = await closedBatchProblem(input.batchId);
        if (closed) throw new FeedbackError(closed);
      }
      next = { ...next, opensOn: input.opensOn, ayId: input.ayId, batchId: input.batchId, formType: input.formType, isAnonymous: input.isAnonymous ? 1 : 0 };
    } else {
      if (!input.closesOn) throw new FeedbackError("A published form needs a closing date.");
      if (phase === "scheduled") next.opensOn = input.opensOn;
    }
    await checkTitle(tx, next.ayId ?? cur.ayId, title, formId);
    const changed = Object.keys(next) as Array<keyof typeof cur>;
    await tx.update(feedbackForm).set({ ...next, updatedAt: utcNowSql() }).where(eq(feedbackForm.formId, formId));
    await recordAudit(
      { userId: actorUserId, action: "feedback.form.update", entityName: "feedback_form", entityId: formId, oldValue: Object.fromEntries(changed.map((k) => [k, cur[k]])), newValue: next },
      tx,
    );
  });
}

// ---- Questions (drafts only) -------------------------------------------------------

function checkAnswerType(v: string) {
  if (v !== "rating" && v !== "text") throw new FeedbackError("Choose stars or a written answer.");
}

export async function addQuestions(p: { formId: number; text: string; answerType: string; isRequired: boolean; actorUserId: number }): Promise<number> {
  checkAnswerType(p.answerType);
  return withTransaction(async (tx) => {
    await lockDraft(tx, p.formId);
    const existing = await getQuestions(p.formId, tx);
    const parsed = parseQuestionLines(p.text, existing.length);
    if ("error" in parsed) throw new FeedbackError(parsed.error);
    const start = existing.reduce((m, q) => Math.max(m, q.sortOrder), 0);
    await tx.insert(feedbackQuestion).values(
      parsed.questions.map((t, i) => ({ formId: p.formId, questionText: t, answerType: p.answerType, isRequired: p.isRequired ? 1 : 0, sortOrder: start + i + 1, isActive: 1 })),
    );
    await recordAudit({ userId: p.actorUserId, action: "feedback.question.add", entityName: "feedback_form", entityId: p.formId, newValue: { questions: parsed.questions, answerType: p.answerType } }, tx);
    return parsed.questions.length;
  });
}

async function questionOf(tx: Tx, formId: number, questionId: number) {
  await lockDraft(tx, formId);
  const list = await getQuestions(formId, tx);
  const at = list.findIndex((q) => q.questionId === questionId);
  if (at < 0) throw new FeedbackError("This question is not there any more.");
  return { list, at, question: list[at] };
}

export async function changeQuestion(p: { formId: number; questionId: number; text: string; answerType: string; isRequired: boolean; actorUserId: number }) {
  checkAnswerType(p.answerType);
  const questionText = p.text.replace(/\s+/g, " ").trim();
  const why = questionError(questionText);
  if (why) throw new FeedbackError(why);
  await withTransaction(async (tx) => {
    const { question } = await questionOf(tx, p.formId, p.questionId);
    const next = { questionText, answerType: p.answerType, isRequired: p.isRequired ? 1 : 0 };
    await tx.update(feedbackQuestion).set(next).where(eq(feedbackQuestion.questionId, p.questionId));
    await recordAudit({ userId: p.actorUserId, action: "feedback.question.update", entityName: "feedback_question", entityId: p.questionId, oldValue: { questionText: question.questionText, answerType: question.answerType }, newValue: next }, tx);
  });
}

/** The row stays, switched off. */
export async function removeQuestion(p: { formId: number; questionId: number; actorUserId: number }) {
  await withTransaction(async (tx) => {
    const { question } = await questionOf(tx, p.formId, p.questionId);
    await tx.update(feedbackQuestion).set({ isActive: 0 }).where(eq(feedbackQuestion.questionId, p.questionId));
    await recordAudit({ userId: p.actorUserId, action: "feedback.question.remove", entityName: "feedback_question", entityId: p.questionId, oldValue: { questionText: question.questionText } }, tx);
  });
}

export async function moveQuestion(p: { formId: number; questionId: number; up: boolean }) {
  await withTransaction(async (tx) => {
    const { list, at } = await questionOf(tx, p.formId, p.questionId);
    const to = p.up ? at - 1 : at + 1;
    if (to < 0 || to >= list.length) return;
    const order = list.map((q) => q.questionId);
    [order[at], order[to]] = [order[to], order[at]];
    for (const [i, id] of order.entries()) await tx.update(feedbackQuestion).set({ sortOrder: i + 1 }).where(eq(feedbackQuestion.questionId, id));
  });
}

// ---- Who is asked --------------------------------------------------------------------

export type Target = { key: string; type: TargetType; id: number; label: string; detail: string | null };
type Person = { userId: number; batchName: string; name: string; admissionNo: string; targets: Target[] };
type FormScope = Pick<FormHeader, "formId" | "ayId" | "batchId" | "formType" | "title">;

const inScope = (form: Pick<FormScope, "ayId" | "batchId">) =>
  and(inArray(enrollment.status, STUDIED), eq(enrollment.ayId, form.ayId), form.batchId ? eq(enrollment.batchId, form.batchId) : undefined);

/** The students of a form as the college is today, each with their teachers or subjects. */
async function liveAsked(form: FormScope, onlyUserId?: number): Promise<Person[]> {
  const rows = await db
    .select({ userId: student.userId, batchId: enrollment.batchId, batchName: batch.name, name: student.name, admissionNo: student.admissionNo })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(and(inScope(form), onlyUserId ? eq(student.userId, onlyUserId) : sql`${student.userId} IS NOT NULL`))
    .orderBy(asc(student.name), desc(enrollment.enrollmentId));
  const seen = new Set<number>();
  const people = rows.flatMap((r) => (seen.has(r.userId!) ? [] : (seen.add(r.userId!), [{ ...r, userId: r.userId! }])));
  const type = targetTypeFor(form.formType);
  if (type === "none") {
    const whole: Target[] = [{ key: "none", type, id: 0, label: form.title, detail: null }];
    return people.map((p) => ({ ...p, targets: whole }));
  }
  const batchIds = [...new Set(people.map((p) => p.batchId))];
  if (batchIds.length === 0) return [];
  const subjects = await db
    .select({ offeringId: courseOffering.offeringId, batchId: courseOffering.batchId, code: course.code, title: course.title, staffId: staff.staffId, teacher: staff.name })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, courseOffering.ccId))
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .leftJoin(offeringFaculty, and(eq(offeringFaculty.offeringId, courseOffering.offeringId), eq(offeringFaculty.isActive, 1)))
    .leftJoin(staff, eq(staff.staffId, offeringFaculty.staffId))
    .where(and(inArray(courseOffering.batchId, batchIds), eq(courseOffering.ayId, form.ayId), eq(courseOffering.isActive, 1)))
    .orderBy(asc(course.title), asc(staff.name));
  const byBatch = new Map<number, Map<number, Target>>();
  for (const s of subjects) {
    const list = byBatch.get(s.batchId) ?? new Map<number, Target>();
    byBatch.set(s.batchId, list);
    if (type === "offering") list.set(s.offeringId, { key: targetKey(type, s.offeringId), type, id: s.offeringId, label: s.title, detail: s.code });
    else if (s.staffId !== null) {
      const old = list.get(s.staffId);
      if (old) old.detail = `${old.detail}, ${s.title}`;
      else list.set(s.staffId, { key: targetKey(type, s.staffId), type, id: s.staffId, label: s.teacher!, detail: s.title });
    }
  }
  const targets = new Map([...byBatch].map(([id, list]) => [id, [...list.values()].sort((a, b) => a.label.localeCompare(b.label))]));
  return people.map((p) => ({ ...p, targets: targets.get(p.batchId) ?? [] }));
}

type Done = Map<number, Set<string>>;
async function submittedKeys(formId: number, onlyUserId?: number): Promise<Done> {
  const rows = await db
    .select({ userId: feedbackSubmission.userId, type: feedbackSubmission.targetType, id: feedbackSubmission.targetId })
    .from(feedbackSubmission)
    .where(and(eq(feedbackSubmission.formId, formId), onlyUserId ? eq(feedbackSubmission.userId, onlyUserId) : undefined));
  return groupKeys(rows);
}

function groupKeys(rows: ReadonlyArray<{ userId: number; type: string; id: number }>): Done {
  const out: Done = new Map();
  for (const r of rows) out.set(r.userId, (out.get(r.userId) ?? new Set()).add(targetKey(r.type as TargetType, r.id)));
  return out;
}

/** The list kept with a form; null while there is none (a draft, or before migration 81). */
async function keptAsked(formId: number): Promise<Done | null> {
  try {
    const rows = await db.select({ userId: feedbackAsked.userId, type: feedbackAsked.targetType, id: feedbackAsked.targetId }).from(feedbackAsked).where(eq(feedbackAsked.formId, formId));
    return rows.length > 0 ? groupKeys(rows) : null;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** Keeps who is asked: today's students, teachers and subjects, and everything already answered. */
async function keepAsked(tx: Tx, form: FormScope, live: Person[], done: Done) {
  const rows = new Map<string, typeof feedbackAsked.$inferInsert>();
  const add = (userId: number, key: string) => {
    const t = parseTargetKey(key)!;
    rows.set(`${userId}:${key}`, { formId: form.formId, userId, targetType: t.type, targetId: t.id });
  };
  for (const p of live) for (const t of p.targets) add(p.userId, t.key);
  for (const [userId, keys] of done) for (const key of keys) add(userId, key);
  try {
    await tx.delete(feedbackAsked).where(eq(feedbackAsked.formId, form.formId));
    const all = [...rows.values()];
    for (let i = 0; i < all.length; i += 1000) await tx.insert(feedbackAsked).values(all.slice(i, i + 1000));
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
}

/** Who was asked: as kept once the form has closed, as the college is today before that. */
async function loadAsked(form: FormHeader) {
  const [kept, live, done] = await Promise.all([isFinished(form.phase) ? keptAsked(form.formId) : null, liveAsked(form), submittedKeys(form.formId)]);
  const asked: Done = kept ?? new Map(live.map((p) => [p.userId, new Set(p.targets.map((t) => t.key))]));
  for (const [userId, keys] of done) asked.set(userId, new Set([...(asked.get(userId) ?? []), ...keys]));
  const known = new Map<number, Omit<Person, "targets">>(live.map((p) => [p.userId, p]));
  const missing = [...asked.keys()].filter((id) => !known.has(id));
  if (missing.length > 0) {
    // Somebody who has left since.
    const rows = await db
      .select({ userId: student.userId, name: student.name, admissionNo: student.admissionNo, batchName: batch.name })
      .from(student)
      .leftJoin(enrollment, and(eq(enrollment.studentId, student.studentId), eq(enrollment.ayId, form.ayId)))
      .leftJoin(batch, eq(batch.batchId, enrollment.batchId))
      .where(inArray(student.userId, missing));
    for (const r of rows) known.set(r.userId!, { ...r, userId: r.userId!, batchName: r.batchName ?? "Other" });
  }
  const people: Array<AskedPerson & { name: string; admissionNo: string }> = [...asked].map(([userId, keys]) => {
    const p = known.get(userId);
    return { userId, batchName: p?.batchName ?? "Other", name: p?.name ?? "", admissionNo: p?.admissionNo ?? "", targets: [...keys] };
  });
  return { people, done, live };
}

/** The counts of many forms: closed ones from what was kept, in one query. */
async function getCounts(forms: FormHeader[]): Promise<Map<number, Counts>> {
  const out = new Map<number, Counts>();
  const finished = forms.filter((f) => isFinished(f.phase)).map((f) => f.formId);
  if (finished.length > 0) {
    try {
      const [rows] = await db.execute(sql`
        SELECT form_id AS formId, COUNT(*) AS students, SUM(done = asked) AS finished, SUM(done > 0 AND done < asked) AS started, SUM(asked) AS asked, SUM(done) AS answered
        FROM (
          SELECT a.form_id, a.user_id, COUNT(*) AS asked, COUNT(s.user_id) AS done
          FROM feedback_asked a
          LEFT JOIN feedback_submission s ON s.form_id = a.form_id AND s.user_id = a.user_id AND s.target_type = a.target_type AND s.target_id = a.target_id
          WHERE a.form_id IN ${finished}
          GROUP BY a.form_id, a.user_id
        ) x
        GROUP BY form_id`);
      for (const r of rows as unknown as Array<Record<keyof Counts | "formId", number | string>>) {
        out.set(Number(r.formId), { students: Number(r.students), finished: Number(r.finished), started: Number(r.started), asked: Number(r.asked), answered: Number(r.answered) });
      }
    } catch (e) {
      if (!isPendingMigration(e)) throw e;
    }
  }
  for (const f of forms.filter((x) => !out.has(x.formId))) {
    const { people, done } = await loadAsked(f);
    out.set(f.formId, countAnswers(people, done));
  }
  return out;
}

async function countWithoutLogin(form: FormScope): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`COUNT(DISTINCT ${student.studentId})` })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .where(and(inScope(form), isNull(student.userId)));
  return Number(r?.n ?? 0);
}

const REMIND = "feedback.form.remind";

async function lastReminder(formId: number, exec: Pick<typeof db, "select"> = db): Promise<string | null> {
  const [r] = await exec
    .select({ at: auditLog.occurredAt })
    .from(auditLog)
    .where(and(eq(auditLog.entityName, "feedback_form"), eq(auditLog.entityId, String(formId)), eq(auditLog.action, REMIND)))
    .orderBy(desc(auditLog.logId))
    .limit(1);
  return r?.at ?? null;
}

/** The college's day of a saved time (UTC). */
export const istDay = (utc: string) => todayKolkataIso(new Date(`${utc.replace(" ", "T")}Z`));

/** The "Answered" tab: counts per batch, and names only when the form keeps names. */
export async function getFormProgress(form: FormHeader) {
  const open = !isFinished(form.phase);
  const [{ people, done }, withoutLogin, reminded] = await Promise.all([loadAsked(form), open ? countWithoutLogin(form) : 0, lastReminder(form.formId)]);
  const left = (p: AskedPerson) => p.targets.filter((t) => !done.get(p.userId)?.has(t)).length;
  return {
    counts: countAnswers(people, done),
    batches: countByBatch(people, done),
    withoutLogin,
    remindedOn: reminded ? istDay(reminded) : null,
    pending: form.isAnonymous
      ? []
      : people
          .filter((p) => left(p) > 0)
          .map((p) => ({ userId: p.userId, name: p.name, admissionNo: p.admissionNo, batchName: p.batchName, left: left(p), asked: p.targets.length }))
          .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** What publishing would do: who is asked about how much, and why it can't be done yet. */
export async function getPublishPreview(form: FormHeader) {
  const [live, withoutLogin, questions, closedBatch] = await Promise.all([liveAsked(form), countWithoutLogin(form), getQuestions(form.formId), form.batchId ? closedBatchProblem(form.batchId) : null]);
  const able = live.filter((p) => p.targets.length > 0);
  const targets = new Set(able.flatMap((p) => p.targets.map((t) => t.key))).size;
  const problem =
    closedBatch ??
    publishError({ activeQuestions: questions.length, opensOn: form.opensOn, closesOn: form.closesOn, today: todayKolkataIso() }) ??
    (able.length > 0
      ? null
      : live.length > 0
      ? form.formType === "faculty"
        ? "These students have no teachers yet. Assign them in Academics, Subjects & Teachers."
        : "These students have no subjects this year yet. Add them in Academics, Subjects & Teachers."
      : withoutLogin > 0
      ? "None of these students has a login yet, so nobody could answer."
      : "There are no students to ask.");
  return { students: able.length, nothingToAnswer: live.length - able.length, targets, withoutLogin, problem };
}

// ---- Publishing, closing ----------------------------------------------------------------

export async function publishForm(formId: number, actorUserId: number): Promise<number> {
  return withTransaction(async (tx) => {
    const cur = await lockForm(tx, formId);
    if (cur.status !== "draft") throw new FeedbackError("This form is published already.");
    const form = (await getFormHeader(formId))!;
    const preview = await getPublishPreview(form);
    if (preview.problem) throw new FeedbackError(preview.problem);
    const now = utcNowSql();
    await tx.update(feedbackForm).set({ status: "published", publishedAt: now, publishedBy: actorUserId, updatedAt: now }).where(eq(feedbackForm.formId, formId));
    await keepAsked(tx, form, await liveAsked(form), new Map());
    await recordAudit({ userId: actorUserId, action: "feedback.form.publish", entityName: "feedback_form", entityId: formId, oldValue: { status: "draft" }, newValue: { status: "published", students: preview.students } }, tx);
    return preview.students;
  });
}

/** Back to a draft, to correct it: only while nobody has answered. */
export async function takeBackForm(formId: number, actorUserId: number) {
  await withTransaction(async (tx) => {
    const cur = await lockForm(tx, formId);
    if (cur.status !== "published") throw new FeedbackError("Only a published form can be taken back.");
    const [answered] = await tx.select({ id: feedbackSubmission.submissionId }).from(feedbackSubmission).where(eq(feedbackSubmission.formId, formId)).limit(1);
    if (answered) throw new FeedbackError("A student has answered already. Close the form and use it again as a new one.");
    await tx.update(feedbackForm).set({ status: "draft", publishedAt: null, publishedBy: null, updatedAt: utcNowSql() }).where(eq(feedbackForm.formId, formId));
    try {
      await tx.delete(feedbackAsked).where(eq(feedbackAsked.formId, formId));
    } catch (e) {
      if (!isPendingMigration(e)) throw e;
    }
    await recordAudit({ userId: actorUserId, action: "feedback.form.take_back", entityName: "feedback_form", entityId: formId, oldValue: { status: "published" }, newValue: { status: "draft" } }, tx);
  });
}

export async function closeForm(formId: number, actorUserId: number) {
  await withTransaction(async (tx) => {
    const cur = await lockForm(tx, formId);
    const phase = formPhase(cur, todayKolkataIso());
    if (phase !== "open" && phase !== "scheduled") throw new FeedbackError(phase === "draft" ? "This form is not published yet." : "This form is closed already.");
    const form = (await getFormHeader(formId))!;
    const [live, done] = await Promise.all([liveAsked(form), submittedKeys(formId)]);
    await keepAsked(tx, form, live, done);
    const now = utcNowSql();
    await tx.update(feedbackForm).set({ status: "closed", closedAt: now, closedBy: actorUserId, updatedAt: now }).where(eq(feedbackForm.formId, formId));
    await recordAudit({ userId: actorUserId, action: "feedback.form.close", entityName: "feedback_form", entityId: formId, oldValue: { status: "published" }, newValue: { status: "closed" } }, tx);
  });
}

/** Takes a draft off the list; the row stays. */
export async function deleteDraft(formId: number, actorUserId: number) {
  await withTransaction(async (tx) => {
    const cur = await lockForm(tx, formId);
    if (cur.status !== "draft") throw new FeedbackError("Only a draft can be deleted.");
    await tx.update(feedbackForm).set({ status: "deleted", updatedAt: utcNowSql() }).where(eq(feedbackForm.formId, formId));
    await recordAudit({ userId: actorUserId, action: "feedback.form.delete", entityName: "feedback_form", entityId: formId, oldValue: { status: "draft", title: cur.title }, newValue: { status: "deleted" } }, tx);
  });
}

/** Every morning: open forms follow a change of teachers or students, so the list is right on the day they close. */
export async function keepOpenForms() {
  const rows = await headerQuery().where(eq(feedbackForm.status, "published"));
  const today = todayKolkataIso();
  for (const form of rows.map((r) => toHeader(r, today)).filter((f) => !isFinished(f.phase))) {
    await withTransaction(async (tx) => {
      const cur = await lockForm(tx, form.formId);
      if (cur.status !== "published") return;
      const [live, done] = await Promise.all([liveAsked(form), submittedKeys(form.formId)]);
      await keepAsked(tx, form, live, done);
    });
  }
}

/** A bell message to everybody with something left to answer; once a day. */
export async function remindStudents(formId: number, actorUserId: number): Promise<number> {
  return withTransaction(async (tx) => {
    await lockForm(tx, formId);
    const form = (await getFormHeader(formId))!;
    if (form.phase !== "open") throw new FeedbackError("Reminders go out only while the form is open.");
    const last = await lastReminder(formId, tx);
    if (last && istDay(last) === todayKolkataIso()) throw new FeedbackError("A reminder went out today already. You can send the next one tomorrow.");
    const { people, done } = await loadAsked(form);
    const ids = people.filter((p) => p.targets.some((t) => !done.get(p.userId)?.has(t))).map((p) => p.userId);
    if (ids.length === 0) throw new FeedbackError("Everybody has answered already.");
    const sent = await sendUpdate(
      ids,
      { kind: "feedback.remind", title: `Please answer: ${form.title}`, body: `${form.closesOn ? `It closes on ${formatIndiaDate(form.closesOn)}. ` : ""}${form.isAnonymous ? "Nobody sees your name with your answers." : ""}`, link: `/feedback/my/${formId}` },
      tx,
    );
    if (!sent) throw new FeedbackError("The reminder could not be sent.");
    await recordAudit({ userId: actorUserId, action: REMIND, entityName: "feedback_form", entityId: formId, newValue: { students: ids.length } }, tx);
    return ids.length;
  });
}

// ---- Students ------------------------------------------------------------------

export type MyFormRow = FormHeader & { targets: (Target & { done: boolean })[]; done: number; total: number };

async function myForms(userId: number, formId?: number): Promise<MyFormRow[]> {
  const mine = await db
    .selectDistinct({ ayId: enrollment.ayId })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .where(and(eq(student.userId, userId), inArray(enrollment.status, STUDIED)));
  if (mine.length === 0) return [];
  const today = todayKolkataIso();
  const rows = await headerQuery()
    .where(and(inArray(feedbackForm.status, LIVE), inArray(feedbackForm.ayId, mine.map((m) => m.ayId)), formId ? eq(feedbackForm.formId, formId) : undefined))
    .orderBy(desc(feedbackForm.formId));
  const out: MyFormRow[] = [];
  for (const r of rows) {
    const form = toHeader(r, today);
    const [[me], done] = await Promise.all([liveAsked(form, userId), submittedKeys(form.formId, userId)]);
    if (!me || me.targets.length === 0) continue;
    const targets = me.targets.map((t) => ({ ...t, done: done.get(userId)?.has(t.key) ?? false }));
    out.push({ ...form, targets, done: targets.filter((t) => t.done).length, total: targets.length });
  }
  return out;
}

export async function listMyFeedbackForms(userId: number) {
  return myForms(userId);
}

export async function getMyFeedbackForm(userId: number, formId: number) {
  return (await myForms(userId, formId))[0] ?? null;
}

/** For the bell and the dashboard: open forms with something left to answer. */
export async function countMyPendingFeedback(userId: number): Promise<{ forms: number; items: number }> {
  const forms = (await myForms(userId)).filter((f) => f.phase === "open" && f.done < f.total);
  return { forms: forms.length, items: forms.reduce((s, f) => s + (f.total - f.done), 0) };
}

/** INT UNSIGNED, chosen at random: a running number would tell in which order students answered. */
const randomId = () => randomInt(1, 4_000_000_000);

export async function submitFeedback(input: { userId: number; formId: number; target: string; raw: Record<string, string | undefined> }) {
  const form = await getMyFeedbackForm(input.userId, input.formId);
  if (!form) throw new FeedbackError("This form is not there any more.");
  const target = form.targets.find((x) => x.key === input.target);
  if (!target) throw new FeedbackError("Choose what you are answering about.");
  if (target.done) throw new FeedbackError("You have answered this already.");
  const parsed = parseAnswers(await getQuestions(form.formId), input.raw);
  const now = utcNowSql();
  const save = () =>
    withTransaction(async (tx) => {
      const [cur] = await tx.select().from(feedbackForm).where(eq(feedbackForm.formId, form.formId)).for("share");
      const phase = formPhase(cur, todayKolkataIso());
      if (phase !== "open") throw new FeedbackError(phase === "scheduled" ? "This form is not open yet." : "This form is closed.");
      if ("error" in parsed) throw new FeedbackError(parsed.error);
      try {
        await tx.insert(feedbackSubmission).values({ formId: form.formId, userId: input.userId, targetType: target.type, targetId: target.id, submittedAt: now });
      } catch (e) {
        if (isDuplicate(e)) throw new FeedbackError("You have answered this already.");
        throw e;
      }
      const responseId = randomId();
      await tx.insert(feedbackResponse).values({
        responseId,
        formId: form.formId,
        userId: form.isAnonymous ? null : input.userId,
        targetType: target.type,
        targetId: target.type === "none" ? null : target.id,
        submittedOn: form.isAnonymous ? `${cur.opensOn ?? cur.publishedAt?.slice(0, 10) ?? todayKolkataIso()} 00:00:00` : now,
      });
      await tx.insert(feedbackAnswer).values(parsed.answers.map((a) => ({ answerId: randomId(), responseId, questionId: a.questionId, rating: a.rating, comment: a.comment })));
    });
  for (let tries = 1; ; tries += 1) {
    try {
      await save();
      break;
    } catch (e) {
      // The random number was taken: once more with another.
      if (tries < 4 && isDuplicate(e)) continue;
      throw e;
    }
  }
  return { next: form.targets.find((x) => !x.done && x.key !== target.key) ?? null };
}

// ---- Results -------------------------------------------------------------------

async function targetLabels(type: TargetType, ids: number[], ayId: number): Promise<Map<number, { label: string; detail: string | null }>> {
  const out = new Map<number, { label: string; detail: string | null }>();
  if (ids.length === 0) return out;
  if (type === "offering") {
    const rows = await db
      .select({ id: courseOffering.offeringId, title: course.title, batchName: batch.name })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, courseOffering.ccId))
      .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
      .innerJoin(batch, eq(batch.batchId, courseOffering.batchId))
      .where(inArray(courseOffering.offeringId, ids));
    for (const r of rows) out.set(r.id, { label: r.title, detail: r.batchName });
  } else if (type === "staff") {
    const rows = await db
      .selectDistinct({ id: staff.staffId, name: staff.name, title: course.title })
      .from(staff)
      .leftJoin(offeringFaculty, eq(offeringFaculty.staffId, staff.staffId))
      .leftJoin(courseOffering, and(eq(courseOffering.offeringId, offeringFaculty.offeringId), eq(courseOffering.ayId, ayId)))
      .leftJoin(curriculumCourse, eq(curriculumCourse.ccId, courseOffering.ccId))
      .leftJoin(course, eq(course.courseId, curriculumCourse.courseId))
      .where(inArray(staff.staffId, ids))
      .orderBy(asc(course.title));
    for (const r of rows) {
      const old = out.get(r.id)?.detail;
      out.set(r.id, { label: r.name, detail: [old, r.title].filter(Boolean).join(", ") || null });
    }
  }
  return out;
}

/**
 * The results of a closed form, one block per teacher or subject. A block with
 * too few answers holds nothing but its count, so no other figure can give it
 * away. `only`: a teacher's own blocks; those never hold written answers.
 */
export async function getFormResults(form: FormHeader, only?: number[]) {
  const { minResponses } = await getFeedbackConfig();
  const questions = (await getQuestions(form.formId)).filter((q) => !only || q.answerType === "rating");
  if (!isFinished(form.phase)) return { minResponses, questions, blocks: [] as TargetResult[] };
  const type = targetTypeFor(form.formType);
  const [{ people }, answers] = await Promise.all([
    loadAsked(form),
    db
      .select({ responseId: feedbackResponse.responseId, targetId: feedbackResponse.targetId, questionId: feedbackAnswer.questionId, rating: feedbackAnswer.rating, comment: feedbackAnswer.comment, name: student.name })
      .from(feedbackResponse)
      .innerJoin(feedbackAnswer, eq(feedbackAnswer.responseId, feedbackResponse.responseId))
      .leftJoin(student, eq(student.userId, feedbackResponse.userId))
      .where(and(eq(feedbackResponse.formId, form.formId), only ? inArray(feedbackResponse.targetId, only.length ? only : [0]) : undefined)),
  ]);
  const asked = new Map<number, number>();
  for (const p of people) {
    for (const key of p.targets) {
      const id = parseTargetKey(key)!.id;
      if (!only || only.includes(id)) asked.set(id, (asked.get(id) ?? 0) + 1);
    }
  }
  const labels = await targetLabels(type, [...asked.keys()], form.ayId);
  const blocks = [...asked].map(([id, count]): TargetResult => {
    const mine = answers.filter((a) => (a.targetId ?? 0) === id);
    const answered = new Set(mine.map((a) => a.responseId)).size;
    const shown = canShowResults(answered, minResponses);
    const list = shown
      ? questions.map((q) => {
          const given = mine.filter((a) => a.questionId === q.questionId);
          return {
            questionId: q.questionId,
            questionText: q.questionText,
            answerType: q.answerType,
            rating: q.answerType === "rating" ? summarizeRatings(given.map((a) => a.rating ?? 0)) : null,
            // By the alphabet, so the order says nothing about who answered when.
            comments: q.answerType === "text" ? given.flatMap((a) => (a.comment ? [{ text: a.comment, name: a.name }] : [])).sort((a, b) => a.text.localeCompare(b.text)) : [],
          };
        })
      : [];
    return { key: targetKey(type, id), label: type === "none" ? "College" : labels.get(id)?.label ?? "Not found", detail: labels.get(id)?.detail ?? null, asked: count, answered, shown, average: averageOf(list), questions: list };
  });
  return { minResponses, questions, blocks: blocks.sort((a, b) => a.label.localeCompare(b.label) || (a.detail ?? "").localeCompare(b.detail ?? "")) };
}

/** A teacher's own stars: forms about them, and about the subjects they teach. Never written answers. */
export async function getResultsAboutMe(userId: number) {
  const config = await getFeedbackConfig();
  if (!config.shareWithFaculty) return { enabled: false, staffId: null, minResponses: config.minResponses, forms: [] };
  const [me] = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  if (!me) return { enabled: true, staffId: null, minResponses: config.minResponses, forms: [] };
  const subjects = (await db.select({ id: offeringFaculty.offeringId }).from(offeringFaculty).where(and(eq(offeringFaculty.staffId, me.staffId), eq(offeringFaculty.isActive, 1)))).map((r) => r.id);
  const today = todayKolkataIso();
  const rows = await headerQuery()
    .where(and(inArray(feedbackForm.status, LIVE), inArray(feedbackForm.formType, ["faculty", "course"])))
    .orderBy(desc(feedbackForm.formId));
  const forms = [];
  for (const form of rows.map((r) => toHeader(r, today)).filter((f) => isFinished(f.phase))) {
    const { blocks } = await getFormResults(form, form.formType === "faculty" ? [me.staffId] : subjects);
    if (blocks.length > 0) forms.push({ form, blocks });
  }
  return { enabled: true, staffId: me.staffId, minResponses: config.minResponses, forms };
}
