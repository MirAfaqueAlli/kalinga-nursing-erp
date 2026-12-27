"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireAnyPermission } from "@/lib/auth";
import { HOURS_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { openOldHours, saveOldHoursOfBatch, yearTitle, type OldHoursInput } from "@/lib/hours-sheet";
import { readSpreadsheet, SpreadsheetError } from "@/lib/import/spreadsheet";
import { readOldHoursSheet, type ReadSheet } from "@/lib/old-hours-rules";
import { ATTENDANCE_EDIT_LOCKED } from "@/lib/teaching-access";

const id = z.number().int().positive();
const oldHoursSchema = z.object({
  batchId: id,
  yearNo: z.number().int().min(1).max(10),
  reason: z.string().max(250),
  entries: z
    .array(z.object({ studentId: id, ccId: id, componentId: id, text: z.string().max(20), was: z.number().min(0) }))
    .min(1)
    .max(5000),
});

/** Hours from before the ERP. Which batches: `oldHoursScope`. */
export async function saveOldHoursAction(input: OldHoursInput): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const session = await requireAnyPermission(["hours.record.edit", HOURS_EDIT_DEPARTMENT, ATTENDANCE_EDIT_LOCKED]);
  const read = oldHoursSchema.safeParse(input);
  if (!read.success) return { ok: false, error: "The hours could not be read. Open the page again." };
  const result = await saveOldHoursOfBatch(session, read.data);
  if (result.ok) {
    revalidatePath("/hours", "layout");
    revalidatePath("/dashboard");
  }
  return result;
}

/** Reads a filled-in sheet and says what would change. Saves nothing. */
export async function readOldHoursFileAction(place: { batchId: number; yearNo: number }, form: FormData): Promise<ReadSheet> {
  const session = await requireAnyPermission(["hours.record.edit", HOURS_EDIT_DEPARTMENT, ATTENDANCE_EDIT_LOCKED]);
  const at = z.object({ batchId: id, yearNo: id }).safeParse(place);
  const file = form.get("file");
  if (!at.success || !(file instanceof File)) return { ok: false, error: "The file could not be read. Open the page again." };
  const { open } = await openOldHours(session, { batchId: String(at.data.batchId), year: String(at.data.yearNo) });
  if (!open || open.batch.batchId !== at.data.batchId || open.yearNo !== at.data.yearNo) {
    return { ok: false, error: "The batch has changed. Open the page again." };
  }
  try {
    const rows = readSpreadsheet(file.name, Buffer.from(await file.arrayBuffer()));
    return readOldHoursSheet(rows, { subjects: open.subjects, students: open.students, year: yearTitle(open.yearNo) });
  } catch (e) {
    if (!(e instanceof SpreadsheetError)) console.error("old hours sheet not read", e);
    return { ok: false, error: e instanceof SpreadsheetError ? e.message : "This file could not be read. Save it again in Excel as .xlsx and try once more." };
  }
}
