/**
 * Library periodic work: course reading lists, membership renewal and stock verification.
 * Owns `course_reading_list`, `stock_verification` and `stock_verification_scan`; changes
 * `library_member.valid_till` and copy statuses through the same audit trail as `library.ts`.
 */

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  batch,
  book,
  bookCategory,
  bookCopy,
  bookIssue,
  bookReservation,
  course,
  courseReadingList,
  curriculumCourse,
  enrollment,
  libraryMember,
  staff,
  stockVerification,
  stockVerificationScan,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isPendingMigration } from "@/lib/db-errors";
import { todayKolkataIso } from "@/lib/leave-rules";
import { LibraryError } from "@/lib/library";
import {
  bulkRenewSkipReason,
  classifyVerification,
  copiesToMarkLost,
  isReadingKind,
  membershipState,
  parseAccessionList,
  type MembershipState,
  type ReadingKind,
  type VerificationResult,
} from "@/lib/library-ops-rules";
import { addDays, likePattern } from "@/lib/library-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { getSetting } from "@/lib/settings";

// ---- Reading lists -----------------------------------------------------------

export type ReadingEntryDTO = {
  entryId: number;
  courseId: number;
  bookId: number;
  kind: ReadingKind;
  note: string | null;
  title: string;
  author: string | null;
  edition: string | null;
  bookActive: boolean;
  totalCopies: number;
  availableCopies: number;
};

function readingSelect(exec: Tx | typeof db = db) {
  return exec
    .select({
      entryId: courseReadingList.entryId,
      courseId: courseReadingList.courseId,
      bookId: courseReadingList.bookId,
      kind: courseReadingList.kind,
      note: courseReadingList.note,
      title: book.title,
      author: book.author,
      edition: book.edition,
      bookActive: book.isActive,
      totalCopies: sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status NOT IN ('lost','withdrawn'))`,
      availableCopies: sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status = 'available' AND bc.is_reference = 0)`,
    })
    .from(courseReadingList)
    .innerJoin(book, eq(book.bookId, courseReadingList.bookId));
}

function toEntry(r: Awaited<ReturnType<ReturnType<typeof readingSelect>["where"]>>[number]): ReadingEntryDTO {
  return {
    ...r,
    bookActive: r.bookActive === 1,
    totalCopies: Number(r.totalCopies),
    availableCopies: Number(r.availableCopies),
  };
}

/** Every course with how many books it lists. */
export async function listReadingListCourses() {
  const rows = await db
    .select({
      courseId: course.courseId,
      code: course.code,
      title: course.title,
      required: sql<number>`(SELECT COUNT(*) FROM course_reading_list rl WHERE rl.course_id = ${course.courseId} AND rl.is_active = 1 AND rl.kind = 'required')`,
      recommended: sql<number>`(SELECT COUNT(*) FROM course_reading_list rl WHERE rl.course_id = ${course.courseId} AND rl.is_active = 1 AND rl.kind = 'recommended')`,
    })
    .from(course)
    .where(eq(course.isActive, 1))
    .orderBy(asc(course.code));
  return rows.map((r) => ({ ...r, required: Number(r.required), recommended: Number(r.recommended) }));
}

export async function getReadingList(courseId: number): Promise<ReadingEntryDTO[]> {
  const rows = await readingSelect()
    .where(and(eq(courseReadingList.courseId, courseId), eq(courseReadingList.isActive, 1)))
    .orderBy(sql`FIELD(${courseReadingList.kind}, 'required', 'recommended')`, asc(book.title));
  return rows.map(toEntry);
}

/** The courses a book is listed on (none until migration 54 is applied). */
export async function getBookReadingLists(bookId: number) {
  return db
    .select({
      entryId: courseReadingList.entryId,
      courseId: course.courseId,
      code: course.code,
      title: course.title,
      kind: courseReadingList.kind,
      note: courseReadingList.note,
    })
    .from(courseReadingList)
    .innerJoin(course, eq(course.courseId, courseReadingList.courseId))
    .where(and(eq(courseReadingList.bookId, bookId), eq(courseReadingList.isActive, 1)))
    .orderBy(asc(course.code))
    .catch((e: unknown) => {
      if (isPendingMigration(e)) return [];
      throw e;
    });
}

export async function saveReadingListEntry(params: {
  courseId: number;
  bookId: number;
  kind: string;
  note: string | null;
  actorUserId: number;
}, externalTx?: Tx): Promise<void> {
  if (!isReadingKind(params.kind)) throw new LibraryError("Choose required or recommended.");
  const kind = params.kind;
  const note = params.note?.trim().slice(0, 255) || null;
  const run = async (tx: Tx) => {
    const [c] = await tx.select({ id: course.courseId }).from(course).where(eq(course.courseId, params.courseId)).limit(1);
    if (!c) throw new LibraryError("Choose a course.");
    const [b] = await tx.select({ id: book.bookId, active: book.isActive }).from(book).where(eq(book.bookId, params.bookId)).limit(1);
    if (!b) throw new LibraryError("Book not found.");
    if (b.active !== 1) throw new LibraryError("This title is withdrawn; restore it before listing it.");
    const [cur] = await tx
      .select()
      .from(courseReadingList)
      .where(and(eq(courseReadingList.courseId, params.courseId), eq(courseReadingList.bookId, params.bookId)))
      .limit(1)
      .for("update");
    if (cur) {
      await tx
        .update(courseReadingList)
        .set({ kind, note, isActive: 1, updatedAt: utcNowSql() })
        .where(eq(courseReadingList.entryId, cur.entryId));
    } else {
      await tx.insert(courseReadingList).values({ courseId: params.courseId, bookId: params.bookId, kind, note, createdBy: params.actorUserId });
    }
    await recordAudit(
      {
        userId: params.actorUserId,
        action: cur?.isActive === 1 ? "library.reading_list.update" : "library.reading_list.add",
        entityName: "course_reading_list",
        entityId: cur?.entryId ?? null,
        oldValue: cur ? { kind: cur.kind, note: cur.note, isActive: cur.isActive } : null,
        newValue: { courseId: params.courseId, bookId: params.bookId, kind, note },
      },
      tx,
    );
  };
  if (externalTx) await run(externalTx);
  else await withTransaction(run);
}

export async function removeReadingListEntry(
  params: { entryId: number; actorUserId: number },
  externalTx?: Tx,
): Promise<{ courseId: number; bookId: number }> {
  const run = async (tx: Tx) => {
    const [cur] = await tx.select().from(courseReadingList).where(eq(courseReadingList.entryId, params.entryId)).limit(1).for("update");
    if (!cur || cur.isActive !== 1) throw new LibraryError("That reading-list entry is not active.");
    await tx.update(courseReadingList).set({ isActive: 0, updatedAt: utcNowSql() }).where(eq(courseReadingList.entryId, cur.entryId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.reading_list.remove",
        entityName: "course_reading_list",
        entityId: cur.entryId,
        oldValue: { courseId: cur.courseId, bookId: cur.bookId, kind: cur.kind },
      },
      tx,
    );
    return { courseId: cur.courseId, bookId: cur.bookId };
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

/** Reading lists for the courses of a student's current year (none until migration 54 is applied). */
export async function getMyReadingLists(userId: number) {
  try {
    return await loadMyReadingLists(userId);
  } catch (e) {
    if (isPendingMigration(e)) return [];
    throw e;
  }
}

async function loadMyReadingLists(userId: number) {
  const [st] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, userId)).limit(1);
  if (!st) return [];
  const [en] = await db
    .select({ programmeId: batch.programmeId, yearNo: enrollment.yearNo })
    .from(enrollment)
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(and(eq(enrollment.studentId, st.studentId), eq(enrollment.status, "active")))
    .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId))
    .limit(1);
  if (!en) return [];
  const courses = await db
    .select({ courseId: course.courseId, code: course.code, title: course.title })
    .from(curriculumCourse)
    .innerJoin(course, eq(course.courseId, curriculumCourse.courseId))
    .where(
      and(
        eq(curriculumCourse.programmeId, en.programmeId),
        eq(curriculumCourse.yearNo, en.yearNo),
        eq(curriculumCourse.isActive, 1),
      ),
    )
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code));
  if (courses.length === 0) return [];
  const entries = (
    await readingSelect()
      .where(
        and(
          inArray(
            courseReadingList.courseId,
            courses.map((c) => c.courseId),
          ),
          eq(courseReadingList.isActive, 1),
          eq(book.isActive, 1),
        ),
      )
      .orderBy(sql`FIELD(${courseReadingList.kind}, 'required', 'recommended')`, asc(book.title))
  ).map(toEntry);

  const [member] = await db.select({ memberId: libraryMember.memberId }).from(libraryMember).where(eq(libraryMember.userId, userId)).limit(1);
  const onLoan = new Set<number>();
  const reserved = new Set<number>();
  if (member && entries.length > 0) {
    const bookIds = [...new Set(entries.map((e) => e.bookId))];
    const loans = await db
      .select({ bookId: bookCopy.bookId })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued"), inArray(bookCopy.bookId, bookIds)));
    loans.forEach((l) => onLoan.add(l.bookId));
    const res = await db
      .select({ bookId: bookReservation.bookId })
      .from(bookReservation)
      .where(
        and(
          eq(bookReservation.memberId, member.memberId),
          inArray(bookReservation.status, ["pending", "ready"]),
          inArray(bookReservation.bookId, bookIds),
        ),
      );
    res.forEach((r) => reserved.add(r.bookId));
  }
  return courses
    .map((c) => ({
      ...c,
      books: entries
        .filter((e) => e.courseId === c.courseId)
        .map((e) => ({ ...e, onLoanToMe: onLoan.has(e.bookId), reservedByMe: reserved.has(e.bookId) })),
    }))
    .filter((c) => c.books.length > 0);
}

// ---- Membership renewal ------------------------------------------------------

export type MemberFilter = "expired" | "expiring" | "no_expiry" | "all";

export async function getMembershipWarnDays(): Promise<number> {
  const v = Number(await getSetting<number>("library.membership_warn_days", 30));
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 30;
}

/** Members with name, code, eligibility (enrolled student / active staff) and loans out. */
async function loadMembers(memberType: "student" | "staff" | "all", exec: Tx | typeof db = db) {
  const rows = await exec
    .select({
      memberId: libraryMember.memberId,
      userId: libraryMember.userId,
      memberType: libraryMember.memberType,
      status: libraryMember.status,
      validTill: libraryMember.validTill,
      studentName: student.name,
      admissionNo: student.admissionNo,
      staffName: staff.name,
      employeeCode: staff.employeeCode,
      staffStatus: staff.status,
      username: userAccount.username,
      enrolled: sql<number>`EXISTS (SELECT 1 FROM enrollment e WHERE e.student_id = ${student.studentId} AND e.status = 'active')`,
      activeLoans: sql<number>`(SELECT COUNT(*) FROM book_issue bi WHERE bi.member_id = ${libraryMember.memberId} AND bi.status = 'issued')`,
    })
    .from(libraryMember)
    .innerJoin(userAccount, eq(userAccount.userId, libraryMember.userId))
    .leftJoin(student, eq(student.userId, libraryMember.userId))
    .leftJoin(staff, eq(staff.userId, libraryMember.userId))
    .where(memberType === "all" ? undefined : eq(libraryMember.memberType, memberType))
    .orderBy(asc(libraryMember.validTill), asc(libraryMember.memberId));
  return rows.map((r) => {
    const isStudent = r.studentName !== null;
    return {
      memberId: r.memberId,
      userId: r.userId,
      memberType: r.memberType,
      status: r.status,
      validTill: r.validTill,
      name: r.studentName ?? r.staffName ?? r.username,
      code: r.admissionNo ?? r.employeeCode ?? "",
      eligible: isStudent ? Number(r.enrolled) === 1 : r.staffStatus === "active",
      activeLoans: Number(r.activeLoans),
    };
  });
}

export async function listMembers(params: { filter: MemberFilter; memberType: "student" | "staff" | "all"; q?: string }) {
  const today = todayKolkataIso();
  const warnDays = await getMembershipWarnDays();
  const q = params.q?.trim().toLowerCase();
  const all = (await loadMembers(params.memberType)).map((m) => ({ ...m, state: membershipState(m.validTill, today, warnDays) as MembershipState }));
  const counts = { expired: 0, expiring: 0, no_expiry: 0, active: 0 };
  for (const m of all) counts[m.state] += 1;
  const rows = all.filter((m) => {
    if (params.filter !== "all" && m.state !== params.filter) return false;
    if (q && !m.name.toLowerCase().includes(q) && !m.code.toLowerCase().includes(q)) return false;
    return true;
  });
  return { rows: rows.slice(0, 300), total: rows.length, counts, warnDays, today };
}

/** Suggested date for a bulk renewal: the end of the next academic year, else a year after the current one ends. */
export async function suggestedRenewalDate(): Promise<string> {
  const today = todayKolkataIso();
  const years = await db
    .select({ startDate: academicYear.startDate, endDate: academicYear.endDate, isCurrent: academicYear.isCurrent })
    .from(academicYear)
    .orderBy(asc(academicYear.startDate));
  const cur = years.find((y) => y.isCurrent === 1);
  const next = cur?.startDate ? years.find((y) => y.startDate && y.startDate > cur.startDate! && y.endDate) : undefined;
  if (next?.endDate && next.endDate > today) return next.endDate;
  if (cur?.endDate && cur.endDate > today) return addDays(cur.endDate, 365);
  return addDays(today, 365);
}

export async function bulkRenewMemberships(params: {
  memberType: "student" | "staff" | "all";
  validTill: string;
  actorUserId: number;
}, externalTx?: Tx): Promise<{ renewed: number; skipped: Record<string, number> }> {
  const today = todayKolkataIso();
  if (params.validTill <= today) throw new LibraryError("Renew to a date after today.");
  if (params.validTill > addDays(today, 5 * 366)) throw new LibraryError("Renew for at most five years at a time.");
  const skipped: Record<string, number> = {};
  const ids: number[] = [];
  const run = async (tx: Tx) => {
    for (const m of await loadMembers(params.memberType, tx)) {
      const why = bulkRenewSkipReason(m, params.validTill);
      if (why) skipped[why] = (skipped[why] ?? 0) + 1;
      else ids.push(m.memberId);
    }
    if (ids.length > 0) {
      await tx
        .update(libraryMember)
        .set({ validTill: params.validTill, updatedAt: utcNowSql() })
        .where(and(inArray(libraryMember.memberId, ids), eq(libraryMember.status, "active")));
    }
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.member.bulk_renew",
        entityName: "library_member",
        entityId: null,
        newValue: { memberType: params.memberType, validTill: params.validTill, renewed: ids.length, memberIds: ids.slice(0, 500), skipped },
      },
      tx,
    );
  };
  if (externalTx) await run(externalTx);
  else await withTransaction(run);
  return { renewed: ids.length, skipped };
}

// ---- Stock verification ------------------------------------------------------

export async function listVerifications() {
  const rows = await db
    .select({
      v: stockVerification,
      categoryName: bookCategory.name,
      startedByName: userAccount.username,
      scans: sql<number>`(SELECT COUNT(*) FROM stock_verification_scan s WHERE s.verification_id = ${stockVerification.verificationId})`,
    })
    .from(stockVerification)
    .leftJoin(bookCategory, eq(bookCategory.categoryId, stockVerification.scopeCategoryId))
    .leftJoin(userAccount, eq(userAccount.userId, stockVerification.startedBy))
    .orderBy(desc(stockVerification.verificationId))
    .limit(50);
  return rows.map((r) => ({ ...r.v, categoryName: r.categoryName, startedByName: r.startedByName, scans: Number(r.scans) }));
}

export async function startVerification(
  params: { title: string; categoryId: number | null; rack: string | null; actorUserId: number },
  externalTx?: Tx,
): Promise<number> {
  const title = params.title.trim();
  if (title.length < 3) throw new LibraryError("Give the verification a name (e.g. “Annual stock check 2026”).");
  const rack = params.rack?.trim().slice(0, 100) || null;
  const run = async (tx: Tx) => {
    const open = await tx
      .select({ id: stockVerification.verificationId })
      .from(stockVerification)
      .where(eq(stockVerification.status, "open"))
      .limit(1)
      .for("update");
    if (open[0]) throw new LibraryError("Another stock verification is still open. Close it first.");
    if (params.categoryId) {
      const [c] = await tx.select({ id: bookCategory.categoryId }).from(bookCategory).where(eq(bookCategory.categoryId, params.categoryId)).limit(1);
      if (!c) throw new LibraryError("Choose a valid category.");
    }
    const [res] = await tx.insert(stockVerification).values({
      title: title.slice(0, 150),
      scopeCategoryId: params.categoryId,
      scopeRack: rack,
      startedBy: params.actorUserId,
    });
    const id = Number(res.insertId);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.stock.start",
        entityName: "stock_verification",
        entityId: id,
        newValue: { title, categoryId: params.categoryId, rack },
      },
      tx,
    );
    return id;
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

async function loadAllCopies(exec: Tx | typeof db) {
  return exec
    .select({
      copyId: bookCopy.copyId,
      accessionNo: bookCopy.accessionNo,
      status: bookCopy.status,
      rackLocation: bookCopy.rackLocation,
      categoryId: book.categoryId,
      bookId: book.bookId,
      title: book.title,
    })
    .from(bookCopy)
    .innerJoin(book, eq(book.bookId, bookCopy.bookId));
}

export type VerificationDetail = Awaited<ReturnType<typeof getVerification>>;

export async function getVerification(verificationId: number, exec: Tx | typeof db = db) {
  const [v] = await exec
    .select({ v: stockVerification, categoryName: bookCategory.name })
    .from(stockVerification)
    .leftJoin(bookCategory, eq(bookCategory.categoryId, stockVerification.scopeCategoryId))
    .where(eq(stockVerification.verificationId, verificationId))
    .limit(1);
  if (!v) return null;
  const [copies, scans] = await Promise.all([
    loadAllCopies(exec),
    exec
      .select({ accessionNo: stockVerificationScan.accessionNo, copyId: stockVerificationScan.copyId, scannedAt: stockVerificationScan.scannedAt })
      .from(stockVerificationScan)
      .where(eq(stockVerificationScan.verificationId, verificationId))
      .orderBy(desc(stockVerificationScan.scanId)),
  ]);
  const scope = { categoryId: v.v.scopeCategoryId, rack: v.v.scopeRack };
  const result: VerificationResult = classifyVerification(copies, scans, scope);
  const byId = new Map(copies.map((c) => [c.copyId, c]));
  const pick = (ids: number[]) => ids.map((id) => byId.get(id)!).sort((a, b) => a.accessionNo.localeCompare(b.accessionNo, undefined, { numeric: true }));
  return {
    ...v.v,
    categoryName: v.categoryName,
    scanCount: scans.length,
    recentScans: scans.slice(0, 15),
    expected: result.found.length + result.missing.length,
    found: pick(result.found),
    missing: pick(result.missing),
    onLoan: pick(result.onLoan),
    scannedOnLoan: pick(result.scannedOnLoan),
    scannedWrittenOff: pick(result.scannedWrittenOff),
    outOfScope: pick(result.outOfScope),
    unknown: result.unknown,
    toMarkLost: copiesToMarkLost(result.missing, copies),
  };
}

export async function recordScans(
  params: { verificationId: number; text: string; actorUserId: number },
  externalTx?: Tx,
): Promise<{ added: number; repeated: number; unknown: string[]; invalid: string[]; onLoan: string[] }> {
  const { numbers, invalid } = parseAccessionList(params.text);
  if (numbers.length === 0 && invalid.length === 0) throw new LibraryError("Scan or paste at least one accession number.");
  if (numbers.length > 2000) throw new LibraryError("Send at most 2,000 accession numbers at a time.");
  const run = async (tx: Tx) => {
    const [v] = await tx
      .select({ status: stockVerification.status })
      .from(stockVerification)
      .where(eq(stockVerification.verificationId, params.verificationId))
      .limit(1)
      .for("update");
    if (!v) throw new LibraryError("Stock verification not found.");
    if (v.status !== "open") throw new LibraryError("This stock verification is closed.");
    const copies =
      numbers.length > 0
        ? await tx
            .select({ copyId: bookCopy.copyId, accessionNo: bookCopy.accessionNo, status: bookCopy.status })
            .from(bookCopy)
            .where(inArray(bookCopy.accessionNo, numbers))
        : [];
    const byAcc = new Map(copies.map((c) => [c.accessionNo.toUpperCase(), c]));
    const existing =
      numbers.length > 0
        ? await tx
            .select({ accessionNo: stockVerificationScan.accessionNo })
            .from(stockVerificationScan)
            .where(and(eq(stockVerificationScan.verificationId, params.verificationId), inArray(stockVerificationScan.accessionNo, numbers)))
        : [];
    const already = new Set(existing.map((e) => e.accessionNo.toUpperCase()));
    let added = 0;
    const unknown: string[] = [];
    const onLoan: string[] = [];
    const values = [];
    for (const n of numbers) {
      const c = byAcc.get(n.toUpperCase());
      if (already.has(n.toUpperCase())) continue;
      if (!c) unknown.push(n);
      else if (c.status === "issued") onLoan.push(c.accessionNo);
      values.push({
        verificationId: params.verificationId,
        accessionNo: c?.accessionNo ?? n,
        copyId: c?.copyId ?? null,
        scannedBy: params.actorUserId,
      });
      added++;
    }
    if (values.length > 0) await tx.insert(stockVerificationScan).ignore().values(values);
    return { added, repeated: numbers.length - added, unknown, invalid, onLoan };
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

export async function closeVerification(
  params: { verificationId: number; markMissingLost: boolean; note: string | null; actorUserId: number },
  externalTx?: Tx,
): Promise<{ expected: number; found: number; missing: number; markedLost: number }> {
  const run = async (tx: Tx) => {
    const [v] = await tx
      .select({ status: stockVerification.status, title: stockVerification.title })
      .from(stockVerification)
      .where(eq(stockVerification.verificationId, params.verificationId))
      .limit(1)
      .for("update");
    if (!v) throw new LibraryError("Stock verification not found.");
    if (v.status !== "open") throw new LibraryError("This stock verification is already closed.");
    const d = (await getVerification(params.verificationId, tx))!;
    const today = todayKolkataIso();
    let markedLost = 0;
    if (params.markMissingLost && d.toMarkLost.length > 0) {
      // Re-check each copy's status under a lock: a copy issued or returned since the report was read is left alone.
      const locked = await tx
        .select({ copyId: bookCopy.copyId, status: bookCopy.status })
        .from(bookCopy)
        .where(inArray(bookCopy.copyId, d.toMarkLost))
        .for("update");
      const ids = locked.filter((c) => c.status === "available" || c.status === "damaged").map((c) => c.copyId);
      if (ids.length > 0) {
        await tx
          .update(bookCopy)
          .set({ status: "lost", remarks: `Missing at stock verification #${params.verificationId} (${today})`, updatedAt: utcNowSql() })
          .where(inArray(bookCopy.copyId, ids));
      }
      markedLost = ids.length;
      await recordAudit(
        {
          userId: params.actorUserId,
          action: "library.stock.mark_lost",
          entityName: "stock_verification",
          entityId: params.verificationId,
          newValue: { copyIds: ids, accessionNos: d.missing.filter((c) => ids.includes(c.copyId)).map((c) => c.accessionNo) },
        },
        tx,
      );
    }
    const counts = { expected: d.expected, found: d.found.length, missing: d.missing.length, markedLost };
    await tx
      .update(stockVerification)
      .set({
        status: "closed",
        closedBy: params.actorUserId,
        closedAt: utcNowSql(),
        expectedCount: counts.expected,
        foundCount: counts.found,
        missingCount: counts.missing,
        markedLostCount: markedLost,
        note: params.note?.trim().slice(0, 255) || null,
      })
      .where(eq(stockVerification.verificationId, params.verificationId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.stock.close",
        entityName: "stock_verification",
        entityId: params.verificationId,
        newValue: { ...counts, scans: d.scanCount, unknown: d.unknown.length, scannedOnLoan: d.scannedOnLoan.length },
      },
      tx,
    );
    return counts;
  };
  return externalTx ? run(externalTx) : withTransaction(run);
}

/** Catalog matches to add to a reading list (title / author / ISBN). */
export async function searchBooksForList(term: string) {
  const t = term.trim();
  if (t.length < 2) return [];
  const pat = likePattern(t);
  return db
    .select({ bookId: book.bookId, title: book.title, author: book.author, edition: book.edition })
    .from(book)
    .where(
      and(
        eq(book.isActive, 1),
        sql`(${book.title} LIKE ${pat} ESCAPE '!' OR ${book.author} LIKE ${pat} ESCAPE '!' OR ${book.isbn} LIKE ${pat} ESCAPE '!')`,
      ),
    )
    .orderBy(asc(book.title))
    .limit(20);
}
