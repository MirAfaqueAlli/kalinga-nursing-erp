/**
 * Practical internal marks from clinical records (C16i): the configuration and
 * the figures shown on a mark sheet. Reads only; C14 `saveMarks` writes marks.
 */

import { and, asc, eq, inArray, lte, ne } from "drizzle-orm";

import { db } from "@/db";
import {
  assessmentComponent,
  caseStudy,
  clinicalEvaluation,
  clinicalPosting,
  clinicalRotation,
  course,
  curriculumCourse,
  examType,
  programme,
} from "@/db/schema";
import {
  CLINICAL_MARKS_SETTING,
  clinicalMark,
  parseClinicalMarksConfig,
  splitForCourse,
  type ClinicalMark,
  type ClinicalMarksConfig,
  type ClinicalSplit,
  type PostingMarks,
} from "@/lib/clinical-marks-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getSetting } from "@/lib/settings";

export async function getClinicalMarksConfig(): Promise<ClinicalMarksConfig> {
  return parseClinicalMarksConfig(await getSetting<unknown>(CLINICAL_MARKS_SETTING, null));
}

export async function listExamTypeNames(): Promise<string[]> {
  const rows = await db.select({ name: examType.name }).from(examType).where(eq(examType.isActive, 1)).orderBy(asc(examType.name));
  return rows.map((r) => r.name);
}

export type ClinicalMarksCourse = {
  ccId: number;
  programmeName: string;
  yearNo: number;
  code: string;
  title: string;
  maxMarks: number;
};

/** Courses whose curriculum has a paper of this exam type. */
export async function listClinicalMarksCourses(examTypeName: string): Promise<ClinicalMarksCourse[]> {
  return db
    .select({
      ccId: curriculumCourse.ccId,
      programmeName: programme.name,
      yearNo: curriculumCourse.yearNo,
      code: course.code,
      title: course.title,
      maxMarks: assessmentComponent.maxMarks,
    })
    .from(assessmentComponent)
    .innerJoin(examType, eq(examType.examTypeId, assessmentComponent.examTypeId))
    .innerJoin(curriculumCourse, eq(curriculumCourse.ccId, assessmentComponent.ccId))
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .innerJoin(programme, eq(programme.programmeId, curriculumCourse.programmeId))
    .where(and(eq(examType.name, examTypeName), eq(assessmentComponent.isActive, 1), eq(curriculumCourse.isActive, 1)))
    .orderBy(asc(programme.name), asc(curriculumCourse.yearNo), asc(curriculumCourse.sortOrder), asc(course.code));
}

/** Started postings of these students on rotations linked to the course, with their marks. */
async function loadPostings(ccId: number, enrollmentIds: number[]): Promise<Map<number, PostingMarks[]>> {
  const out = new Map<number, PostingMarks[]>();
  if (enrollmentIds.length === 0) return out;
  const postings = await db
    .select({
      postingId: clinicalPosting.postingId,
      enrollmentId: clinicalPosting.enrollmentId,
      status: clinicalPosting.status,
      score: clinicalEvaluation.score,
      maxScore: clinicalEvaluation.maxScore,
    })
    .from(clinicalPosting)
    .innerJoin(clinicalRotation, eq(clinicalRotation.rotationId, clinicalPosting.rotationId))
    .leftJoin(clinicalEvaluation, eq(clinicalEvaluation.postingId, clinicalPosting.postingId))
    .where(
      and(
        eq(clinicalRotation.ccId, ccId),
        inArray(clinicalPosting.enrollmentId, enrollmentIds),
        inArray(clinicalPosting.status, ["active", "completed"]),
        lte(clinicalPosting.startDate, todayKolkataIso()),
      ),
    );
  if (postings.length === 0) return out;
  const work = await db
    .select({
      postingId: caseStudy.postingId,
      status: caseStudy.status,
      marks: caseStudy.marks,
      maxMarks: caseStudy.maxMarks,
    })
    .from(caseStudy)
    .where(and(inArray(caseStudy.postingId, postings.map((p) => p.postingId)), ne(caseStudy.status, "withdrawn")));
  for (const p of postings) {
    const own = work.filter((w) => w.postingId === p.postingId);
    const marked = own.filter((w) => w.status === "marked" && w.marks !== null && w.maxMarks !== null);
    const entry: PostingMarks = {
      signedOff: p.status === "completed",
      evaluation: p.score !== null && p.maxScore !== null ? { score: Number(p.score), max: Number(p.maxScore) } : null,
      markedWork: marked.map((w) => ({ score: Number(w.marks), max: Number(w.maxMarks) })),
      openWork: own.length - marked.length,
    };
    out.set(p.enrollmentId, [...(out.get(p.enrollmentId) ?? []), entry]);
  }
  return out;
}

export type PaperClinicalMarks = { split: ClinicalSplit; marks: Map<number, ClinicalMark> };

/**
 * Each student's mark from clinical records for an exam paper, or null when the
 * paper does not take them: switched off, another exam type, or a supplementary
 * exam (which is sat again).
 */
export async function getClinicalMarksForPaper(params: {
  componentId: number | null;
  examKind: string;
  maxMarks: number;
  enrollmentIds: number[];
}): Promise<PaperClinicalMarks | null> {
  if (params.componentId === null || params.examKind === "supplementary") return null;
  const cfg = await getClinicalMarksConfig();
  if (!cfg.enabled) return null;
  const [component] = await db
    .select({ ccId: assessmentComponent.ccId, examType: examType.name })
    .from(assessmentComponent)
    .innerJoin(examType, eq(examType.examTypeId, assessmentComponent.examTypeId))
    .where(eq(assessmentComponent.componentId, params.componentId));
  if (!component || component.examType !== cfg.examType) return null;
  const split = splitForCourse(cfg, component.ccId);
  const postings = await loadPostings(component.ccId, params.enrollmentIds);
  return {
    split,
    marks: new Map(
      params.enrollmentIds.map((id) => [
        id,
        clinicalMark({
          postings: postings.get(id) ?? [],
          split,
          maxMarks: params.maxMarks,
          roundToWhole: cfg.roundToWhole,
        }),
      ]),
    ),
  };
}
