/**
 * C18: paper attendance sheets. Sheets are printed in bulk for a batch; any of them can be
 * used in any class of that batch. The teacher crosses who is absent, then opens the class and photographs the sheet: the register is filled in to check and
 * save. Every copy has its own number, so a sheet saved for one class can't be saved for
 * another. Server-only.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import type { Tx } from "@/db";
import {
  attendanceSession,
  attendanceSheet,
  attendanceSheetScan,
  attendanceSheetSet,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  programme,
  section,
  student,
} from "@/db/schema";
import { getBatchEnrollments, getSectionEnrollments } from "@/lib/academics";
import type { TakeSessionContextDTO } from "@/lib/attendance";
import { readSheetImage, type ReadBox } from "@/lib/attendance-sheet-omr";
import {
  MAX_COPIES,
  MAX_PAGES,
  STUDENTS_PER_PAGE,
  TO_CHECK,
  buildSheetPrefill,
  pageCountFor,
  pageSlice,
  usedElsewhere,
  type Point,
  type PrefillEntry,
  type SheetFor,
  type SheetRosterEntry,
} from "@/lib/attendance-sheet-rules";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { titleYear } from "@/lib/batch-rules";
import { env } from "@/lib/env";
import { formatIndiaDate } from "@/lib/leave-rules";
import { rollNoShown } from "@/lib/roll-no";
import {
  ATTENDANCE_TAKE_ANY,
  canEditLockedAttendance,
  canTakeAttendanceFor,
  getTeachingScope,
} from "@/lib/teaching-access";

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;
type Runner = Tx | typeof db;

/** A refusal in words for the person using the page. */
export class SheetError extends Error {}

const IMAGE_DIR = "attendance-sheets";
/** Biggest upload accepted (the browser shrinks photos before sending). */
export const MAX_SCAN_BYTES = 5 * 1024 * 1024;

function parseJson<T>(raw: unknown): T {
  return (typeof raw === "string" ? JSON.parse(raw) : raw) as T;
}

/** The students as printed. Sheets made before 28 Dec 2026 may lack the roll no.: they carried another number. */
const parseRoster = (raw: unknown): SheetRosterEntry[] =>
  parseJson<Array<{ enrollmentId: number; name: string; rollNo?: string }>>(raw).map((x) => ({
    enrollmentId: x.enrollmentId,
    name: x.name,
    rollNo: x.rollNo ?? "",
  }));

/** The roster with the roll no. of today where the sheet has none. */
async function withRollNos(roster: SheetRosterEntry[], q: Runner): Promise<SheetRosterEntry[]> {
  const without = roster.filter((x) => x.rollNo === "").map((x) => x.enrollmentId);
  if (without.length === 0) return roster;
  const rows = await q
    .select({ enrollmentId: enrollment.enrollmentId, rollNo: rollNoShown })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(inArray(enrollment.enrollmentId, without));
  const now = new Map(rows.map((x) => [x.enrollmentId, x.rollNo]));
  return roster.map((x) => (x.rollNo === "" ? { ...x, rollNo: now.get(x.enrollmentId) ?? "" } : x));
}

/** Inside the transaction given, or in one of its own. */
const inTx = <T>(q: Runner, fn: (tx: Tx) => Promise<T>): Promise<T> => (q === db ? withTransaction(fn) : fn(q as Tx));

// ---- Printing ------------------------------------------------------------------------

/** May print sheets of this batch: takes attendance of any class, or teaches the batch. */
export async function canPrintSheets(actor: Actor, batchId: number): Promise<boolean> {
  const scope = await getTeachingScope(actor, ATTENDANCE_TAKE_ANY);
  if (scope.all) return true;
  if (scope.offeringIds.size === 0) return false;
  const [own] = await db
    .select({ id: courseOffering.offeringId })
    .from(courseOffering)
    .where(and(eq(courseOffering.batchId, batchId), inArray(courseOffering.offeringId, [...scope.offeringIds])))
    .limit(1);
  return own !== undefined;
}

export type SheetSetDTO = SheetFor & {
  setId: number;
  title: string;
  roster: SheetRosterEntry[];
  pageCount: number;
  printedBy: number | null;
  /** The numbers of the copies, in order. */
  sheetIds: number[];
};

/** Makes `copies` new sheets, each with its own number, for the batch's students of today. */
export async function createSheetSet(
  p: SheetFor & { copies: number; actorUserId: number },
  q: Runner = db,
): Promise<number> {
  if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > MAX_COPIES) {
    throw new SheetError(`Print between 1 and ${MAX_COPIES} sheets at a time.`);
  }
  const [[b], [sec]] = await Promise.all([
    q
      .select({ programme: programme.name, isActive: batch.isActive })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(batch.batchId, p.batchId))
      .limit(1),
    p.sectionId === null
      ? []
      : q.select({ name: section.name, batchId: section.batchId }).from(section).where(eq(section.sectionId, p.sectionId)).limit(1),
  ]);
  if (!b || b.isActive !== 1) throw new SheetError("This batch is not active.");
  if (p.sectionId !== null && sec?.batchId !== p.batchId) throw new SheetError("This section is not part of the batch.");

  const students = p.sectionId === null ? await getBatchEnrollments(p.batchId) : await getSectionEnrollments(p.sectionId);
  if (students.length === 0) throw new SheetError("There are no students to print.");
  const pageCount = pageCountFor(students.length);
  if (pageCount > MAX_PAGES) throw new SheetError(`A sheet holds at most ${MAX_PAGES * STUDENTS_PER_PAGE} students.`);
  // The same order as on the marking page.
  const roster: SheetRosterEntry[] = students
    .map((x) => ({ enrollmentId: x.enrollmentId, rollNo: x.rollNo?.trim() ?? "", name: x.name }))
    .sort((x, y) => x.rollNo.localeCompare(y.rollNo, undefined, { numeric: true }) || x.name.localeCompare(y.name));

  const title = [b.programme, titleYear(students.map((x) => x.yearNo)), sec ? `Section ${sec.name}` : null].filter(Boolean).join(", ");

  return inTx(q, async (tx) => {
    const [res] = await tx.insert(attendanceSheetSet).values({
      batchId: p.batchId,
      sectionId: p.sectionId,
      title,
      roster,
      studentCount: roster.length,
      pageCount,
      copies: p.copies,
      printedBy: p.actorUserId,
    });
    const setId = Number(res.insertId);
    await tx.insert(attendanceSheet).values(Array.from({ length: p.copies }, () => ({ setId, printedBy: p.actorUserId })));
    await recordAudit(
      {
        userId: p.actorUserId,
        action: "attendance.sheet.print",
        entityName: "attendance_sheet_set",
        entityId: setId,
        newValue: { batchId: p.batchId, sectionId: p.sectionId, students: roster.length, pageCount, copies: p.copies },
      },
      tx,
    );
    return setId;
  });
}

export async function getSheetSet(setId: number, q: Runner = db): Promise<SheetSetDTO | null> {
  const [[set], sheets] = await Promise.all([
    q.select().from(attendanceSheetSet).where(eq(attendanceSheetSet.setId, setId)).limit(1),
    q
      .select({ sheetId: attendanceSheet.sheetId })
      .from(attendanceSheet)
      .where(eq(attendanceSheet.setId, setId))
      .orderBy(asc(attendanceSheet.sheetId)),
  ]);
  return set
    ? {
        setId: set.setId,
        batchId: set.batchId,
        sectionId: set.sectionId,
        title: set.title,
        roster: await withRollNos(parseRoster(set.roster), q),
        pageCount: set.pageCount,
        printedBy: set.printedBy,
        sheetIds: sheets.map((x) => x.sheetId),
      }
    : null;
}

// ---- Which class a sheet may be used for ------------------------------------------------

type SheetDTO = SheetFor & { sheetId: number; title: string; roster: SheetRosterEntry[]; pageCount: number };

/** One copy with its students; null for a number the ERP doesn't know. */
async function getSheet(sheetId: number, q: Runner = db): Promise<SheetDTO | null> {
  const [row] = await q
    .select({
      sheetId: attendanceSheet.sheetId,
      batchId: attendanceSheetSet.batchId,
      sectionId: attendanceSheetSet.sectionId,
      title: attendanceSheetSet.title,
      roster: attendanceSheetSet.roster,
      pageCount: attendanceSheetSet.pageCount,
    })
    .from(attendanceSheet)
    .innerJoin(attendanceSheetSet, eq(attendanceSheet.setId, attendanceSheetSet.setId))
    .where(eq(attendanceSheet.sheetId, sheetId))
    .limit(1);
  return row ? { ...row, roster: parseRoster(row.roster) } : null;
}

export type SheetTarget = SheetFor & { sessionId: number | null };

/** Why this sheet can't be used for this class; null when it can. */
async function sheetProblem(sheet: SheetDTO, target: SheetTarget, q: Runner): Promise<string | null> {
  const otherSection = sheet.sectionId !== null && target.sectionId !== null && sheet.sectionId !== target.sectionId;
  if (sheet.batchId !== target.batchId || otherSection) {
    return `This sheet is for ${sheet.title}. Use a sheet of this class's own students.`;
  }
  const saved = await q
    .selectDistinct({ sessionId: attendanceSession.sessionId, date: attendanceSession.sessionDate, title: course.title })
    .from(attendanceSheetScan)
    .innerJoin(attendanceSession, eq(attendanceSheetScan.sessionId, attendanceSession.sessionId))
    .innerJoin(courseOffering, eq(attendanceSession.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(eq(attendanceSheetScan.sheetId, sheet.sheetId), eq(attendanceSheetScan.status, "applied"), eq(attendanceSession.isActive, 1)),
    );
  const other = usedElsewhere(saved.map((x) => x.sessionId), target.sessionId);
  const used = saved.find((x) => x.sessionId === other);
  return used
    ? `Sheet ${sheet.sheetId} was already used for ${used.title}, ${formatIndiaDate(used.date)}. Every class needs its own sheet; photocopies don't work.`
    : null;
}

// ---- Reading a photo ----------------------------------------------------------------------

type StoredScanResult = { width: number; height: number; markers: Point[]; boxes: ReadBox[] };

function imageRoot(): string {
  return path.join(/*turbopackIgnore: true*/ path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.UPLOAD_DIR), IMAGE_DIR);
}

export type ScanUploadResult = { scanId: number; sheetId: number; page: number };

/**
 * Reads one photo for the class that is open (the caller checked that the person may take
 * its attendance) and keeps the photo and what was read. The register is not touched.
 */
export async function processSheetUpload(params: {
  image: Buffer;
  actor: Actor;
  target: SheetTarget;
  /** The students of the class, by enrolment. */
  students: ReadonlySet<number>;
  q?: Runner;
}): Promise<ScanUploadResult> {
  const q = params.q ?? db;
  if (params.image.length > MAX_SCAN_BYTES) throw new SheetError("The photo is larger than 5 MB.");
  const sheets = new Map<number, SheetDTO | null>();
  const read = await readSheetImage(params.image, async (sheetId, page) => {
    if (!sheets.has(sheetId)) sheets.set(sheetId, await getSheet(sheetId, q));
    const sheet = sheets.get(sheetId);
    if (!sheet || page >= sheet.pageCount) return null;
    return pageSlice(sheet.roster, page).length;
  });
  if (!read.ok) throw new SheetError(read.error);
  const sheet = sheets.get(read.sheetId)!;
  const problem = await sheetProblem(sheet, params.target, q);
  if (problem) throw new SheetError(problem);
  // Printed before the batch moved to its next year.
  if (!sheet.roster.some((x) => params.students.has(x.enrollmentId))) {
    throw new SheetError("None of this class's students is on this sheet. Print new sheets.");
  }

  const dir = imageRoot();
  await mkdir(dir, { recursive: true });
  const fileName = `sheet${sheet.sheetId}-p${read.page + 1}-${Date.now()}-${randomBytes(4).toString("hex")}.jpg`;
  await writeFile(path.join(dir, fileName), read.image);

  const result: StoredScanResult = { width: read.width, height: read.height, markers: read.markers, boxes: read.boxes };
  const absentCount = read.boxes.filter((b) => b.mark === "absent").length;
  const unclearCount = read.boxes.filter((b) => b.mark === "unclear").length;
  const [res] = await q.insert(attendanceSheetScan).values({
    sheetId: sheet.sheetId,
    pageNo: read.page,
    imageFile: fileName,
    result,
    absentCount,
    unclearCount,
    uploadedBy: params.actor.userId,
  });
  const scanId = Number(res.insertId);
  await recordAudit(
    {
      userId: params.actor.userId,
      action: "attendance.sheet.scan",
      entityName: "attendance_sheet_scan",
      entityId: scanId,
      newValue: { sheetId: sheet.sheetId, page: read.page, absentCount, unclearCount, file: fileName },
    },
    q === db ? undefined : (q as Tx),
  );
  return { scanId, sheetId: sheet.sheetId, page: read.page };
}

// ---- Filling the register from the photos -----------------------------------------------

/**
 * The photos named by the page, all of one sheet that may be used for this class, taken by
 * this person (or already saved for this class).
 */
async function loadScans(scanIds: number[], target: SheetTarget, actor: Actor, q: Runner) {
  const rows = await q
    .select()
    .from(attendanceSheetScan)
    .where(inArray(attendanceSheetScan.scanId, scanIds))
    .orderBy(asc(attendanceSheetScan.scanId));
  const own = rows.filter((x) => x.uploadedBy === actor.userId || (x.sessionId !== null && x.sessionId === target.sessionId));
  if (own.length !== scanIds.length) throw new SheetError("The photos were not found. Take them again.");
  const sheetIds = [...new Set(own.map((x) => x.sheetId))];
  if (sheetIds.length !== 1) throw new SheetError("The photos are of different sheets. Use one sheet for a class.");
  const sheet = await getSheet(sheetIds[0], q);
  if (!sheet) throw new SheetError("This sheet was not found.");
  const problem = await sheetProblem(sheet, target, q);
  if (problem) throw new SheetError(problem);
  return { sheet, scans: own.map((x) => ({ scanId: x.scanId, page: x.pageNo, result: parseJson<StoredScanResult>(x.result) })) };
}

export type SheetReviewDTO = {
  sheetId: number;
  pageCount: number;
  scanIds: number[];
  missingPages: number[];
  crossed: number;
  entries: Record<number, PrefillEntry>;
  pages: Array<{
    scanId: number;
    page: number;
    width: number;
    height: number;
    imageUrl: string;
    /** Boxes of the students of this class. */
    boxes: Array<{ enrollmentId: number; corners: Point[]; state: "absent" | "present" | "check" }>;
  }>;
};

/** What the photos say about this class. Refuses with a SheetError. */
export async function loadSheetReview(
  scanIds: number[],
  ctx: TakeSessionContextDTO,
  actor: Actor,
  q: Runner = db,
): Promise<SheetReviewDTO | null> {
  if (scanIds.length === 0) return null;
  const { sheet, scans } = await loadScans(scanIds, ctx, actor, q);
  const prefill = buildSheetPrefill({
    sheetRoster: sheet.roster,
    pageCount: sheet.pageCount,
    scans: scans.map((s) => ({ page: s.page, boxes: s.result.boxes })),
    students: ctx.roster.map((r) => ({
      enrollmentId: r.enrollmentId,
      currentCode: r.statusCode,
      awayCode: r.approvedLeave?.preMarkedCode ?? (r.onHospitalDuty ? ctx.hospitalCode : r.suspendedTo ? "absent" : null),
    })),
  });

  // The latest photo of each page is the one shown.
  const latest = new Map(scans.map((s) => [s.page, s]));
  const pages = [...latest.values()]
    .sort((a, b) => a.page - b.page)
    .map((s) => ({
      scanId: s.scanId,
      page: s.page,
      width: s.result.width,
      height: s.result.height,
      imageUrl: `/api/attendance/sheet-scans/${s.scanId}/image`,
      boxes: s.result.boxes.flatMap((b) => {
        const enrollmentId = sheet.roster[s.page * STUDENTS_PER_PAGE + b.slot]?.enrollmentId;
        const flag = enrollmentId === undefined ? undefined : prefill.entries.get(enrollmentId)?.flag;
        if (enrollmentId === undefined || !flag) return [];
        const state = TO_CHECK.has(flag) ? ("check" as const) : b.mark === "absent" ? ("absent" as const) : ("present" as const);
        return [{ enrollmentId, corners: b.corners, state }];
      }),
    }));

  return {
    sheetId: sheet.sheetId,
    pageCount: sheet.pageCount,
    scanIds: scans.map((s) => s.scanId),
    missingPages: prefill.missingPages,
    crossed: prefill.crossed,
    entries: Object.fromEntries(prefill.entries),
    pages,
  };
}

/**
 * Before saving: the photos must still be good for this class. Holds the sheet, so two
 * classes can't be saved from it at the same time. Refuses with a SheetError.
 */
export async function lockScansFor(scanIds: number[], target: SheetTarget, actor: Actor, tx: Tx): Promise<void> {
  await tx
    .select({ id: attendanceSheet.sheetId })
    .from(attendanceSheet)
    .where(
      inArray(
        attendanceSheet.sheetId,
        tx.select({ id: attendanceSheetScan.sheetId }).from(attendanceSheetScan).where(inArray(attendanceSheetScan.scanId, scanIds)),
      ),
    )
    .for("update");
  await loadScans(scanIds, target, actor, tx);
}

/** Links the scans to the saved register. */
export async function markScansApplied(scanIds: number[], sessionId: number, actorUserId: number, tx: Tx): Promise<void> {
  if (scanIds.length === 0) return;
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  await tx
    .update(attendanceSheetScan)
    .set({ status: "applied", sessionId, appliedBy: actorUserId, appliedAt: now })
    .where(inArray(attendanceSheetScan.scanId, scanIds));
  await recordAudit(
    {
      userId: actorUserId,
      action: "attendance.sheet.apply",
      entityName: "attendance_session",
      entityId: sessionId,
      newValue: { scanIds },
    },
    tx,
  );
}

/** The stored photo: for who took it, and who may take or correct the class it was saved for. */
export async function readScanImage(scanId: number, actor: Actor): Promise<Buffer | null> {
  const [row] = await db
    .select({
      file: attendanceSheetScan.imageFile,
      uploadedBy: attendanceSheetScan.uploadedBy,
      offeringId: attendanceSession.offeringId,
      slotId: attendanceSession.slotId,
      sessionDate: attendanceSession.sessionDate,
    })
    .from(attendanceSheetScan)
    .leftJoin(attendanceSession, eq(attendanceSheetScan.sessionId, attendanceSession.sessionId))
    .where(eq(attendanceSheetScan.scanId, scanId))
    .limit(1);
  if (!row || !/^[a-z0-9._-]+$/i.test(row.file)) return null;
  const { offeringId, slotId, sessionDate } = row;
  const allowed =
    row.uploadedBy === actor.userId ||
    (offeringId !== null &&
      sessionDate !== null &&
      ((await canTakeAttendanceFor(actor, { offeringId, slotId, sessionDate })) || (await canEditLockedAttendance(actor, offeringId))));
  if (!allowed) return null;
  try {
    return await readFile(path.join(imageRoot(), row.file));
  } catch {
    return null;
  }
}

/** The sheet photos a register was saved from, newest first. */
export async function listScansForSession(sessionId: number): Promise<Array<{ scanId: number; page: number }>> {
  return db
    .select({ scanId: attendanceSheetScan.scanId, page: attendanceSheetScan.pageNo })
    .from(attendanceSheetScan)
    .where(eq(attendanceSheetScan.sessionId, sessionId))
    .orderBy(desc(attendanceSheetScan.scanId));
}
