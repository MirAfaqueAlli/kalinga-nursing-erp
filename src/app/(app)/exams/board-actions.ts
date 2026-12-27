"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { getBoardSheet, ofPaper, saveBoardSheet, type BoardChanges } from "@/lib/exam-board";
import { tellAllMarksIn } from "@/lib/exam-tell";
import { ExamError, lockPaper } from "@/lib/exams";

const id = z.number().int().positive();
const box = z.string().max(20);
const schema = z.object({
  examId: id,
  resultDate: z.object({ value: z.string().max(10), was: z.string().max(10) }).nullable(),
  rolls: z.array(z.object({ enrollmentId: id, roll: z.string().max(60), was: z.string().max(60) })).max(500),
  papers: z
    .array(z.object({ scheduleId: id, entries: z.array(z.object({ enrollmentId: id, mark: box, note: z.string().max(255), was: box })).max(500) }))
    .max(100),
});

export type BoardSaved = { ok: boolean; saved: boolean; submitted: number; error: string | null };

/** Saves the table of an exam whose marks the office enters; `submit` also closes the papers of days gone by. */
export async function saveBoardAction(input: BoardChanges, submit: boolean): Promise<BoardSaved> {
  const session = await requirePermission("exams.mark.manage");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, saved: false, submitted: 0, error: "Reload the page and try again." };
  const d = parsed.data;
  const changed = d.resultDate !== null || d.rolls.length > 0 || d.papers.length > 0;
  let saved = false;
  let submitted = 0;
  let error: string | null = null;
  try {
    if (changed) await saveBoardSheet(d, session.userId);
    saved = true;
    if (submit === true) {
      const sheet = await getBoardSheet(d.examId);
      const open = (sheet?.papers ?? []).filter((p) => p.block === null && sheet!.rows.some((r) => r.cells[p.scheduleId]));
      if (open.length === 0) throw new ExamError("There is no paper to submit now.");
      for (const p of open) {
        await ofPaper(p, () => lockPaper({ scheduleId: p.scheduleId, actorUserId: session.userId }));
        submitted += 1;
      }
    }
  } catch (e) {
    if (!(e instanceof ExamError)) throw e;
    error = saved && changed ? `Saved, but not all submitted. ${e.message}` : e.message;
  }
  if (submitted > 0) await tellAllMarksIn(d.examId, session.userId);
  for (const p of ["/exams", "/exams/my", "/dashboard"]) revalidatePath(p);
  revalidatePath(`/exams/${d.examId}`, "layout");
  return { ok: error === null, saved, submitted, error };
}
