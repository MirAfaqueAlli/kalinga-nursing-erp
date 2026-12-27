import type { ExamStage } from "@/lib/exam-schedule-rules";

/** The colour of an exam's status (a class of the sky kit). */
export const STAGE_PILL: Record<ExamStage, "pillGrey" | "pillSky" | "pillAmber" | "pillGreen" | "pillRed"> = {
  draft: "pillAmber",
  coming: "pillSky",
  now: "pillGreen",
  marks: "pillAmber",
  published: "pillGreen",
  cancelled: "pillGrey",
};
