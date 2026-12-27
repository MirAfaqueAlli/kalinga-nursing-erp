"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import {
  TrainingError,
  cancelMyRegistration,
  changeProgramStatus,
  createProgram,
  recordOutcome,
  registerForProgram,
  updateProgram,
  withdrawRegistration,
  type ProgramInput,
  type ProgramOp,
} from "@/lib/training";
import { formatInrAmount } from "@/lib/fee-calc";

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
    if (e instanceof TrainingError) return { error: e.message };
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
function num(formData: FormData, name: string, fallback = 0): number {
  const v = text(formData, name).replace(/[,₹\s]/g, "");
  return v === "" ? fallback : Number(v);
}
function optionalDate(formData: FormData, name: string): string | null {
  return text(formData, name).trim() || null;
}

function programInput(formData: FormData): ProgramInput {
  const minYear = text(formData, "minYearNo").trim();
  return {
    title: text(formData, "title"),
    categoryId: optionalId(formData, "categoryId"),
    provider: text(formData, "provider"),
    description: text(formData, "description"),
    trainer: text(formData, "trainer"),
    venue: text(formData, "venue"),
    schedule: text(formData, "schedule"),
    startDate: text(formData, "startDate").trim(),
    endDate: text(formData, "endDate").trim(),
    totalHours: num(formData, "totalHours"),
    seats: num(formData, "seats"),
    fee: num(formData, "fee"),
    programmeId: optionalId(formData, "programmeId"),
    minYearNo: minYear ? Number(minYear) : null,
    registrationCloses: optionalDate(formData, "registrationCloses"),
    givesCertificate: formData.get("givesCertificate") === "on",
  };
}

function revalidateTraining(programId?: number) {
  revalidatePath("/training");
  revalidatePath("/training/my");
  if (programId) {
    revalidatePath(`/training/${programId}`);
    revalidatePath(`/training/my/${programId}`);
  }
}

// ---- Staff -------------------------------------------------------------------------

export async function createProgramAction(formData: FormData) {
  const user = await requirePermission("training.program.manage");
  const res = await attempt(() => createProgram(programInput(formData), user.userId));
  if ("error" in res) err("/training", res.error);
  revalidateTraining();
  ok(`/training/${res.value}`, "Draft created. Check the details, then publish it to open registration.");
}

export async function updateProgramAction(formData: FormData) {
  const user = await requirePermission("training.program.manage");
  const programId = id.safeParse(formData.get("programId"));
  if (!programId.success) err("/training", "Choose a programme.");
  const path = `/training/${programId.data}`;
  const res = await attempt(() => updateProgram(programId.data, programInput(formData), user.userId));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  ok(path, "Programme saved.");
}

const OPS: ProgramOp[] = ["publish", "close", "reopen", "complete", "cancel"];

export async function programStatusAction(formData: FormData) {
  const user = await requirePermission("training.program.manage");
  const programId = id.safeParse(formData.get("programId"));
  if (!programId.success) err("/training", "Choose a programme.");
  const path = `/training/${programId.data}`;
  const op = text(formData, "op") as ProgramOp;
  if (!OPS.includes(op)) err(path, "Choose what to do.");
  const res = await attempt(() => changeProgramStatus({ programId: programId.data, op, reason: text(formData, "reason"), actorUserId: user.userId }));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  const messages: Record<ProgramOp, string> = {
    publish: "Published. Students can now register.",
    close: "Registration closed.",
    reopen: "Registration reopened.",
    complete: "Programme marked completed.",
    cancel: `Programme cancelled.${res.value.reversed ? ` ${res.value.reversed} fee${res.value.reversed === 1 ? "" : "s"} reversed.` : ""}`,
  };
  ok(path, messages[op]);
}

export async function withdrawRegistrationAction(formData: FormData) {
  const user = await requirePermission("training.program.manage");
  const programId = id.safeParse(formData.get("programId"));
  const regId = id.safeParse(formData.get("registrationId"));
  if (!programId.success || !regId.success) err("/training", "Choose a registration.");
  const path = `/training/${programId.data}`;
  const res = await attempt(() => withdrawRegistration({ registrationId: regId.data, reason: text(formData, "reason"), actorUserId: user.userId }));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  ok(
    path,
    `Student removed.${res.value.reversed ? " The fee was reversed." : ""}${res.value.promoted ? ` ${res.value.promoted} student${res.value.promoted === 1 ? "" : "s"} moved from the waiting list.` : ""}`,
  );
}

export async function recordOutcomeAction(formData: FormData) {
  const user = await requirePermission("training.program.manage");
  const programId = id.safeParse(formData.get("programId"));
  const regId = id.safeParse(formData.get("registrationId"));
  if (!programId.success || !regId.success) err("/training", "Choose a registration.");
  const path = `/training/${programId.data}`;
  const outcome = text(formData, "outcome");
  if (outcome !== "completed" && outcome !== "not_completed") err(path, "Choose completed or not completed.");
  const res = await attempt(() => recordOutcome({ registrationId: regId.data, outcome, note: text(formData, "note"), actorUserId: user.userId }));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  ok(path, res.value.certificateNo ? `Marked completed. Certificate ${res.value.certificateNo} issued.` : "Outcome recorded.");
}

// ---- Student -----------------------------------------------------------------------

export async function registerAction(formData: FormData) {
  const user = await requirePermission("student.self.view");
  const programId = id.safeParse(formData.get("programId"));
  if (!programId.success) err("/training/my", "Choose a programme.");
  const path = `/training/my/${programId.data}`;
  const res = await attempt(() => registerForProgram({ userId: user.userId, programId: programId.data }));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  revalidatePath("/fees/my");
  ok(
    path,
    res.value.outcome === "waitlisted"
      ? "The programme is full, so you are on the waiting list. You get a seat automatically if one frees up before it starts."
      : res.value.fee > 0
        ? `Registered. ${formatInrAmount(res.value.fee)} has been added to your fee invoice.`
        : "Registered.",
  );
}

export async function cancelRegistrationAction(formData: FormData) {
  const user = await requirePermission("student.self.view");
  const programId = id.safeParse(formData.get("programId"));
  if (!programId.success) err("/training/my", "Choose a programme.");
  const path = `/training/my/${programId.data}`;
  const res = await attempt(() => cancelMyRegistration({ userId: user.userId, programId: programId.data }));
  if ("error" in res) err(path, res.error);
  revalidateTraining(programId.data);
  revalidatePath("/fees/my");
  ok(path, res.value.reversed ? "Registration cancelled and the fee reversed on your invoice." : "Registration cancelled.");
}
