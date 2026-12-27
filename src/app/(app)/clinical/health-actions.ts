"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import {
  HealthClearanceError,
  checkClearanceEntry,
  recordClearanceEntry,
  setClearanceEntryActive,
} from "@/lib/clinical-health";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";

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
  return typeof raw === "string" && raw.startsWith("/clinical/health") ? raw : fallback;
}

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof HealthClearanceError) return { error: e.message };
    throw e;
  }
}

const str = (formData: FormData, key: string, max: number): string | null => {
  const v = String(formData.get(key) ?? "").trim().slice(0, max);
  return v ? v : null;
};

function revalidateHealth(studentId: number) {
  revalidatePath("/clinical");
  revalidatePath("/clinical/my");
  revalidatePath("/clinical/health");
  revalidatePath(`/clinical/health/${studentId}`);
  revalidatePath(`/students/directory/${studentId}`);
}

export async function recordClearanceAction(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.health.record");
  const studentId = Number(formData.get("studentId"));
  const path = back(formData, `/clinical/health/${studentId}`);
  if (!Number.isInteger(studentId) || studentId <= 0) err("/clinical/health", "Student not found.");
  const checkupTypeId = Number(formData.get("checkupTypeId"));
  if (!Number.isInteger(checkupTypeId) || checkupTypeId <= 0) err(path, "Choose what you are recording.");

  const checkupDate = str(formData, "checkupDate", 10);
  const outcome = str(formData, "outcome", 20) ?? "satisfactory";
  const validUntil = str(formData, "validUntil", 10);
  const entry = { studentId, checkupTypeId, checkupDate, outcome, validUntil };
  // Check the entry before saving the certificate, so a refused one leaves no file behind.
  const checked = await attempt(() => checkClearanceEntry(entry));
  if ("error" in checked) err(path, checked.error);

  let fileUrl: string | null = null;
  const file = formData.get("file");
  if (isUploadFile(file)) {
    try {
      fileUrl = await saveUploadedFile({ file, subdir: "health-reports", allowedMimeTypes: DOCUMENT_MIME_TYPES });
    } catch (e) {
      err(path, e instanceof Error ? e.message : "The certificate could not be uploaded.");
    }
  }

  const result = await attempt(() =>
    recordClearanceEntry(
      {
        ...entry,
        result: str(formData, "result", 255),
        remarks: str(formData, "remarks", 1000),
        fileUrl,
      },
      session.userId,
    ),
  );
  if ("error" in result) err(path, result.error);
  revalidateHealth(studentId);
  ok(path, "Recorded.");
}

export async function setClearanceActiveAction(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.health.record");
  const studentId = Number(formData.get("studentId"));
  const healthId = Number(formData.get("healthId"));
  const active = formData.get("active") === "1";
  const path = back(formData, `/clinical/health/${studentId}`);
  if (!Number.isInteger(studentId) || studentId <= 0 || !Number.isInteger(healthId) || healthId <= 0) {
    err(path, "Record not found.");
  }
  const result = await attempt(() => setClearanceEntryActive({ healthId, studentId, active, userId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateHealth(studentId);
  ok(path, active ? "Record restored." : "Record marked as entered in error; it no longer counts.");
}
