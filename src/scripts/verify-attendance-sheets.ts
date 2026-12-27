import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { unlink } from "node:fs/promises";
import path from "node:path";

import type { PrefillEntry } from "../lib/attendance-sheet-rules";

/**
 * Live check for C18 paper-register scanning (database/55_attendance_sheet_scan.sql and
 * 61_attendance_sheet_batch.sql).
 * Inside ONE transaction that is rolled back at the end:
 *   1. print three sheets for the batch of a real timetable class;
 *   2. "photograph" one of them, the first and third students crossed (a
 *      simulated phone photo), and upload it for the class;
 *   3. the review marks exactly those two absent; another batch or person is refused;
 *   4. save the register from the review (mode 'sheet') and link the scan to it;
 *   5. the same sheet is refused for another class.
 * Nothing is left in the database; the stored test photo is deleted.
 *
 *   npx tsx src/scripts/verify-attendance-sheets.ts
 */
class Rollback extends Error {}

async function main() {
  const { db, pool } = await import("../db");
  const { attendanceRecord, attendanceSession, attendanceSheetScan, timetableSlot } = await import("../db/schema");
  const { and, eq, desc } = await import("drizzle-orm");
  const att = await import("../lib/attendance");
  const sheets = await import("../lib/attendance-sheets");
  const { drawCross, simulatePhoto } = await import("../lib/__tests__/sheet-photo-sim");
  const { renderSheetPageSvg } = await import("../lib/attendance-sheet-omr");
  const { pageSlice } = await import("../lib/attendance-sheet-rules");
  const { loadLetterhead } = await import("../lib/letterhead");
  const { env } = await import("../lib/env");

  let storedFile: string | null = null;
  try {
    const [tbl] = (await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('attendance_sheet','attendance_sheet_scan','attendance_sheet_set')",
    )) as unknown as [Array<{ n: number }>];
    assert.equal(Number(tbl[0].n), 3, "Apply database/61_attendance_sheet_batch.sql first");

    const actor = { userId: 1, isSuper: true, permissions: ["attendance.session.take", "attendance.session.take_any"] };
    const today = att.todayIsoInCollegeTz();

    // A timetable class with at least three students.
    const slots = await db.select({ slotId: timetableSlot.slotId }).from(timetableSlot).orderBy(desc(timetableSlot.slotId)).limit(40);
    let ctx: Awaited<ReturnType<typeof att.getSessionRosterForTake>> = null;
    for (const s of slots) {
      const c = await att.getSessionRosterForTake({ slotId: s.slotId, sessionDate: today });
      if (c && c.roster.length >= 3 && !c.isEffectivelyLocked) {
        ctx = c;
        break;
      }
    }
    if (!ctx) {
      console.log("No timetable class with 3+ students found; nothing to check.");
      return;
    }
    const context = ctx;
    console.log(`Class: ${context.courseCode} slot #${context.slotId} on ${today}, ${context.roster.length} students`);

    await db
      .transaction(async (tx) => {
        // 1. Print.
        const setId = await sheets.createSheetSet({ batchId: context.batchId, sectionId: null, copies: 3, actorUserId: actor.userId }, tx);
        const sheet = await sheets.getSheetSet(setId, tx);
        assert.ok(sheet);
        assert.equal(new Set(sheet.sheetIds).size, 3, "every copy has its own number");
        const [sheetId] = sheet.sheetIds;
        await assert.rejects(sheets.createSheetSet({ batchId: context.batchId, sectionId: null, copies: 0, actorUserId: actor.userId }, tx));
        console.log(`  ✓ sheets no. ${sheet.sheetIds.join(", ")} printed for ${sheet.title} (${sheet.roster.length} students, ${sheet.pageCount} page)`);

        // 2. Photograph page 1 with the first and third students crossed.
        const { letterhead } = await loadLetterhead();
        const rows = pageSlice(sheet.roster, 0);
        const marks = drawCross(0, rows.length) + drawCross(2, rows.length);
        const svg = renderSheetPageSvg({ sheetId, page: 0, pageCount: sheet.pageCount, title: sheet.title, letterhead, rows }).replace("</svg>", `${marks}</svg>`);
        const photo = await simulatePhoto(svg, { curlMm: 2, hardShadow: 0.4 });
        const students = new Set(context.roster.map((x) => x.enrollmentId));
        const upload = (target: { batchId: number; sectionId: number | null; sessionId: number | null }) =>
          sheets.processSheetUpload({ image: photo, actor, target, students, q: tx });
        const up = await upload(context);
        const [row] = await tx.select().from(attendanceSheetScan).where(eq(attendanceSheetScan.scanId, up.scanId));
        storedFile = row.imageFile;
        assert.equal(up.sheetId, sheetId);
        assert.equal(up.page, 0);
        assert.equal(row.absentCount, 2, "two crosses read");
        assert.equal(row.unclearCount, 0);
        console.log(`  ✓ photo read: scan #${up.scanId}, 2 crossed, 0 unclear`);

        // 3. Review on the marking page.
        const review = await sheets.loadSheetReview([up.scanId], context, actor, tx);
        assert.ok(review);
        assert.equal(review.crossed, 2);
        const crossedIds = [sheet.roster[0].enrollmentId, sheet.roster[2].enrollmentId];
        for (const st of context.roster) {
          const e: PrefillEntry = review.entries[st.enrollmentId];
          if (st.approvedLeave) {
            assert.equal(e.statusCode, st.approvedLeave.preMarkedCode, "approved leave kept");
          } else if (st.onHospitalDuty) {
            assert.equal(e.statusCode, context.hospitalCode, "hospital duty kept");
          } else {
            assert.equal(e.statusCode, crossedIds.includes(st.enrollmentId) ? "absent" : "present", `student ${st.enrollmentId}`);
          }
        }
        assert.deepEqual(review.missingPages, Array.from({ length: sheet.pageCount - 1 }, (_, i) => i + 1), "only page 1 scanned");
        const refused = (p: Promise<unknown>, what: RegExp) => assert.rejects(p, (e: unknown) => e instanceof sheets.SheetError && what.test(e.message));
        await refused(upload({ ...context, batchId: -1 }), /This sheet is for/);
        await refused(sheets.loadSheetReview([up.scanId], context, { ...actor, userId: 2 }, tx), /not found/);
        console.log("  ✓ review marks exactly the crossed students absent; another batch and another person's photo are refused");

        // 4. Save from the review.
        const created = await att.createAttendanceSession(
          {
            slotId: context.slotId,
            offeringId: context.offeringId,
            sectionId: context.sectionId,
            sessionDate: today,
            sessionTypeCode: context.sessionTypeCode,
            attendanceMode: "sheet",
            reuseIfExists: true,
            actorUserId: actor.userId,
          },
          tx,
        );
        await att.saveAttendanceRecords(
          {
            sessionId: created.sessionId,
            records: context.roster.map((r) => ({ enrollmentId: r.enrollmentId, statusCode: review.entries[r.enrollmentId].statusCode, remark: null })),
            actorUserId: actor.userId,
            canEditLocked: true,
            sessionTypeCode: context.sessionTypeCode,
            bypassInitialPastDateLock: created.created,
          },
          tx,
        );
        await tx.update(attendanceSession).set({ attendanceMode: "sheet" }).where(eq(attendanceSession.sessionId, created.sessionId));
        await sheets.lockScansFor([up.scanId], context, actor, tx);
        await sheets.markScansApplied([up.scanId], created.sessionId, actor.userId, tx);
        const absent = await tx
          .select({ id: attendanceRecord.enrollmentId })
          .from(attendanceRecord)
          .where(and(eq(attendanceRecord.sessionId, created.sessionId), eq(attendanceRecord.status, "absent")));
        const away = new Set(context.roster.filter((r) => r.approvedLeave || r.onHospitalDuty).map((r) => r.enrollmentId));
        const expectedAbsent = crossedIds.filter((id) => !away.has(id));
        assert.deepEqual(absent.map((a) => a.id).sort(), expectedAbsent.sort());
        const [applied] = await tx.select().from(attendanceSheetScan).where(eq(attendanceSheetScan.scanId, up.scanId));
        assert.equal(applied.status, "applied");
        assert.equal(applied.sessionId, created.sessionId);
        const [sess] = await tx.select({ mode: attendanceSession.attendanceMode }).from(attendanceSession).where(eq(attendanceSession.sessionId, created.sessionId));
        assert.equal(sess.mode, "sheet");
        console.log(`  ✓ register #${created.sessionId} saved from the sheet (mode 'sheet'), scan linked`);

        // 5. One sheet, one class.
        await refused(upload({ ...context, sessionId: null }), /already used for/);
        await sheets.lockScansFor([up.scanId], { ...context, sessionId: created.sessionId }, actor, tx);
        console.log("  ✓ the sheet is refused for another class, and still good for its own");

        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    console.log("Rolled back. Attendance sheet scanning: PASSED");
  } finally {
    if (storedFile) {
      await unlink(path.join(path.resolve(process.cwd(), env.UPLOAD_DIR), "attendance-sheets", storedFile)).catch(() => {});
    }
    await pool.end();
  }
}

main().catch((e) => {
  console.error("FAILED:", e instanceof Error ? e.message : e);
  process.exit(1);
});
