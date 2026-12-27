"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { RECORD_FIELDS, RecordError, saveBatchRecords, saveDocbookDetails, type RecordChange } from "@/lib/student-record";

export type RecordSaved = { ok: boolean; text: string };

const RELOAD: RecordSaved = { ok: false, text: "Reload the page and try again." };
const id = z.number().int().positive();

const batchSchema = z.object({
  batchId: id,
  changes: z.array(z.object({ studentId: id, field: z.enum(RECORD_FIELDS), value: z.string().trim().max(120), was: z.string().max(120) })).min(1).max(1500),
});

/** Saves the table of a batch: registration numbers and dates. */
export async function saveBatchRecordsAction(input: { batchId: number; changes: RecordChange[] }): Promise<RecordSaved> {
  const session = await requirePermission("student.profile.edit");
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) return RELOAD;
  try {
    const n = await saveBatchRecords(parsed.data, session.userId);
    revalidatePath("/students", "layout");
    return { ok: true, text: `${n} ${n === 1 ? "student" : "students"} saved.` };
  } catch (e) {
    if (e instanceof RecordError) return { ok: false, text: e.message };
    throw e;
  }
}

const long = (label: string) => z.string().trim().max(500, `${label}: use at most 500 characters.`);
const detailsSchema = z.object({
  studentId: z.coerce.number().int().positive(),
  registrationNo: z.string().trim().max(100, "Registration no.: use at most 100 characters."),
  registeredOn: z.string().max(10),
  completedOn: z.string().max(10),
  monetaryHelp: long("Monetary help"),
  activities: long("Activities"),
  awards: long("Awards"),
});

/** Saves the docbook details of one student. */
export async function saveDocbookDetailsAction(_prev: RecordSaved | null, formData: FormData): Promise<RecordSaved> {
  const session = await requirePermission("student.profile.edit");
  const parsed = detailsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, text: parsed.error.issues[0]?.message ?? RELOAD.text };
  const remarks: Record<number, string> = {};
  const ranks: Record<string, string> = {};
  for (const [name, value] of formData) {
    const text = String(value).trim();
    const remark = /^remark_(\d)$/.exec(name);
    const rank = /^rank_(\d)_([12])$/.exec(name);
    if (remark) {
      if (text.length > 255) return { ok: false, text: "Remarks: use at most 255 characters." };
      remarks[Number(remark[1])] = text;
    }
    if (rank) {
      if (text.length > 20) return { ok: false, text: "Rank: use at most 20 characters." };
      ranks[`${rank[1]}:${rank[2]}`] = text;
    }
  }
  try {
    await saveDocbookDetails({ ...parsed.data, remarks, ranks }, session.userId);
    revalidatePath("/students", "layout");
    return { ok: true, text: "Docbook details saved." };
  } catch (e) {
    if (e instanceof RecordError) return { ok: false, text: e.message };
    throw e;
  }
}
