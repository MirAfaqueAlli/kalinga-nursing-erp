/** What an exam can print or give as an Excel file, and who may open it. */
import { asc } from "drizzle-orm";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { categoryPassList } from "@/lib/exam-pass";
import type { CategoryPass } from "@/lib/exam-rules";
import { inOrder } from "@/lib/exam-schedule-rules";
import {
  canUserEnterPaper,
  examRoster,
  getExamHeader,
  getExamPapers,
  getExamResults,
  getHallTicketViews,
  getMarkSheet,
  getMarksheetView,
  getStudentExamOverview,
  previewResults,
  type ExamHeader,
  type ExamPaper,
  type HallTicketView,
  type MarkSheetRow,
  type MarksheetView,
  type ResultRow,
} from "@/lib/exams";
import { getExamInvigilation, type PaperInvigilation } from "@/lib/invigilation";
import { mayOpenExam } from "@/lib/student-access";

export const EXAM_DOCUMENTS = ["timetable", "attendance", "marks", "results", "duties", "tickets", "marksheets"] as const;
export type ExamDocumentName = (typeof EXAM_DOCUMENTS)[number];
export const isExamDocument = (x: unknown): x is ExamDocumentName => (EXAM_DOCUMENTS as readonly unknown[]).includes(x);

type User = { userId: number } & Parameters<typeof hasPermission>[0];
/** A student on an attendance sheet; `sits` is false without a hall ticket. */
export type HallRow = { rollNo: string | null; admissionNo: string; name: string; sits: boolean };

export type ExamDocument = { header: ExamHeader; several: boolean } & (
  | { doc: "timetable"; papers: ExamPaper[] }
  | { doc: "attendance"; sheets: Array<{ paper: ExamPaper; rows: HallRow[] }> }
  | { doc: "marks"; paper: ExamPaper; categories: CategoryPass[]; rows: MarkSheetRow[] }
  | { doc: "results"; papers: ExamPaper[]; rows: ResultRow[] }
  | { doc: "duties"; papers: PaperInvigilation[] }
  | { doc: "tickets"; tickets: HallTicketView[] }
  | { doc: "marksheets"; sheets: MarksheetView[] }
);

const LOOK = ["exams.exam.view", "exams.exam.manage", "exams.result.view", "exams.result.publish", "exams.hallticket.manage", "exams.mark.manage"];
const PREPARE = ["exams.result.publish", "exams.exam.manage", "exams.mark.manage"];

/** The document for this person; "forbidden" when it is not theirs, null when there is none. */
export async function openExamDocument(user: User, examId: number, doc: ExamDocumentName, scheduleId: number | null): Promise<ExamDocument | "forbidden" | null> {
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header) return null;
  const papers = (await getExamPapers(examId)).sort(inOrder);
  const base = { header, several: new Set(papers.map((p) => p.examTypeId)).size > 1 };
  const staff = hasAnyPermission(user, LOOK);

  if (!staff) {
    // A student gets the timetable of their own exams, with their own papers.
    if (doc !== "timetable" || !hasPermission(user, "student.self.view")) return "forbidden";
    const mine = (await getStudentExamOverview(user.userId))?.upcoming.find((u) => u.header.examId === examId);
    return mine ? { ...base, doc, papers: mine.papers } : "forbidden";
  }
  if (header.status === "draft" && !hasAnyPermission(user, ["exams.exam.manage", "exams.result.publish"])) return null;
  if (!(await mayOpenExam(user, header))) return "forbidden";

  switch (doc) {
    case "timetable":
      return { ...base, doc, papers };
    case "attendance": {
      if (!hasAnyPermission(user, ["exams.exam.view", "exams.exam.manage", "exams.hallticket.manage"])) return "forbidden";
      const chosen = papers.filter((p) => scheduleId === null || p.scheduleId === scheduleId);
      const held = header.hallTickets ? new Set((await getHallTicketViews(examId)).map((t) => t.student.enrollmentId)) : null;
      const sheets = await Promise.all(
        chosen.map(async (paper) => ({
          paper,
          rows: (await examRoster(db, header, [paper.scheduleId])).map((r) => ({ rollNo: r.rollNo, admissionNo: r.admissionNo, name: r.name, sits: held === null || held.has(r.enrollmentId) })),
        })),
      );
      return { ...base, doc, sheets };
    }
    case "marks": {
      if (!scheduleId) return null;
      const own = await canUserEnterPaper(user.userId, scheduleId, { manage: hasPermission(user, "exams.mark.manage"), enter: hasPermission(user, "exams.mark.enter") });
      if (!own) return "forbidden";
      const sheet = await getMarkSheet(scheduleId);
      return sheet && sheet.paper.examId === examId ? { ...base, doc, paper: sheet.paper, categories: await categoryPassList(), rows: sheet.rows } : null;
    }
    case "results": {
      if (!hasAnyPermission(user, ["exams.result.view", "exams.result.publish", "exams.reevaluation.manage"])) return "forbidden";
      if (header.status === "published") return { ...base, doc, papers, rows: await getExamResults(examId) };
      if ((header.status !== "scheduled" && header.status !== "ongoing") || !hasAnyPermission(user, PREPARE)) return null;
      return { ...base, doc, papers, rows: await previewResults(examId) };
    }
    case "duties": {
      if (!hasAnyPermission(user, ["exams.exam.view", "exams.exam.manage"])) return "forbidden";
      const all = (await getExamInvigilation(examId, header.status)).papers;
      return { ...base, doc, papers: all.sort((a, b) => inOrder(a.paper, b.paper)) };
    }
    case "tickets":
      if (!hasAnyPermission(user, ["exams.exam.view", "exams.hallticket.manage"])) return "forbidden";
      return { ...base, doc, tickets: await getHallTicketViews(examId) };
    case "marksheets": {
      if (!hasAnyPermission(user, ["exams.result.view", "exams.result.publish"])) return "forbidden";
      if (header.status !== "published") return null;
      // A result on hold is not handed over.
      const ids = (await getExamResults(examId)).flatMap((r) => (r.marksheetId && !r.withheldAt ? [r.marksheetId] : []));
      const sheets: MarksheetView[] = [];
      for (let i = 0; i < ids.length; i += 5) sheets.push(...(await Promise.all(ids.slice(i, i + 5).map(getMarksheetView))).flatMap((x) => (x ? [x] : [])));
      return { ...base, doc, sheets };
    }
  }
}

export async function collegeName(): Promise<string> {
  const [row] = await db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1);
  return row?.name ?? "";
}
