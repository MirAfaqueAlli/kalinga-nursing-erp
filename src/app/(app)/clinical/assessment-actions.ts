"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission, requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ClinicalError, getRotation, getStaffIdForUser, getStudentIdForUser } from "@/lib/clinical";
import {
  getCaseStudySupervisor,
  resubmitCaseStudy,
  reviewCaseStudy,
  saveEvaluations,
  submitCaseStudy,
  withdrawCaseStudy,
  type EvaluationEntry,
} from "@/lib/clinical-assessment";
import { canActOnRotation } from "@/lib/clinical-training-rules";
import { ASSESSMENT_DEPARTMENT, batchDeptId, coversDepartment } from "@/lib/department-scope";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";

const ASSESS_PERMS = ["clinical.assessment.record", "clinical.assessment.manage", ASSESSMENT_DEPARTMENT];
const ASSESS_SCOPE = { any: "clinical.assessment.manage", own: ASSESSMENT_DEPARTMENT };

function go(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  redirect(`${clean}${clean.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`);
}
function err(path: string, message: string): never {
  go(path, "error", message);
}
function ok(path: string, message: string): never {
  go(path, "notice", message);
}

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : fallback;
}

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof ClinicalError) return { error: e.message };
    throw e;
  }
}

const str = (formData: FormData, key: string, max: number): string | null => {
  const v = String(formData.get(key) ?? "").trim().slice(0, max);
  return v ? v : null;
};

function revalidateAssessment(rotationId?: number | null) {
  revalidatePath("/clinical");
  revalidatePath("/clinical/my");
  revalidatePath("/clinical/case-studies");
  if (rotationId) {
    revalidatePath(`/clinical/rotations/${rotationId}`);
    revalidatePath(`/clinical/rotations/${rotationId}/evaluations`);
  }
}

// ---- Student -----------------------------------------------------------------

const MY = "/clinical/my";

async function requireStudent() {
  const session = await requireAuth();
  const studentId = await getStudentIdForUser(session.userId);
  if (!studentId) err(MY, "Only students submit clinical work.");
  return { session, studentId };
}

async function saveWorkFile(formData: FormData): Promise<string | null> {
  const file = formData.get("file");
  if (!isUploadFile(file)) return null;
  try {
    return await saveUploadedFile({ file, subdir: "clinical-work", allowedMimeTypes: DOCUMENT_MIME_TYPES });
  } catch (e) {
    err(MY, e instanceof Error ? e.message : "The file could not be saved.");
  }
}

export async function submitCaseStudyAction(formData: FormData): Promise<void> {
  const { session, studentId } = await requireStudent();
  const postingId = Number(formData.get("postingId"));
  if (!Number.isInteger(postingId) || postingId <= 0) err(MY, "Choose the posting.");
  const workType = String(formData.get("workType") ?? "").trim();
  if (!workType) err(MY, "Choose the kind of work.");
  const title = String(formData.get("title") ?? "");
  const note = str(formData, "note", 1000);
  const fileUrl = await saveWorkFile(formData);
  const result = await attempt(() =>
    submitCaseStudy({ studentId, userId: session.userId, postingId, workType, title, note, fileUrl }),
  );
  if ("error" in result) err(MY, result.error);
  revalidateAssessment();
  ok(MY, "Submitted. Your instructor will mark it or return it with feedback.");
}

export async function resubmitCaseStudyAction(formData: FormData): Promise<void> {
  const { session, studentId } = await requireStudent();
  const caseId = Number(formData.get("caseId"));
  const note = str(formData, "note", 1000);
  const fileUrl = await saveWorkFile(formData);
  const result = await attempt(() => resubmitCaseStudy({ studentId, userId: session.userId, caseId, note, fileUrl }));
  if ("error" in result) err(MY, result.error);
  revalidateAssessment();
  ok(MY, "Revised version submitted.");
}

export async function withdrawCaseStudyAction(formData: FormData): Promise<void> {
  const { session, studentId } = await requireStudent();
  const caseId = Number(formData.get("caseId"));
  const result = await attempt(() => withdrawCaseStudy({ studentId, userId: session.userId, caseId }));
  if ("error" in result) err(MY, result.error);
  revalidateAssessment();
  ok(MY, "Withdrawn.");
}

// ---- Staff -------------------------------------------------------------------

function optionalNumber(raw: FormDataEntryValue | null): number | null | "bad" {
  const v = String(raw ?? "").trim();
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : "bad";
}

export async function reviewCaseStudyAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(ASSESS_PERMS);
  const path = back(formData, "/clinical/case-studies");
  const caseId = Number(formData.get("caseId"));
  const action = String(formData.get("decision") ?? "");
  if (action !== "mark" && action !== "return") err(path, "Choose mark or return.");
  const target = Number.isInteger(caseId) && caseId > 0 ? await getCaseStudySupervisor(caseId) : null;
  if (!target) err(path, "Work not found.");
  const staffId = await getStaffIdForUser(session.userId);
  if (
    !canActOnRotation({
      hasAny: await coversDepartment(session, ASSESS_SCOPE, target.deptId),
      hasOwn: hasPermission(session, "clinical.assessment.record"),
      staffId,
      supervisorStaffId: target.supervisorStaffId,
    })
  ) {
    err(path, "You can mark work only for students on rotations you supervise or of departments you head.");
  }
  const marks = optionalNumber(formData.get("marks"));
  const maxMarks = optionalNumber(formData.get("maxMarks"));
  if (marks === "bad" || maxMarks === "bad") err(path, "Marks must be numbers.");
  const feedback = str(formData, "feedback", 1000);
  const result = await attempt(() =>
    reviewCaseStudy({ caseId, action, marks, maxMarks, feedback, reviewerStaffId: staffId, userId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidateAssessment();
  ok(path, action === "mark" ? "Marks saved." : "Returned to the student for rework.");
}

export async function saveEvaluationsAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(ASSESS_PERMS);
  const rotationId = Number(formData.get("rotationId"));
  const path = `/clinical/rotations/${rotationId}/evaluations`;
  const rotation = Number.isInteger(rotationId) && rotationId > 0 ? await getRotation(rotationId) : null;
  if (!rotation) err("/clinical/rotations", "Rotation not found.");
  const staffId = await getStaffIdForUser(session.userId);
  if (
    !canActOnRotation({
      hasAny: await coversDepartment(session, ASSESS_SCOPE, await batchDeptId(rotation.batchId)),
      hasOwn: hasPermission(session, "clinical.assessment.record"),
      staffId,
      supervisorStaffId: rotation.supervisorStaffId,
    })
  ) {
    err(
      `/clinical/rotations/${rotationId}`,
      "You can record evaluations only for rotations you supervise or of departments you head.",
    );
  }

  const entries: EvaluationEntry[] = [];
  for (const raw of formData.getAll("postingId")) {
    const postingId = Number(raw);
    if (!Number.isInteger(postingId) || postingId <= 0) continue;
    const score = optionalNumber(formData.get(`score_${postingId}`));
    if (score === null) continue;
    const maxScore = optionalNumber(formData.get(`max_${postingId}`));
    if (score === "bad" || maxScore === "bad" || maxScore === null) err(path, "Scores and maximums must be numbers.");
    entries.push({
      postingId,
      score,
      maxScore,
      evalDate: String(formData.get(`date_${postingId}`) ?? "").trim(),
      comments: str(formData, `comments_${postingId}`, 2000),
    });
  }
  if (entries.length === 0) err(path, "Enter a score for at least one student.");

  const result = await attempt(() =>
    saveEvaluations({ rotationId, entries, evaluatorStaffId: staffId, userId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidateAssessment(rotationId);
  const { recorded, updated } = result.value;
  ok(
    path,
    recorded + updated === 0
      ? "Nothing changed."
      : `${recorded ? `${recorded} recorded` : ""}${recorded && updated ? ", " : ""}${updated ? `${updated} updated` : ""}.`,
  );
}
