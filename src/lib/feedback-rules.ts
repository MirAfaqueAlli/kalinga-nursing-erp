/**
 * Feedback forms: pure rules (no database). Unit-tested in
 * __tests__/feedback-rules.test.ts.
 */

import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

export const FEEDBACK_TYPES = ["faculty", "course", "general"] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const FEEDBACK_TYPE_LABELS: Record<FeedbackType, string> = {
  faculty: "Teachers",
  course: "Subjects",
  general: "College",
};

/** How often a student answers, per kind of form. */
export const FEEDBACK_TYPE_HELP: Record<FeedbackType, string> = {
  faculty: "Answered once for each of the student's teachers",
  course: "Answered once for each of the student's subjects",
  general: "Answered once",
};

/** What one row of the results is called. */
export const TARGET_WORD: Record<FeedbackType, string> = { faculty: "Teacher", course: "Subject", general: "College" };

export type AnswerType = "rating" | "text";
export const ANSWER_LABELS: Record<AnswerType, string> = { rating: "1 to 5 stars", text: "Written answer" };
export type NewQuestion = { text: string; answerType: AnswerType; isRequired: boolean };

const ask = (stars: string[], written: string): NewQuestion[] => [
  ...stars.map((text) => ({ text, answerType: "rating" as const, isRequired: true })),
  { text: written, answerType: "text", isRequired: false },
];

/** A start for a new form; every question can be changed or removed before publishing. */
export const READY_QUESTIONS: Record<FeedbackType, NewQuestion[]> = {
  faculty: ask(
    [
      "Explains the subject clearly",
      "Comes to class on time and regularly",
      "Comes to class well prepared",
      "Answers students' questions patiently",
      "Links the lesson to the care of patients",
      "Treats all students fairly",
    ],
    "What should this teacher keep doing or do better?",
  ),
  course: ask(
    [
      "The subject was easy to follow",
      "The syllabus was covered at a good pace",
      "The notes and books were helpful",
      "Practical and lab work helped me learn",
      "I feel ready for the exam in this subject",
    ],
    "What would make this subject better?",
  ),
  general: ask(
    [
      "Classrooms are clean and comfortable",
      "Labs have what we need to practise",
      "The library is useful",
      "The office helps students quickly",
      "I feel safe and respected in the college",
    ],
    "What should the college improve first?",
  ),
};

export type TargetType = "none" | "offering" | "staff";

export function isFeedbackType(v: unknown): v is FeedbackType {
  return typeof v === "string" && (FEEDBACK_TYPES as readonly string[]).includes(v);
}

export function targetTypeFor(type: FeedbackType): TargetType {
  if (type === "course") return "offering";
  if (type === "faculty") return "staff";
  return "none";
}

export const RATING_LABELS: Record<number, string> = { 1: "Poor", 2: "Fair", 3: "Good", 4: "Very good", 5: "Excellent" };

export type FormPhase = "draft" | "scheduled" | "open" | "ended" | "closed";

export const FORM_PHASE_LABELS: Record<FormPhase, string> = {
  draft: "Draft",
  scheduled: "Opens later",
  open: "Open",
  ended: "Closed",
  closed: "Closed",
};

/** Where a form stands today. A published form past its closing date counts as ended. */
export function formPhase(f: { status: string; opensOn: string | null; closesOn: string | null }, today: string): FormPhase {
  if (f.status === "draft") return "draft";
  if (f.status === "closed") return "closed";
  if (f.opensOn && f.opensOn > today) return "scheduled";
  if (f.closesOn && f.closesOn < today) return "ended";
  return "open";
}

/** The state a list can be filtered by: a form that ran out and one closed by hand are both closed. */
export const PHASE_FILTERS = ["draft", "scheduled", "open", "closed"] as const;
export type PhaseFilter = (typeof PHASE_FILTERS)[number];
export function phaseFilterOf(phase: FormPhase): PhaseFilter {
  return phase === "ended" ? "closed" : phase;
}

/** Results open, for everybody, once nobody can answer any more. */
export function isFinished(phase: FormPhase): boolean {
  return phase === "closed" || phase === "ended";
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function formDetailsError(i: { title: string; opensOn: string | null; closesOn: string | null }): string | null {
  const t = i.title.trim();
  if (t.length < 5) return "Give the form a name of at least 5 letters.";
  if (t.length > 150) return "The name is too long.";
  if (i.opensOn && !ISO.test(i.opensOn)) return "Enter a real opening date.";
  if (i.closesOn && !ISO.test(i.closesOn)) return "Enter a real closing date.";
  if (i.opensOn && i.closesOn && i.closesOn < i.opensOn) return "The form closes before it opens.";
  return null;
}

export function publishError(i: { activeQuestions: number; opensOn: string | null; closesOn: string | null; today: string }): string | null {
  if (i.activeQuestions === 0) return "Add at least one question first.";
  if (!i.closesOn) return "Set a closing date first (Change).";
  if (i.closesOn < i.today) return "The closing date has already passed.";
  if (i.opensOn && i.closesOn < i.opensOn) return "The form closes before it opens.";
  return null;
}

export const MAX_QUESTIONS = 40;

/** "1. ", "2) ", "- " or "• " before a question; never a number that belongs to it ("2 hours…"). */
const LIST_MARK = /^(?:[-*•]+\s*|\d{1,2}[.)]\s*(?=\D))/;

/** One question per line. */
export function parseQuestionLines(text: string, existing: number): { questions: string[] } | { error: string } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(LIST_MARK, "").trim())
    .filter(Boolean);
  if (lines.length === 0) return { error: "Type at least one question." };
  for (const l of lines) {
    const why = questionError(l);
    if (why) return { error: why };
  }
  if (existing + lines.length > MAX_QUESTIONS) return { error: `A form can have at most ${MAX_QUESTIONS} questions.` };
  return { questions: lines };
}

export function questionError(text: string): string | null {
  if (text.length < 5) return "A question needs at least 5 letters.";
  return text.length > 500 ? "Keep a question under 500 letters." : null;
}

export type QuestionDef = { questionId: number; answerType: string; isRequired: boolean; questionText: string };
export type ParsedAnswer = { questionId: number; rating: number | null; comment: string | null };

/** Answers posted as `q<questionId>`; ratings 1–5, text up to 2000 characters. */
export function parseAnswers(questions: QuestionDef[], raw: Record<string, string | undefined>): { answers: ParsedAnswer[] } | { error: string } {
  const answers: ParsedAnswer[] = [];
  for (const q of questions) {
    const v = (raw[`q${q.questionId}`] ?? "").trim();
    if (q.answerType === "rating") {
      if (!v) {
        if (q.isRequired) return { error: `Give stars for "${q.questionText.slice(0, 60)}".` };
        continue;
      }
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 5) return { error: "Stars go from 1 to 5." };
      answers.push({ questionId: q.questionId, rating: n, comment: null });
    } else {
      if (!v) {
        if (q.isRequired) return { error: `Answer "${q.questionText.slice(0, 60)}".` };
        continue;
      }
      if (v.length > 2000) return { error: "Keep written answers under 2000 characters." };
      answers.push({ questionId: q.questionId, rating: null, comment: v });
    }
  }
  if (answers.length === 0) return { error: "Answer at least one question." };
  return { answers };
}

export type RatingSummary = { count: number; average: number | null; distribution: [number, number, number, number, number] };

export function summarizeRatings(ratings: number[]): RatingSummary {
  const distribution: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let sum = 0;
  let count = 0;
  for (const r of ratings) {
    if (!Number.isInteger(r) || r < 1 || r > 5) continue;
    distribution[r - 1] += 1;
    sum += r;
    count += 1;
  }
  return { count, average: count ? Math.round((sum / count) * 100) / 100 : null, distribution };
}

/** Results for a target are shown only once enough people responded, so nobody can be singled out. */
export function canShowResults(responses: number, minResponses: number): boolean {
  return responses >= Math.max(1, minResponses);
}

export function targetKey(type: TargetType, id: number): string {
  return type === "none" ? "none" : `${type}-${id}`;
}

export function parseTargetKey(key: string | null | undefined): { type: TargetType; id: number } | null {
  if (!key || key === "none") return key === "none" ? { type: "none", id: 0 } : null;
  const m = /^(offering|staff)-(\d+)$/.exec(key);
  if (!m) return null;
  return { type: m[1] as TargetType, id: Number(m[2]) };
}

// ---- How many answered -------------------------------------------------------

export type AskedPerson = { userId: number; batchName: string; targets: string[] };
export type Counts = { students: number; finished: number; started: number; asked: number; answered: number };

/** Counts students and their answers; `done` holds what each student has answered. */
export function countAnswers(people: readonly AskedPerson[], done: ReadonlyMap<number, ReadonlySet<string>>): Counts {
  const c: Counts = { students: 0, finished: 0, started: 0, asked: 0, answered: 0 };
  for (const p of people) {
    if (p.targets.length === 0) continue;
    const got = p.targets.filter((t) => done.get(p.userId)?.has(t)).length;
    c.students += 1;
    c.asked += p.targets.length;
    c.answered += got;
    if (got === p.targets.length) c.finished += 1;
    else if (got > 0) c.started += 1;
  }
  return c;
}

/** The same per batch, in the order of their names. */
export function countByBatch(people: readonly AskedPerson[], done: ReadonlyMap<number, ReadonlySet<string>>): Array<Counts & { batchName: string }> {
  const batches = new Map<string, AskedPerson[]>();
  for (const p of people) if (p.targets.length > 0) batches.set(p.batchName, [...(batches.get(p.batchName) ?? []), p]);
  return [...batches].sort(([a], [b]) => a.localeCompare(b)).map(([batchName, list]) => ({ batchName, ...countAnswers(list, done) }));
}

// ---- Results -------------------------------------------------------------------

export type Comment = { text: string; name: string | null };
export type QuestionResult = { questionId: number; questionText: string; answerType: string; rating: RatingSummary | null; comments: Comment[] };
export type TargetResult = {
  key: string;
  label: string;
  detail: string | null;
  asked: number;
  answered: number;
  /** Too few answered: nothing of it may be shown, not even inside another figure. */
  shown: boolean;
  average: number | null;
  questions: QuestionResult[];
};

/** The average of all stars given to one teacher, one subject or the college. */
export function averageOf(questions: ReadonlyArray<{ rating: RatingSummary | null }>): number | null {
  const all = questions.flatMap((q) => (q.rating ? q.rating.distribution.flatMap((n, i) => Array<number>(n).fill(i + 1)) : []));
  return summarizeRatings(all).average;
}

/** The average of a whole form, only from what may be shown. */
export function overallAverage(blocks: ReadonlyArray<Pick<TargetResult, "shown" | "questions">>): number | null {
  return averageOf(blocks.filter((b) => b.shown).flatMap((b) => b.questions));
}

export const stars = (n: number | null) => (n === null ? "–" : n.toFixed(1));

/** The results as an Excel sheet: a row per teacher or subject, then the written answers. */
export function resultSheet(p: { college: string; title: string; about: FeedbackType; audience: string; blocks: readonly TargetResult[]; questions: ReadonlyArray<{ questionId: number; questionText: string; answerType: string }> }): XlsxSheet {
  const rated = p.questions.filter((q) => q.answerType === "rating");
  const word = TARGET_WORD[p.about];
  const rows: XlsxCell[][] = [
    [p.college],
    [`${p.title}, ${p.audience}`],
    [],
    [word, ...(p.about === "general" ? [] : [p.about === "course" ? "Batch" : "Subjects"]), "Asked", "Answered", "Average stars", ...rated.map((q) => q.questionText)],
  ];
  const of = (b: TargetResult, id: number) => b.questions.find((q) => q.questionId === id);
  for (const b of p.blocks) {
    const name = p.about === "general" ? [b.label] : [b.label, b.detail];
    rows.push([...name, b.asked, b.answered, ...(b.shown ? [b.average, ...rated.map((q) => of(b, q.questionId)?.rating?.average ?? null)] : ["Too few answers to show"])]);
  }
  const bold = [0, 1];
  const written = p.questions.filter((q) => q.answerType === "text");
  const comments = p.blocks.flatMap((b) => written.flatMap((q) => (of(b, q.questionId)?.comments ?? []).map((c): XlsxCell[] => [b.label, q.questionText, c.text, c.name])));
  if (comments.length > 0) {
    rows.push([], [word, "Question", "Written answer", ...(comments.some((c) => c[3]) ? ["Student"] : [])], ...comments);
    bold.push(rows.length - comments.length - 1);
  }
  return { name: "Results", rows, bold, wrap: [3], widths: [30, 34, 14, 14, 16, ...rated.map(() => 18)] };
}
