"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission, requireAuth } from "@/lib/auth";
import { answerCase, CASES_PATH, DISCIPLINE_PATH, DISCIPLINE_REPORT, DisciplineError, getCaseViewer, MY_DISCIPLINE_PATH, readDecision, reportCase, REPORTS_PATH, stepCase } from "@/lib/discipline";
import type { StaffStep } from "@/lib/discipline-rules";
import { admissionNoOf } from "@/lib/grievance-rules";
import { isUploadFile } from "@/lib/storage";

type State = { error: string } | null;

/** Windows sends line breaks as two letters. */
const text = (f: FormData, name: string) => String(f.get(name) ?? "").replace(/\r\n/g, "\n").trim();
const line = (f: FormData, name: string) => text(f, name).replace(/\s+/g, " ");
const idOf = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const filesOf = (f: FormData) => f.getAll("files").filter(isUploadFile);

function problem(e: unknown): { error: string } {
  if (e instanceof DisciplineError) return { error: e.message };
  console.error("[discipline]", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  // Punishments show on attendance, hall tickets and bills too.
  revalidatePath("/", "layout");
  redirect(`${path}?notice=${encodeURIComponent(notice)}`);
}

export async function reportCaseAction(_: State, f: FormData): Promise<State> {
  const user = await requireAnyPermission(DISCIPLINE_REPORT);
  let saved: { caseId: number; caseNo: string };
  try {
    saved = await reportCase({
      admissionNo: admissionNoOf(text(f, "student")),
      kindId: idOf(f, "kind"),
      title: line(f, "title"),
      description: text(f, "description"),
      happenedOn: text(f, "happenedOn"),
      files: filesOf(f),
      userId: user.userId,
    });
  } catch (e) {
    return problem(e);
  }
  done(`${DISCIPLINE_PATH}/${saved.caseId}`, `Saved as ${saved.caseNo}.`);
}

const DONE: Record<StaffStep, string> = {
  ask: "The student is asked to explain.",
  type_answer: "The explanation is saved.",
  decide: "Decided.",
  dismiss: "Closed without a punishment.",
  change: "Changed.",
  note: "Note saved.",
  letter_given: "Closed.",
  cancel: "Cancelled.",
  take_back: "Taken back.",
};

export async function staffCaseAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const caseId = idOf(f, "caseId");
  const op = text(f, "op");
  if (!Object.hasOwn(DONE, op)) return { error: "Something was missing. Please try again." };
  const step = op as StaffStep;
  const fine = text(f, "fine").replace(/,/g, "");
  let more: string;
  try {
    more = await stepCase({
      caseId,
      step,
      viewer: getCaseViewer(user),
      text: text(f, "text"),
      answerBy: text(f, "answerBy"),
      showFiles: f.get("showFiles") === "1",
      tellParent: f.get("tellParent") === "1",
      kindId: idOf(f, "kind"),
      title: line(f, "title"),
      happenedOn: text(f, "happenedOn"),
      typeId: idOf(f, "punishment"),
      decision: {
        fine: /^\d{1,9}(\.\d{1,2})?$/.test(fine) ? Number(fine) : null,
        fineBy: text(f, "fineBy"),
        suspensionFrom: text(f, "suspensionFrom"),
        suspensionTo: text(f, "suspensionTo"),
        banFrom: text(f, "banFrom"),
        banTo: text(f, "banTo"),
        removalOn: text(f, "removalOn"),
      },
      files: filesOf(f),
    });
  } catch (e) {
    return problem(e);
  }
  const path = step !== "take_back" ? `${DISCIPLINE_PATH}/${caseId}` : getCaseViewer(user).view ? CASES_PATH : REPORTS_PATH;
  done(path, [DONE[step], more].filter(Boolean).join(" "));
}

export async function answerCaseAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const caseId = idOf(f, "caseId");
  try {
    await answerCase({ caseId, userId: user.userId, text: text(f, "text"), files: filesOf(f) });
  } catch (e) {
    return problem(e);
  }
  done(`${MY_DISCIPLINE_PATH}/${caseId}`, "Sent. The Principal reads it now.");
}

export async function readDecisionAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const caseId = idOf(f, "caseId");
  try {
    await readDecision({ caseId, userId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(`${MY_DISCIPLINE_PATH}/${caseId}`, "Thank you.");
}
