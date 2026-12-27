"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAuth, requirePermission } from "@/lib/auth";
import {
  addQuestions,
  changeQuestion,
  closeForm,
  createForm,
  deleteDraft,
  FeedbackError,
  formHref,
  FORMS_PATH,
  moveQuestion,
  publishForm,
  remindStudents,
  removeQuestion,
  submitFeedback,
  takeBackForm,
  updateForm,
  type FormInput,
} from "@/lib/feedback";
import { isValidIsoDate } from "@/lib/leave-rules";

type State = { error: string } | null;

const MANAGE = "feedback.form.manage";
const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const idOf = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

function problem(e: unknown): { error: string } {
  if (e instanceof FeedbackError) return { error: e.message };
  console.error("[feedback]", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath("/feedback", "layout");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

function readForm(f: FormData): FormInput | { error: string } {
  const opensOn = text(f, "opensOn") || null;
  const closesOn = text(f, "closesOn") || null;
  if (opensOn && !isValidIsoDate(opensOn)) return { error: "Enter a real opening date." };
  if (closesOn && !isValidIsoDate(closesOn)) return { error: "Enter a real closing date." };
  const instructions = text(f, "note");
  if (instructions.length > 1000) return { error: "Keep the note under 1000 letters." };
  return {
    ayId: idOf(f, "ayId"),
    batchId: idOf(f, "batchId") || null,
    title: text(f, "title").replace(/\s+/g, " "),
    instructions: instructions || null,
    formType: text(f, "about"),
    isAnonymous: f.get("hideNames") === "1",
    opensOn,
    closesOn,
  };
}

export async function createFormAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const input = readForm(f);
  if ("error" in input) return input;
  let formId: number;
  try {
    formId = await createForm({ ...input, start: text(f, "start"), actorUserId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), "Draft saved. Check the questions, then publish it.");
}

export async function updateFormAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  const input = readForm(f);
  if ("error" in input) return input;
  try {
    await updateForm(formId, input, user.userId);
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), "Saved.");
}

export async function addQuestionsAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  let n: number;
  try {
    n = await addQuestions({ formId, text: text(f, "questions").slice(0, 25_000), answerType: text(f, "answerType"), isRequired: f.get("required") === "1", actorUserId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), n === 1 ? "Question added." : `${n} questions added.`);
}

export async function changeQuestionAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  try {
    await changeQuestion({ formId, questionId: idOf(f, "questionId"), text: text(f, "question"), answerType: text(f, "answerType"), isRequired: f.get("required") === "1", actorUserId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), "Question saved.");
}

export async function removeQuestionAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  try {
    await removeQuestion({ formId, questionId: idOf(f, "questionId"), actorUserId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), "Question removed.");
}

/** The arrows beside a question; the page only shows the new order. */
export async function moveQuestionAction(formId: number, questionId: number, up: boolean): Promise<State> {
  await requirePermission(MANAGE);
  try {
    await moveQuestion({ formId: Number(formId) || 0, questionId: Number(questionId) || 0, up: up === true });
  } catch (e) {
    return problem(e);
  }
  revalidatePath("/feedback", "layout");
  return null;
}

export async function publishAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  let n: number;
  try {
    n = await publishForm(formId, user.userId);
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId, "answered"), `Published to ${students(n)}.`);
}

export async function takeBackAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  try {
    await takeBackForm(formId, user.userId);
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId), "Back to a draft. Students don't see it now.");
}

export async function closeAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  try {
    await closeForm(formId, user.userId);
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId, "results"), "Closed. The results are open now.");
}

export async function deleteDraftAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  try {
    await deleteDraft(idOf(f, "formId"), user.userId);
  } catch (e) {
    return problem(e);
  }
  done(FORMS_PATH, "Draft deleted.");
}

export async function remindAction(_: State, f: FormData): Promise<State> {
  const user = await requirePermission(MANAGE);
  const formId = idOf(f, "formId");
  let n: number;
  try {
    n = await remindStudents(formId, user.userId);
  } catch (e) {
    return problem(e);
  }
  done(formHref(formId, "answered"), `Reminder sent to ${students(n)}.`);
}

/** A student's answers. What was typed stays when something is missing. */
export async function submitFeedbackAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const formId = idOf(f, "formId");
  const raw: Record<string, string> = {};
  for (const [k, v] of f) if (/^q\d+$/.test(k) && typeof v === "string") raw[k] = v;
  let next: { key: string } | null;
  try {
    next = (await submitFeedback({ userId: user.userId, formId, target: text(f, "target"), raw })).next;
  } catch (e) {
    return problem(e);
  }
  done(`/feedback/my/${formId}${next ? `?t=${next.key}` : ""}`, next ? "Thank you. Here is the next one." : "Thank you, all done.");
}
