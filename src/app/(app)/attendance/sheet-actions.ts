"use server";

import { redirect } from "next/navigation";

import { getSessionRosterForTake } from "@/lib/attendance";
import {
  MAX_SCAN_BYTES,
  SheetError,
  canPrintSheets,
  createSheetSet,
  processSheetUpload,
  type ScanUploadResult,
} from "@/lib/attendance-sheets";
import { requirePermission } from "@/lib/auth";
import { isPendingMigration } from "@/lib/db-errors";
import { canTakeAttendanceFor } from "@/lib/teaching-access";

const PENDING = "Paper sheets need a database change (61) that has not been run yet.";

function intField(fd: FormData, name: string): number | null {
  const n = Number(fd.get(name));
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** The class that is open on the marking page, if this person may take its attendance. */
async function openClass(fd: FormData, session: Awaited<ReturnType<typeof requirePermission>>) {
  const date = String(fd.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const context = await getSessionRosterForTake({
    sessionId: intField(fd, "sessionId"),
    slotId: intField(fd, "slotId"),
    offeringId: intField(fd, "offeringId"),
    sectionId: intField(fd, "sectionId"),
    sessionDate: date,
  });
  return context && (await canTakeAttendanceFor(session, context)) ? context : null;
}

/** Makes new sheets for a batch (or one section) and opens them to print. */
export async function printSheetsAction(_prev: { error: string } | null, fd: FormData): Promise<{ error: string } | null> {
  const session = await requirePermission("attendance.session.take");
  const batchId = intField(fd, "batchId");
  if (!batchId) return { error: "Choose the batch." };
  // A substitute doesn't teach the batch, but may print for the class they stand in for.
  if (!(await canPrintSheets(session, batchId)) && (await openClass(fd, session))?.batchId !== batchId) {
    return { error: "You can print sheets only for batches you teach." };
  }
  let setId: number;
  try {
    setId = await createSheetSet({
      batchId,
      sectionId: intField(fd, "printSectionId"),
      copies: Number(fd.get("copies")),
      actorUserId: session.userId,
    });
  } catch (e) {
    if (e instanceof SheetError) return { error: e.message };
    if (isPendingMigration(e)) return { error: PENDING };
    console.error("sheets not made", e);
    return { error: "The sheets could not be made. Try again." };
  }
  redirect(`/attendance/sheets/${setId}/print`);
}

/** Reads one photographed page for the class that is open. Nothing is saved to the register here. */
export async function uploadSheetScanAction(
  fd: FormData,
): Promise<{ ok: true; scan: ScanUploadResult } | { ok: false; error: string }> {
  const session = await requirePermission("attendance.session.take");
  const file = fd.get("photo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a photo of the sheet." };
  if (file.size > MAX_SCAN_BYTES) return { ok: false, error: "The photo is larger than 5 MB." };
  if (file.type && !file.type.startsWith("image/")) return { ok: false, error: "Upload a photo (JPG or PNG)." };
  const target = await openClass(fd, session);
  if (!target) return { ok: false, error: "You can't take the attendance of this class." };
  try {
    const scan = await processSheetUpload({
      image: Buffer.from(await file.arrayBuffer()),
      actor: session,
      target,
      students: new Set(target.roster.map((x) => x.enrollmentId)),
    });
    return { ok: true, scan };
  } catch (e) {
    if (e instanceof SheetError) return { ok: false, error: e.message };
    if (isPendingMigration(e)) return { ok: false, error: PENDING };
    console.error("sheet scan failed", e);
    return { ok: false, error: "Could not read that photo. Try again." };
  }
}
