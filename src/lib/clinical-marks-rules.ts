/**
 * Practical internal marks worked out from clinical records (C16i).
 * Pure rules: no database access.
 *
 * A student's clinical evaluations and marked case studies, from signed-off
 * postings linked to the course, are averaged as percentages and weighted by the
 * split. The result is only offered to the teacher; saving stays with them.
 */

export type ClinicalSplit = { evaluation: number; caseStudies: number };

export type ClinicalMarksConfig = {
  enabled: boolean;
  /** Name of the exam type whose papers take clinical marks. */
  examType: string;
  roundToWhole: boolean;
  split: ClinicalSplit;
  /** Courses with a split of their own, by curriculum course id. */
  courses: Record<string, ClinicalSplit>;
};

export const CLINICAL_MARKS_SETTING = "exams.clinical_marks";

export const DEFAULT_CLINICAL_MARKS: ClinicalMarksConfig = {
  enabled: true,
  examType: "Internal Assessment (Practical)",
  roundToWhole: true,
  split: { evaluation: 60, caseStudies: 40 },
  courses: {},
};

/** Why a split cannot be used, or null. */
export function splitError(s: ClinicalSplit): string | null {
  for (const v of [s.evaluation, s.caseStudies]) {
    if (!Number.isInteger(v) || v < 0 || v > 100) return "Percentages must be whole numbers from 0 to 100.";
  }
  return s.evaluation + s.caseStudies === 100 ? null : "The two percentages must add up to 100.";
}

function asSplit(raw: unknown): ClinicalSplit | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { evaluation, caseStudies } = raw as Record<string, unknown>;
  if (typeof evaluation !== "number" || typeof caseStudies !== "number") return null;
  const split = { evaluation, caseStudies };
  return splitError(split) ? null : split;
}

/** The setting can also be edited by hand as JSON, so anything unusable falls back to the default. */
export function parseClinicalMarksConfig(raw: unknown): ClinicalMarksConfig {
  const d = DEFAULT_CLINICAL_MARKS;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return d;
  const r = raw as Record<string, unknown>;
  const courses: Record<string, ClinicalSplit> = {};
  if (typeof r.courses === "object" && r.courses !== null) {
    for (const [id, value] of Object.entries(r.courses)) {
      const split = asSplit(value);
      if (split && /^\d+$/.test(id)) courses[id] = split;
    }
  }
  return {
    enabled: typeof r.enabled === "boolean" ? r.enabled : d.enabled,
    examType: typeof r.examType === "string" && r.examType.trim() ? r.examType.trim() : d.examType,
    roundToWhole: typeof r.roundToWhole === "boolean" ? r.roundToWhole : d.roundToWhole,
    split: asSplit(r.split) ?? d.split,
    courses,
  };
}

export function splitForCourse(cfg: ClinicalMarksConfig, ccId: number): ClinicalSplit {
  return cfg.courses[String(ccId)] ?? cfg.split;
}

/**
 * Reads the two percentage boxes of a form. Both blank means "no split of its
 * own" (null); anything else must be a valid split.
 */
export function readSplit(evaluation: string, caseStudies: string): { split: ClinicalSplit | null } | { error: string } {
  const [a, b] = [evaluation.trim(), caseStudies.trim()];
  if (!a && !b) return { split: null };
  if (!a || !b) return { error: "Fill in both percentages, or leave both blank." };
  const split = { evaluation: Number(a), caseStudies: Number(b) };
  const error = splitError(split);
  return error ? { error } : { split };
}

export type Score = { score: number; max: number };

/** One posting linked to the course. */
export type PostingMarks = {
  signedOff: boolean;
  evaluation: Score | null;
  markedWork: Score[];
  /** Case studies awaiting marks or back with the student. */
  openWork: number;
};

export type ClinicalMark = {
  /** The mark out of the paper's maximum; null while something is missing. */
  mark: number | null;
  evaluationPercent: number | null;
  caseStudyPercent: number | null;
  /** What has to be recorded before a mark can be worked out. */
  missing: string[];
  /** Postings that have started but are not signed off, so are left out. */
  notSignedOff: number;
};

function averagePercent(scores: readonly Score[]): number | null {
  const usable = scores.filter((s) => s.max > 0);
  if (usable.length === 0) return null;
  return usable.reduce((sum, s) => sum + (s.score / s.max) * 100, 0) / usable.length;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Works out one student's mark. A missing part is never counted as zero: the
 * teacher is told what is missing and decides.
 */
export function clinicalMark(params: {
  postings: readonly PostingMarks[];
  split: ClinicalSplit;
  maxMarks: number;
  roundToWhole: boolean;
}): ClinicalMark {
  const { split } = params;
  const signed = params.postings.filter((p) => p.signedOff);
  const evaluations = signed.flatMap((p) => (p.evaluation && p.evaluation.max > 0 ? [p.evaluation] : []));
  const evaluationPercent = averagePercent(evaluations);
  const caseStudyPercent = averagePercent(signed.flatMap((p) => p.markedWork));

  const missing: string[] = [];
  if (signed.length === 0) {
    missing.push("No signed-off rotation for this course");
  } else {
    const unevaluated = signed.length - evaluations.length;
    if (split.evaluation > 0 && unevaluated > 0) {
      missing.push(unevaluated === 1 ? "A rotation has no evaluation" : `${unevaluated} rotations have no evaluation`);
    }
    if (split.caseStudies > 0) {
      const open = signed.reduce((sum, p) => sum + p.openWork, 0);
      if (open > 0) missing.push(open === 1 ? "A case study is not marked yet" : `${open} case studies are not marked yet`);
      else if (caseStudyPercent === null) missing.push("No marked case study");
    }
  }

  let mark: number | null = null;
  if (missing.length === 0) {
    const percent = ((evaluationPercent ?? 0) * split.evaluation + (caseStudyPercent ?? 0) * split.caseStudies) / 100;
    const exact = round2((percent * params.maxMarks) / 100);
    mark = Math.min(params.roundToWhole ? Math.round(exact) : exact, params.maxMarks);
  }
  return {
    mark,
    evaluationPercent: evaluationPercent === null ? null : round2(evaluationPercent),
    caseStudyPercent: caseStudyPercent === null ? null : round2(caseStudyPercent),
    missing,
    notSignedOff: params.postings.length - signed.length,
  };
}

/** "evaluation 80%, case studies 70%": the parts that count, for the mark sheet and the saved remark. */
export function clinicalMarkParts(m: ClinicalMark, split: ClinicalSplit): string {
  return [
    split.evaluation > 0 && m.evaluationPercent !== null ? `evaluation ${m.evaluationPercent}%` : "",
    split.caseStudies > 0 && m.caseStudyPercent !== null ? `case studies ${m.caseStudyPercent}%` : "",
  ]
    .filter(Boolean)
    .join(", ");
}
