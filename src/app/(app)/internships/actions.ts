"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAnyPermission, type SessionUser } from "@/lib/auth";
import { enrollmentsInScope, getDepartmentScope, INTERNSHIP_DEPARTMENT } from "@/lib/department-scope";
import {
  InternshipError,
  completeInternship,
  createInternships,
  discontinueInternship,
  extendInternship,
  getInternship,
  updateInternship,
} from "@/lib/internships";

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

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof InternshipError) return { error: e.message };
    throw e;
  }
}

const id = z.coerce.number().int().positive();

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}
function optionalId(formData: FormData, name: string): number | null {
  const n = Number(text(formData, name));
  return Number.isInteger(n) && n > 0 ? n : null;
}

function revalidateInternships(internshipId?: number) {
  revalidatePath("/internships");
  revalidatePath("/internships/my");
  if (internshipId) revalidatePath(`/internships/${internshipId}`);
}

const INTERNSHIP_TASK = ["internship.record.manage", INTERNSHIP_DEPARTMENT];
const NOT_YOUR_INTERNS = "You can manage internships only for students of departments you head.";

/** Every student with `internship.record.manage`; a department head's departments' otherwise. */
async function mayManageInterns(user: SessionUser, enrollmentIds: number[]): Promise<boolean> {
  const scope = await getDepartmentScope(user, { any: "internship.record.manage", own: INTERNSHIP_DEPARTMENT });
  return enrollmentsInScope(scope, enrollmentIds);
}

async function mayManageInternship(user: SessionUser, internshipId: number): Promise<boolean> {
  const i = await getInternship(internshipId);
  return i !== null && (await mayManageInterns(user, [i.enrollmentId]));
}

export async function createInternshipsAction(formData: FormData) {
  const user = await requireAnyPermission(INTERNSHIP_TASK);
  const ccId = id.safeParse(formData.get("ccId"));
  if (!ccId.success) err("/internships/new", "Choose the internship course.");
  const path = `/internships/new?cc=${ccId.data}`;
  const hours = text(formData, "hoursRequired").trim();
  const enrollmentIds = formData
    .getAll("enrollmentId")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (enrollmentIds.length > 0 && !(await mayManageInterns(user, enrollmentIds))) err(path, NOT_YOUR_INTERNS);
  const res = await attempt(() =>
    createInternships({
      ccId: ccId.data,
      enrollmentIds,
      startDate: text(formData, "startDate").trim(),
      endDate: text(formData, "endDate").trim(),
      hoursRequired: hours ? Number(hours) : null,
      mentorStaffId: optionalId(formData, "mentorStaffId"),
      actorUserId: user.userId,
    }),
  );
  if ("error" in res) err(path, res.error);
  revalidateInternships();
  const { created, skipped } = res.value;
  if (created.length === 0) err(path, `No internship records added. ${skipped.join("; ")}`);
  ok(
    "/internships",
    `${created.length} internship record${created.length === 1 ? "" : "s"} added.${skipped.length ? ` Skipped: ${skipped.join("; ")}` : ""}`,
  );
}

export async function updateInternshipAction(formData: FormData) {
  const user = await requireAnyPermission(INTERNSHIP_TASK);
  const internshipId = id.safeParse(formData.get("internshipId"));
  if (!internshipId.success) err("/internships", "Choose an internship.");
  const path = `/internships/${internshipId.data}`;
  if (!(await mayManageInternship(user, internshipId.data))) err(path, NOT_YOUR_INTERNS);
  const res = await attempt(() =>
    updateInternship({
      internshipId: internshipId.data,
      startDate: text(formData, "startDate").trim(),
      hoursRequired: Number(text(formData, "hoursRequired")),
      mentorStaffId: optionalId(formData, "mentorStaffId"),
      remarks: text(formData, "remarks"),
      actorUserId: user.userId,
    }),
  );
  if ("error" in res) err(path, res.error);
  revalidateInternships(internshipId.data);
  ok(path, "Internship saved.");
}

export async function internshipOpAction(formData: FormData) {
  const user = await requireAnyPermission(INTERNSHIP_TASK);
  const internshipId = id.safeParse(formData.get("internshipId"));
  if (!internshipId.success) err("/internships", "Choose an internship.");
  const path = `/internships/${internshipId.data}`;
  if (!(await mayManageInternship(user, internshipId.data))) err(path, NOT_YOUR_INTERNS);
  const op = text(formData, "op");
  if (op === "extend") {
    const res = await attempt(() =>
      extendInternship({ internshipId: internshipId.data, newEndDate: text(formData, "newEndDate").trim(), reason: text(formData, "reason"), actorUserId: user.userId }),
    );
    if ("error" in res) err(path, res.error);
    revalidateInternships(internshipId.data);
    ok(path, "Internship extended.");
  }
  if (op === "complete") {
    const res = await attempt(() =>
      completeInternship({
        internshipId: internshipId.data,
        performanceCode: text(formData, "performanceCode"),
        remarks: text(formData, "remarks"),
        actorUserId: user.userId,
      }),
    );
    if ("error" in res) err(path, res.error);
    revalidateInternships(internshipId.data);
    ok(path, `Internship completed. Certificate ${res.value.certificateNo} issued.`);
  }
  if (op === "discontinue") {
    const res = await attempt(() => discontinueInternship({ internshipId: internshipId.data, reason: text(formData, "reason"), actorUserId: user.userId }));
    if ("error" in res) err(path, res.error);
    revalidateInternships(internshipId.data);
    ok(path, "Internship discontinued.");
  }
  err(path, "Choose what to do.");
}
