"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { ExamError } from "@/lib/exams";
import { followDutiesText } from "@/lib/class-cover";
import { tellDuties } from "@/lib/exam-tell";
import { saveDuties } from "@/lib/invigilation";

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof ExamError) return { error: e.message };
    throw e;
  }
}

function revalidateDuties(examId: number) {
  revalidatePath(`/exams/${examId}/invigilation`);
  revalidatePath("/exams/duties");
  for (const x of ["", "/substitutions", "/my-classes"]) revalidatePath(`/academics${x}`);
}

const dutiesInput = z.object({
  scheduleId: z.coerce.number().int().positive(),
  duties: z.array(z.object({ staffId: z.number().int().positive(), role: z.enum(["invigilator", "chief", "relief"]) })).max(100),
  also: z.array(z.number().int().positive()).max(60),
});

/** The invigilators of a paper as chosen on its page, and the same people for other papers. */
export async function saveDutiesAction(formData: FormData) {
  const session = await requirePermission("exams.exam.manage");
  const examId = Number(formData.get("examId"));
  const here = `/exams/${examId}/invigilation`;
  let raw: unknown = null;
  try {
    raw = JSON.parse(String(formData.get("chosen") ?? ""));
  } catch {}
  const parsed = dutiesInput.safeParse(raw);
  if (!parsed.success) redirectWith(here, "error", "Choose the invigilators again.");
  const res = await attempt(() => saveDuties({ ...parsed.data, actorUserId: session.userId }));
  if ("error" in res) redirectWith(here, "error", res.error);
  const { done, refused } = res.value;
  await tellDuties(done, session.userId);
  revalidateDuties(res.value.examId);
  const path = `/exams/${res.value.examId}/invigilation`;
  const saved = done.length ? `Saved.${await followDutiesText(session.userId)}` : "Saved.";
  if (refused.length) redirectWith(path, "error", `${done.length ? "The others are saved. " : ""}Not possible: ${refused.slice(0, 5).join(" ")}${refused.length > 5 ? ` And ${refused.length - 5} more.` : ""}`);
  redirectWith(path, "notice", saved);
}
