import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";

/**
 * Live check for the library periodic work (database/54_library_ops.sql).
 * Inside ONE transaction that is rolled back at the end:
 *   1. reading list: add a book as required, change it to recommended (still one row),
 *      remove it (kept, switched off), add it again (reactivated);
 *   2. bulk renewal: an expired member is renewed, a blocked one is left out;
 *   3. stock verification: start, scan two real copies and an unknown number (twice),
 *      check found / missing / unknown, close marking the missing copies lost.
 * Nothing is left in the database.
 *
 *   npx tsx src/scripts/verify-library-ops.ts
 */
class Rollback extends Error {}

async function main() {
  const { db, pool } = await import("../db");
  const { book, bookCategory, bookCopy, course, courseReadingList, enrollment, libraryMember, student, stockVerification } = await import("../db/schema");
  const { and, asc, eq, inArray } = await import("drizzle-orm");
  const ops = await import("../lib/library-ops");
  const { addDays } = await import("../lib/library-rules");
  const { todayKolkataIso } = await import("../lib/leave-rules");

  try {
    const [tbl] = (await pool.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name IN ('course_reading_list','stock_verification','stock_verification_scan')",
    )) as unknown as [Array<{ n: number }>];
    assert.equal(Number(tbl[0].n), 3, "Apply database/54_library_ops.sql first");

    const actor = 1; // the seeded admin user
    const today = todayKolkataIso();

    await db
      .transaction(async (tx) => {
        // The library may be empty: add a test book with four copies (rolled back with everything else).
        const [cat] = await tx.select({ categoryId: bookCategory.categoryId }).from(bookCategory).limit(1);
        let catId = cat?.categoryId;
        if (!catId) {
          const [res] = await tx.insert(bookCategory).values({ name: "Verify script category" });
          catId = Number(res.insertId);
        }
        const [bres] = await tx.insert(book).values({ title: "Verify script book", categoryId: catId });
        const testBookId = Number(bres.insertId);
        const tag = Date.now().toString(36).toUpperCase();
        await tx.insert(bookCopy).values(
          [1, 2, 3, 4].map((n) => ({ bookId: testBookId, accessionNo: `VFY-${tag}-${n}`, rackLocation: "VFY", status: "available" })),
        );
        console.log(`Test book #${testBookId} with copies VFY-${tag}-1..4 (rolled back at the end)`);

        // 1. Reading list.
        const [c] = await tx.select({ courseId: course.courseId, code: course.code }).from(course).where(eq(course.isActive, 1)).orderBy(asc(course.courseId)).limit(1);
        const [b] = await tx.select({ bookId: book.bookId, title: book.title }).from(book).where(eq(book.bookId, testBookId)).limit(1);
        if (!c || !b) {
          console.log("  – no active course or book; reading list check skipped");
        } else {
          const rows = () =>
            tx.select().from(courseReadingList).where(and(eq(courseReadingList.courseId, c.courseId), eq(courseReadingList.bookId, b.bookId)));
          const before = await rows();
          await ops.saveReadingListEntry({ courseId: c.courseId, bookId: b.bookId, kind: "required", note: "verify", actorUserId: actor }, tx);
          await ops.saveReadingListEntry({ courseId: c.courseId, bookId: b.bookId, kind: "recommended", note: null, actorUserId: actor }, tx);
          let r = await rows();
          assert.equal(r.length, 1, "one row per course and book");
          assert.equal(r[0].kind, "recommended");
          assert.equal(r[0].isActive, 1);
          await assert.rejects(
            ops.saveReadingListEntry({ courseId: c.courseId, bookId: b.bookId, kind: "optional", note: null, actorUserId: actor }, tx),
            /required or recommended/,
          );
          await ops.removeReadingListEntry({ entryId: r[0].entryId, actorUserId: actor }, tx);
          r = await rows();
          assert.equal(r[0].isActive, 0, "removal switches the entry off, the row stays");
          await assert.rejects(ops.removeReadingListEntry({ entryId: r[0].entryId, actorUserId: actor }, tx), /not active/);
          await ops.saveReadingListEntry({ courseId: c.courseId, bookId: b.bookId, kind: "required", note: null, actorUserId: actor }, tx);
          r = await rows();
          assert.equal(r.length, 1);
          assert.equal(r[0].isActive, 1);
          assert.equal(r[0].kind, "required");
          console.log(`  ✔ reading list ${c.code}: “${b.title}” added, changed, removed (kept) and re-added${before.length ? " (it was already listed)" : ""}`);
        }

        // 2. Bulk renewal.
        const [st] = await tx
          .select({ userId: student.userId })
          .from(student)
          .innerJoin(enrollment, and(eq(enrollment.studentId, student.studentId), eq(enrollment.status, "active")))
          .limit(1);
        if (!st?.userId) {
          console.log("  – no enrolled student with a login; renewal check skipped");
        } else {
          const yesterday = addDays(today, -1);
          const [existing] = await tx.select().from(libraryMember).where(eq(libraryMember.userId, st.userId)).limit(1);
          let memberId = existing?.memberId;
          if (memberId) {
            await tx.update(libraryMember).set({ validTill: yesterday, status: "active" }).where(eq(libraryMember.memberId, memberId));
          } else {
            const [res] = await tx.insert(libraryMember).values({ userId: st.userId, memberType: "student", validTill: yesterday, status: "active" });
            memberId = Number(res.insertId);
          }
          const target = addDays(today, 200);
          const first = await ops.bulkRenewMemberships({ memberType: "student", validTill: target, actorUserId: actor }, tx);
          assert.ok(first.renewed >= 1);
          const [m1] = await tx.select().from(libraryMember).where(eq(libraryMember.memberId, memberId));
          assert.equal(m1.validTill, target, "the expired member is renewed");
          await tx.update(libraryMember).set({ validTill: yesterday, status: "blocked" }).where(eq(libraryMember.memberId, memberId));
          const second = await ops.bulkRenewMemberships({ memberType: "student", validTill: target, actorUserId: actor }, tx);
          const [m2] = await tx.select().from(libraryMember).where(eq(libraryMember.memberId, memberId));
          assert.equal(m2.validTill, yesterday, "a blocked member is left out");
          assert.ok((second.skipped.blocked ?? 0) >= 1);
          await assert.rejects(ops.bulkRenewMemberships({ memberType: "all", validTill: today, actorUserId: actor }, tx), /after today/);
          console.log(`  ✔ bulk renewal: expired member renewed to ${target}; blocked member left out; today refused`);
        }

        // 3. Stock verification.
        const open = await tx.select().from(stockVerification).where(eq(stockVerification.status, "open")).limit(1);
        const copies = await tx.select().from(bookCopy).where(eq(bookCopy.bookId, testBookId)).orderBy(asc(bookCopy.copyId));
        if (open[0] || copies.length < 2) {
          console.log(`  – ${open[0] ? "a verification is already open" : "fewer than two shelf copies"}; stock check skipped`);
        } else {
          // Only the test copies' rack, so real copies are never marked lost (and it is all rolled back anyway).
          const id = await ops.startVerification({ title: "Verify script", categoryId: null, rack: "VFY", actorUserId: actor }, tx);
          await assert.rejects(ops.startVerification({ title: "Second", categoryId: null, rack: null, actorUserId: actor }, tx), /still open/);
          const scanned = copies.slice(0, 2).map((c) => c.accessionNo);
          const r1 = await ops.recordScans({ verificationId: id, text: `${scanned.join("\n")}\nZZZ-NOT-A-COPY`, actorUserId: actor }, tx);
          assert.equal(r1.added, 3);
          assert.deepEqual(r1.unknown, ["ZZZ-NOT-A-COPY"]);
          const r2 = await ops.recordScans({ verificationId: id, text: scanned[0], actorUserId: actor }, tx);
          assert.equal(r2.added, 0);
          assert.equal(r2.repeated, 1);
          const d = (await ops.getVerification(id, tx))!;
          for (const acc of scanned) assert.ok(d.found.some((c) => c.accessionNo === acc), `${acc} found`);
          assert.ok(!d.missing.some((c) => scanned.includes(c.accessionNo)));
          assert.deepEqual(d.unknown, ["ZZZ-NOT-A-COPY"]);
          const closed = await ops.closeVerification({ verificationId: id, markMissingLost: true, note: "verify", actorUserId: actor }, tx);
          assert.equal(closed.found, d.found.length);
          assert.equal(closed.missing, d.missing.length);
          assert.equal(closed.markedLost, d.toMarkLost.length);
          assert.equal(d.missing.length, 2, "two test copies were not scanned");
          assert.equal(closed.markedLost, 2);
          if (d.toMarkLost.length > 0) {
            const lost = await tx.select({ status: bookCopy.status }).from(bookCopy).where(inArray(bookCopy.copyId, d.toMarkLost));
            assert.ok(lost.every((x) => x.status === "lost"));
          }
          await assert.rejects(ops.recordScans({ verificationId: id, text: scanned[0], actorUserId: actor }, tx), /closed/);
          console.log(
            `  ✔ stock verification: ${closed.found} of ${closed.expected} found, unknown number flagged, repeat scan ignored, ${closed.markedLost} missing marked lost, closed to scans`,
          );
        }

        throw new Rollback();
      })
      .catch((e) => {
        if (!(e instanceof Rollback)) throw e;
      });
    console.log("LIBRARY OPS LIVE CHECK PASSED (all changes rolled back)");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error("LIBRARY OPS LIVE CHECK FAILED:", e);
  process.exit(1);
});
