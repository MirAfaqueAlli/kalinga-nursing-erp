/**
 * Library: catalog, members, circulation (issue / return / renew / lost),
 * reservations with holds, and fines.
 *
 * This module owns `book_category`, `book`, `book_copy`, `library_member`,
 * `book_issue`, `book_reservation` and `library_fine`. Student fines are
 * billed through C11's `createInvoiceLine` (one billing flow).
 * Books, copies and the accession register: `library-books.ts`. The desk's
 * pages and undo: `library-desk.ts`. The stock check: `stock-check.ts`.
 */

import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  book,
  bookCategory,
  bookCopy,
  bookIssue,
  bookReservation,
  enrollment,
  feeHead,
  libraryFine,
  libraryMember,
  staff,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { createInvoiceLine } from "@/lib/billing";
import { daysOffBetween } from "@/lib/days-off";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import {
  addDays,
  chargeableDaysLate,
  computeDueDate,
  deskDateError,
  isFinedMemberType,
  isHoldExpired,
  issueBlockReason,
  likePattern,
  MOST_CLOSED,
  normaliseIsbn,
  overdueFinePaise,
  paiseToRupees,
  renewBlockReason,
  reserveBlockReason,
  resolveLoanRule,
  type LoanRule,
  type MemberType,
} from "@/lib/library-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { studentNo } from "@/lib/roll-no";
import { getSetting } from "@/lib/settings";

/** A rule broken by a library write; the message is safe to show. */
export class LibraryError extends Error {}

// ---- Settings ----------------------------------------------------------------

export type LibraryConfig = {
  loanRules: unknown;
  finePerDay: number;
  graceDays: number;
  maxFinePerBook: number;
  finedTypes: unknown;
  lostBookCharge: number;
  feeHeadName: string;
  holdDays: number;
  maxReservations: number;
  blockWhenOverdue: boolean;
  /** Without a due date: out for long after this many months. */
  longMonths: number;
};

const num = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export async function getLibraryConfig(): Promise<LibraryConfig> {
  const [loanRules, finePerDay, graceDays, maxFine, finedTypes, lost, head, holdDays, maxRes, block, longMonths] =
    await Promise.all([
      getSetting<unknown>("library.loan_rules", null),
      getSetting<number>("library.fine_per_day", 0),
      getSetting<number>("library.fine_grace_days", 0),
      getSetting<number>("library.max_fine_per_book", 0),
      getSetting<unknown>("library.fine_member_types", ["student"]),
      getSetting<number>("library.lost_book_charge", 0),
      getSetting<string>("library.fine_fee_head", "Library Fee"),
      getSetting<number>("library.hold_days", 3),
      getSetting<number>("library.max_reservations", 2),
      getSetting<boolean>("library.block_issue_when_overdue", true),
      getSetting<number>("library.long_out_months", 4),
    ]);
  return {
    loanRules,
    finePerDay: num(finePerDay, 0),
    graceDays: Math.floor(num(graceDays, 0)),
    maxFinePerBook: num(maxFine, 0),
    finedTypes,
    lostBookCharge: num(lost, 0),
    feeHeadName: String(head || "Library Fee"),
    holdDays: Math.max(1, Math.floor(num(holdDays, 3))),
    maxReservations: Math.max(1, Math.floor(num(maxRes, 2))),
    blockWhenOverdue: block !== false,
    longMonths: Math.max(1, Math.floor(num(longMonths, 4))),
  };
}

// ---- People and members ------------------------------------------------------

export type LibraryPerson = {
  userId: number;
  kind: MemberType;
  name: string;
  code: string;
  studentId: number | null;
  enrollmentId: number | null;
  staffId: number | null;
  eligible: boolean;
};

/** Who a user is for the library: a student (with an active enrollment) or a staff member. */
export async function resolvePerson(userId: number): Promise<LibraryPerson | null> {
  const st = await db
    .select({ studentId: student.studentId, name: student.name, code: studentNo, status: student.status })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (st[0]) {
    const enr = await db
      .select({ enrollmentId: enrollment.enrollmentId })
      .from(enrollment)
      .where(and(eq(enrollment.studentId, st[0].studentId), eq(enrollment.status, "active")))
      .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId))
      .limit(1);
    return {
      userId,
      kind: "student",
      name: st[0].name,
      code: st[0].code,
      studentId: st[0].studentId,
      enrollmentId: enr[0]?.enrollmentId ?? null,
      staffId: null,
      eligible: !!enr[0],
    };
  }
  const sf = await db
    .select({ staffId: staff.staffId, name: staff.name, code: staff.employeeCode, status: staff.status })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  if (sf[0]) {
    return {
      userId,
      kind: "staff",
      name: sf[0].name,
      code: sf[0].code,
      studentId: null,
      enrollmentId: null,
      staffId: sf[0].staffId,
      eligible: sf[0].status === "active",
    };
  }
  return null;
}

type MemberRow = typeof libraryMember.$inferSelect;

async function findMember(exec: Tx | typeof db, userId: number): Promise<MemberRow | null> {
  const rows = await exec.select().from(libraryMember).where(eq(libraryMember.userId, userId)).limit(1);
  return rows[0] ?? null;
}

/** The member row for a person, created on first use. Locked for the rest of the transaction. */
async function ensureMember(tx: Tx, person: LibraryPerson, actorUserId: number): Promise<MemberRow> {
  let m = await findMember(tx, person.userId);
  if (!m) {
    await tx.insert(libraryMember).values({
      userId: person.userId,
      memberType: person.kind,
      maxBooks: 0,
      status: "active",
      createdBy: actorUserId,
    });
    m = (await findMember(tx, person.userId))!;
    await recordAudit(
      {
        userId: actorUserId,
        action: "library.member.create",
        entityName: "library_member",
        entityId: m.memberId,
        newValue: { userId: person.userId, memberType: person.kind },
      },
      tx,
    );
  }
  await tx.execute(sql`SELECT member_id FROM library_member WHERE member_id = ${m.memberId} FOR UPDATE`);
  return m;
}

export async function updateMember(params: {
  userId: number;
  status: "active" | "blocked";
  maxBooks: number;
  actorUserId: number;
}): Promise<void> {
  const person = await resolvePerson(params.userId);
  if (!person) throw new LibraryError("This login is not a student or staff member.");
  if (!Number.isInteger(params.maxBooks) || params.maxBooks < 0 || params.maxBooks > 50) {
    throw new LibraryError("The own limit must be a number from 1 to 50, or empty.");
  }
  await withTransaction(async (tx) => {
    const m = await ensureMember(tx, person, params.actorUserId);
    await tx
      .update(libraryMember)
      .set({ status: params.status, maxBooks: params.maxBooks, updatedAt: utcNowSql() })
      .where(eq(libraryMember.memberId, m.memberId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.member.update",
        entityName: "library_member",
        entityId: m.memberId,
        oldValue: { status: m.status, maxBooks: m.maxBooks },
        newValue: { status: params.status, maxBooks: params.maxBooks },
      },
      tx,
    );
  });
}

// ---- Catalog -----------------------------------------------------------------

export async function listCategories(includeInactive = false) {
  return db
    .select({ categoryId: bookCategory.categoryId, name: bookCategory.name, isActive: bookCategory.isActive })
    .from(bookCategory)
    .where(includeInactive ? undefined : eq(bookCategory.isActive, 1))
    .orderBy(asc(bookCategory.name));
}

export type CatalogItemDTO = {
  bookId: number;
  title: string;
  author: string | null;
  publisher: string | null;
  edition: string | null;
  isbn: string | null;
  callNo: string | null;
  publicationYear: number | null;
  categoryId: number;
  categoryName: string;
  subjects: number;
  isActive: number;
  totalCopies: number;
  loanableCopies: number;
  availableCopies: number;
  onLoan: number;
  referenceCopies: number;
  waiting: number;
  racks: string | null;
};

const copyCount = (cond: ReturnType<typeof sql>) =>
  sql<number>`(SELECT COUNT(*) FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND ${cond})`;

/** `show`: only books without copies, without a subject, or switched off. */
export type CatalogFilter = { q?: string; categoryId?: number | null; courseId?: number | null; show?: string };

export function catalogWhere(params: CatalogFilter) {
  const conds = [eq(book.isActive, params.show === "off" ? 0 : 1)];
  if (params.show === "nocopies") conds.push(sql`NOT EXISTS (SELECT 1 FROM book_copy bn WHERE bn.book_id = ${book.bookId} AND bn.status <> 'withdrawn')`);
  if (params.show === "nosubject") {
    conds.push(sql`${book.courseId} IS NULL AND NOT EXISTS (SELECT 1 FROM course_reading_list rn WHERE rn.book_id = ${book.bookId} AND rn.is_active = 1)`);
  }
  if (params.categoryId) conds.push(eq(book.categoryId, params.categoryId));
  if (params.courseId) {
    conds.push(
      or(
        eq(book.courseId, params.courseId),
        sql`EXISTS (SELECT 1 FROM course_reading_list rl WHERE rl.book_id = ${book.bookId} AND rl.course_id = ${params.courseId} AND rl.is_active = 1)`,
      )!,
    );
  }
  const q = params.q?.trim();
  if (q) {
    const pat = likePattern(q);
    const isbn = normaliseIsbn(q);
    conds.push(
      or(
        sql`${book.title} LIKE ${pat} ESCAPE '!'`,
        sql`${book.author} LIKE ${pat} ESCAPE '!'`,
        sql`${book.publisher} LIKE ${pat} ESCAPE '!'`,
        sql`${book.callNo} LIKE ${pat} ESCAPE '!'`,
        isbn ? eq(book.isbn, isbn) : sql`FALSE`,
        sql`EXISTS (SELECT 1 FROM book_copy bx WHERE bx.book_id = ${book.bookId} AND bx.accession_no = ${q})`,
        // 1419 finds 91/46/1419.
        /^\d{1,9}$/.test(q)
          ? sql`EXISTS (SELECT 1 FROM book_copy by_ WHERE by_.book_id = ${book.bookId} AND CAST(REGEXP_SUBSTR(by_.accession_no, '[0-9]+$') AS UNSIGNED) = ${Number(q)})`
          : sql`FALSE`,
      )!,
    );
  }
  return and(...conds)!;
}

export async function searchCatalog(params: CatalogFilter & { limit?: number; offset?: number }): Promise<{ items: CatalogItemDTO[]; total: number }> {
  const where = catalogWhere(params);
  const [rows, countRows] = await Promise.all([
    db
      .select({
        bookId: book.bookId,
        title: book.title,
        author: book.author,
        publisher: book.publisher,
        edition: book.edition,
        isbn: book.isbn,
        callNo: book.callNo,
        publicationYear: book.publicationYear,
        categoryId: book.categoryId,
        categoryName: bookCategory.name,
        subjects: sql<number>`(SELECT COUNT(*) FROM course_reading_list rs WHERE rs.book_id = ${book.bookId} AND rs.is_active = 1)`,
        isActive: book.isActive,
        totalCopies: copyCount(sql`bc.status <> 'withdrawn'`),
        loanableCopies: copyCount(sql`bc.is_reference = 0 AND bc.status IN ('available','issued','on_hold')`),
        availableCopies: copyCount(sql`bc.is_reference = 0 AND bc.status = 'available'`),
        onLoan: copyCount(sql`bc.status = 'issued'`),
        referenceCopies: copyCount(sql`bc.is_reference = 1 AND bc.status = 'available'`),
        waiting: sql<number>`(SELECT COUNT(*) FROM book_reservation br WHERE br.book_id = ${book.bookId} AND br.status = 'pending')`,
        racks: sql<string | null>`(SELECT GROUP_CONCAT(DISTINCT bc.rack_location ORDER BY bc.rack_location SEPARATOR ', ') FROM book_copy bc WHERE bc.book_id = ${book.bookId} AND bc.status = 'available' AND bc.rack_location IS NOT NULL)`,
      })
      .from(book)
      .innerJoin(bookCategory, eq(bookCategory.categoryId, book.categoryId))
      .where(where)
      .orderBy(asc(book.title), asc(book.bookId))
      .limit(Math.min(params.limit ?? 50, 200))
      .offset(params.offset ?? 0),
    db.select({ n: sql<number>`COUNT(*)` }).from(book).where(where),
  ]);
  return {
    items: rows.map((r) => ({
      ...r,
      totalCopies: Number(r.totalCopies),
      loanableCopies: Number(r.loanableCopies),
      availableCopies: Number(r.availableCopies),
      onLoan: Number(r.onLoan),
      referenceCopies: Number(r.referenceCopies),
      waiting: Number(r.waiting),
      subjects: Number(r.subjects),
    })),
    total: Number(countRows[0]?.n ?? 0),
  };
}

export type ReservationDTO = {
  reservationId: number;
  bookId: number;
  title: string;
  memberUserId: number;
  memberName: string;
  reservedOn: string;
  status: string;
  accessionNo: string | null;
  readyOn: string | null;
  expiresOn: string | null;
  queuePosition: number | null;
};

export const memberNameSql = sql<string>`COALESCE(
  (SELECT s.name FROM student s WHERE s.user_id = ${libraryMember.userId} LIMIT 1),
  (SELECT f.name FROM staff f WHERE f.user_id = ${libraryMember.userId} LIMIT 1),
  CONCAT('User ', ${libraryMember.userId}))`;

export async function listReservations(filters: {
  bookId?: number;
  memberUserId?: number;
  statuses?: string[];
}): Promise<ReservationDTO[]> {
  const conds = [];
  if (filters.bookId) conds.push(eq(bookReservation.bookId, filters.bookId));
  if (filters.memberUserId) conds.push(eq(libraryMember.userId, filters.memberUserId));
  if (filters.statuses?.length) conds.push(inArray(bookReservation.status, filters.statuses));
  const rows = await db
    .select({
      reservationId: bookReservation.reservationId,
      bookId: bookReservation.bookId,
      title: book.title,
      memberUserId: libraryMember.userId,
      memberName: memberNameSql,
      reservedOn: bookReservation.reservedOn,
      status: bookReservation.status,
      accessionNo: bookCopy.accessionNo,
      readyOn: bookReservation.readyOn,
      expiresOn: bookReservation.expiresOn,
      queuePosition: sql<number | null>`CASE WHEN ${bookReservation.status} = 'pending' THEN (
        SELECT COUNT(*) FROM book_reservation q
        WHERE q.book_id = ${bookReservation.bookId} AND q.status = 'pending'
          AND (q.reserved_on < ${bookReservation.reservedOn}
               OR (q.reserved_on = ${bookReservation.reservedOn} AND q.reservation_id <= ${bookReservation.reservationId}))
      ) ELSE NULL END`,
    })
    .from(bookReservation)
    .innerJoin(book, eq(book.bookId, bookReservation.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
    .leftJoin(bookCopy, eq(bookCopy.copyId, bookReservation.copyId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId));
  return rows.map((r) => ({ ...r, queuePosition: r.queuePosition == null ? null : Number(r.queuePosition) }));
}

// ---- Holds -------------------------------------------------------------------

/**
 * Puts a copy that is free back on the shelf, or holds it for the oldest
 * waiting reservation of its title. Returns the reservation held for, if any.
 */
export async function shelveOrHold(
  tx: Tx,
  copyId: number,
  bookId: number,
  config: LibraryConfig,
  actorUserId: number,
): Promise<{ reservationId: number; memberUserId: number } | null> {
  const today = todayKolkataIso();
  const next = await tx
    .select({ reservationId: bookReservation.reservationId, userId: libraryMember.userId })
    .from(bookReservation)
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
    .where(and(eq(bookReservation.bookId, bookId), eq(bookReservation.status, "pending")))
    .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId))
    .limit(1)
    .for("update");
  if (!next[0]) {
    await tx.update(bookCopy).set({ status: "available", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
    return null;
  }
  await tx
    .update(bookReservation)
    .set({
      status: "ready",
      copyId,
      readyOn: today,
      expiresOn: addDays(today, config.holdDays),
      updatedAt: utcNowSql(),
    })
    .where(eq(bookReservation.reservationId, next[0].reservationId));
  await tx.update(bookCopy).set({ status: "on_hold", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copyId));
  await recordAudit(
    {
      userId: actorUserId,
      action: "library.reservation.ready",
      entityName: "book_reservation",
      entityId: next[0].reservationId,
      newValue: { copyId, expiresOn: addDays(today, config.holdDays) },
    },
    tx,
  );
  return { reservationId: next[0].reservationId, memberUserId: next[0].userId };
}

/** Lapses ready holds past their expiry and passes each copy on. Returns how many lapsed. */
export async function releaseExpiredHolds(actorUserId: number | null): Promise<number> {
  const today = todayKolkataIso();
  const stale = await db
    .select({ reservationId: bookReservation.reservationId, copyId: bookReservation.copyId, bookId: bookReservation.bookId, expiresOn: bookReservation.expiresOn })
    .from(bookReservation)
    .where(and(eq(bookReservation.status, "ready"), sql`${bookReservation.expiresOn} < ${today}`));
  if (stale.length === 0) return 0;
  const config = await getLibraryConfig();
  let n = 0;
  for (const r of stale) {
    await withTransaction(async (tx) => {
      const cur = await tx
        .select({ status: bookReservation.status, expiresOn: bookReservation.expiresOn })
        .from(bookReservation)
        .where(eq(bookReservation.reservationId, r.reservationId))
        .limit(1)
        .for("update");
      if (!cur[0] || !isHoldExpired(cur[0].status, cur[0].expiresOn, today)) return;
      await tx
        .update(bookReservation)
        .set({ status: "expired", updatedAt: utcNowSql() })
        .where(eq(bookReservation.reservationId, r.reservationId));
      await recordAudit(
        { userId: actorUserId, action: "library.reservation.expire", entityName: "book_reservation", entityId: r.reservationId, newValue: { expiresOn: r.expiresOn } },
        tx,
      );
      if (r.copyId) await shelveOrHold(tx, r.copyId, r.bookId, config, actorUserId ?? 0);
      n++;
    });
  }
  return n;
}

// ---- Fines -------------------------------------------------------------------

async function chargeFine(
  tx: Tx,
  params: {
    issueId: number;
    person: { kind: string; enrollmentId: number | null };
    amountPaise: number;
    daysLate: number;
    rate: number | null;
    reason: "overdue" | "lost" | "damaged";
    description: string;
    config: LibraryConfig;
    actorUserId: number;
  },
): Promise<{ fineId: number; amount: number; invoiced: boolean } | null> {
  if (params.amountPaise <= 0 || !isFinedMemberType(params.person.kind, params.config.finedTypes)) return null;
  const amount = paiseToRupees(params.amountPaise);
  const [res] = await tx.insert(libraryFine).values({
    issueId: params.issueId,
    amount: amount.toFixed(2),
    reason: params.reason,
    status: "pending",
    daysLate: params.daysLate,
    rate: params.rate == null ? null : params.rate.toFixed(2),
    createdBy: params.actorUserId,
    createdAt: utcNowSql(),
  });
  const fineId = Number(res.insertId);
  await recordAudit(
    {
      userId: params.actorUserId,
      action: "library.fine.create",
      entityName: "library_fine",
      entityId: fineId,
      newValue: { issueId: params.issueId, amount, reason: params.reason, daysLate: params.daysLate },
    },
    tx,
  );
  const invoiced = await invoiceFine(tx, fineId, params.person.enrollmentId, amount, params.description, params.config, params.actorUserId);
  return { fineId, amount, invoiced };
}

/** Puts a pending fine on the student's fee invoice. False (fine stays pending) when that is not possible. */
async function invoiceFine(
  tx: Tx,
  fineId: number,
  enrollmentId: number | null,
  amount: number,
  description: string,
  config: LibraryConfig,
  actorUserId: number,
): Promise<boolean> {
  if (!enrollmentId) return false;
  const head = await tx
    .select({ headId: feeHead.headId })
    .from(feeHead)
    .where(and(eq(feeHead.name, config.feeHeadName), eq(feeHead.isActive, 1)))
    .limit(1);
  try {
    const line = await tx.transaction((sp) =>
      createInvoiceLine(
        {
          enrollmentId,
          headId: head[0]?.headId ?? null,
          description: description.slice(0, 250),
          amount,
          source: "extra_charge",
          referenceId: fineId,
          actorUserId,
        },
        sp,
      ),
    );
    await tx
      .update(libraryFine)
      .set({ status: "invoiced", invoiceId: line.invoiceId, updatedAt: utcNowSql() })
      .where(eq(libraryFine.fineId, fineId));
    return true;
  } catch (e) {
    console.warn("[library] could not invoice fine", fineId, (e as Error).message);
    return false;
  }
}

export async function waiveFine(params: { fineId: number; reason: string; actorUserId: number }): Promise<void> {
  if (params.reason.trim().length < 3) throw new LibraryError("Write the reason.");
  await withTransaction(async (tx) => {
    const cur = await tx.select().from(libraryFine).where(eq(libraryFine.fineId, params.fineId)).limit(1).for("update");
    if (!cur[0]) throw new LibraryError("Fine not found.");
    if (cur[0].status !== "pending") {
      throw new LibraryError(
        cur[0].status === "invoiced"
          ? "This amount is on the student's fees already. Only the Principal can take it off."
          : "This amount is taken off already.",
      );
    }
    await tx
      .update(libraryFine)
      .set({ status: "waived", waivedBy: params.actorUserId, waiveReason: params.reason.trim().slice(0, 255), updatedAt: utcNowSql() })
      .where(eq(libraryFine.fineId, params.fineId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.fine.waive",
        entityName: "library_fine",
        entityId: params.fineId,
        oldValue: { status: "pending", amount: cur[0].amount },
        newValue: { status: "waived", reason: params.reason },
      },
      tx,
    );
  });
}

/** Retries putting a pending student fine on the fee invoice. */
export async function billPendingFine(params: { fineId: number; actorUserId: number }): Promise<void> {
  const config = await getLibraryConfig();
  const rows = await db
    .select({
      status: libraryFine.status,
      amount: libraryFine.amount,
      reason: libraryFine.reason,
      userId: libraryMember.userId,
      title: book.title,
      accessionNo: bookCopy.accessionNo,
    })
    .from(libraryFine)
    .innerJoin(bookIssue, eq(bookIssue.issueId, libraryFine.issueId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .where(eq(libraryFine.fineId, params.fineId))
    .limit(1);
  const f = rows[0];
  if (!f) throw new LibraryError("Fine not found.");
  if (f.status !== "pending") throw new LibraryError("This amount is not open any more.");
  const person = await resolvePerson(f.userId);
  if (!person?.enrollmentId) throw new LibraryError("Only a student who is studying here now has fees to put it on.");
  await withTransaction(async (tx) => {
    // Re-check under a lock so two clicks cannot bill the same fine twice.
    const cur = await tx
      .select({ status: libraryFine.status })
      .from(libraryFine)
      .where(eq(libraryFine.fineId, params.fineId))
      .limit(1)
      .for("update");
    if (cur[0]?.status !== "pending") throw new LibraryError("This amount is not open any more.");
    const ok = await invoiceFine(
      tx,
      params.fineId,
      person.enrollmentId,
      Number(f.amount),
      `Library fine (${f.reason}) — ${f.title} [${f.accessionNo}]`,
      config,
      params.actorUserId,
    );
    if (!ok) throw new LibraryError("It could not be put on the fees. Ask the accountant whether this student has a bill.");
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.fine.bill",
        entityName: "library_fine",
        entityId: params.fineId,
        newValue: { amount: Number(f.amount), enrollmentId: person.enrollmentId },
      },
      tx,
    );
  });
}

// ---- Circulation -------------------------------------------------------------

async function memberState(exec: Tx | typeof db, memberId: number, today: string) {
  const rows = await exec
    .select({
      active: sql<number>`SUM(CASE WHEN ${bookIssue.status} = 'issued' THEN 1 ELSE 0 END)`,
      overdue: sql<number>`SUM(CASE WHEN ${bookIssue.status} = 'issued' AND ${bookIssue.dueOn} < ${today} THEN 1 ELSE 0 END)`,
    })
    .from(bookIssue)
    .where(eq(bookIssue.memberId, memberId));
  return { activeLoans: Number(rows[0]?.active ?? 0), overdueLoans: Number(rows[0]?.overdue ?? 0) };
}

async function staffIdForUser(exec: Tx | typeof db, userId: number): Promise<number | null> {
  const r = await exec.select({ id: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1);
  return r[0]?.id ?? null;
}

/** The due date, moved off Sundays and the college's holidays. */
async function dueDateFrom(from: string, loanDays: number | null): Promise<string | null> {
  const plain = computeDueDate(from, loanDays);
  return plain && computeDueDate(from, loanDays, await daysOffBetween(plain, addDays(plain, MOST_CLOSED), "staff"));
}

export async function issueBook(params: {
  memberUserId: number;
  copyId: number;
  /** The day it was given; also an earlier one, for books already out. */
  issuedOn: string;
  actorUserId: number;
}): Promise<{ issueId: number; dueOn: string | null; title: string; accessionNo: string; memberName: string }> {
  const person = await resolvePerson(params.memberUserId);
  if (!person) throw new LibraryError("This login is not a student or staff member.");
  if (!person.eligible) {
    throw new LibraryError(person.kind === "student" ? `${person.name} is not studying here now.` : `${person.name} is not working here now.`);
  }
  await releaseExpiredHolds(params.actorUserId);
  const config = await getLibraryConfig();
  const { issuedOn } = params;
  const wrongDay = deskDateError(issuedOn, todayKolkataIso(), null);
  if (wrongDay) throw new LibraryError(wrongDay);

  return withTransaction(async (tx) => {
    const member = await ensureMember(tx, person, params.actorUserId);
    const copyRows = await tx
      .select({
        copyId: bookCopy.copyId,
        bookId: bookCopy.bookId,
        status: bookCopy.status,
        isReference: bookCopy.isReference,
        accessionNo: bookCopy.accessionNo,
        title: book.title,
        bookActive: book.isActive,
      })
      .from(bookCopy)
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(eq(bookCopy.copyId, params.copyId))
      .limit(1)
      .for("update");
    const copy = copyRows[0];
    if (!copy) throw new LibraryError("This copy is not there any more.");
    if (copy.isReference) throw new LibraryError("This is a reference copy and cannot be taken out.");
    if (copy.bookActive !== 1) throw new LibraryError("This book is switched off.");

    const rule = resolveLoanRule(member.memberType, config.loanRules, member.maxBooks);
    // Late on that day: a book entered afterwards is not stopped by one that is late today.
    const state = await memberState(tx, member.memberId, issuedOn);
    const block = issueBlockReason(
      { status: member.status, ...state },
      rule,
      { blockWhenOverdue: config.blockWhenOverdue },
    );
    if (block) throw new LibraryError(block);

    const sameTitle = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued"), eq(bookCopy.bookId, copy.bookId)));
    if (Number(sameTitle[0]?.n) > 0) throw new LibraryError(`${person.name} already has a copy of this book.`);

    const own = await tx
      .select()
      .from(bookReservation)
      .where(
        and(
          eq(bookReservation.memberId, member.memberId),
          eq(bookReservation.bookId, copy.bookId),
          inArray(bookReservation.status, ["pending", "ready"]),
        ),
      )
      .limit(1)
      .for("update");
    const reservation = own[0] ?? null;

    if (copy.status === "on_hold") {
      if (!reservation || reservation.status !== "ready" || reservation.copyId !== copy.copyId) {
        throw new LibraryError("This copy is held for another member's reservation.");
      }
    } else if (copy.status !== "available") {
      throw new LibraryError(`This copy is not on the shelf (status: ${copy.status.replace("_", " ")}).`);
    } else {
      // Someone is waiting and no hold has been placed yet: keep the queue fair.
      const waiting = await tx
        .select({ memberId: bookReservation.memberId })
        .from(bookReservation)
        .where(and(eq(bookReservation.bookId, copy.bookId), eq(bookReservation.status, "pending")))
        .orderBy(asc(bookReservation.reservedOn), asc(bookReservation.reservationId))
        .limit(1);
      if (waiting[0] && waiting[0].memberId !== member.memberId) {
        throw new LibraryError("Another member reserved this title first. Hold this copy for them instead.");
      }
    }

    const [before] = await tx
      .select({ until: sql<string | null>`MAX(${bookIssue.returnedOn})` })
      .from(bookIssue)
      .where(and(eq(bookIssue.copyId, copy.copyId), eq(bookIssue.status, "returned")));
    if (before?.until && before.until > issuedOn) throw new LibraryError(`This copy was with somebody else until ${formatIndiaDate(before.until)}.`);

    const dueOn = await dueDateFrom(issuedOn, rule.loanDays);
    const [res] = await tx.insert(bookIssue).values({
      copyId: copy.copyId,
      memberId: member.memberId,
      issuedOn,
      dueOn,
      status: "issued",
      reservationId: reservation?.reservationId ?? null,
      issuedBy: await staffIdForUser(tx, params.actorUserId),
      issuedByUser: params.actorUserId,
      // The day it was typed in, for the undo.
      createdAt: utcNowSql(),
    });
    const issueId = Number(res.insertId);
    await tx.update(bookCopy).set({ status: "issued", updatedAt: utcNowSql() }).where(eq(bookCopy.copyId, copy.copyId));

    if (reservation) {
      await tx
        .update(bookReservation)
        .set({ status: "fulfilled", issueId, updatedAt: utcNowSql() })
        .where(eq(bookReservation.reservationId, reservation.reservationId));
      // Their hold was on a different copy: pass that copy on.
      if (reservation.status === "ready" && reservation.copyId && reservation.copyId !== copy.copyId) {
        await shelveOrHold(tx, reservation.copyId, copy.bookId, config, params.actorUserId);
      }
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.issue",
        entityName: "book_issue",
        entityId: issueId,
        newValue: { copyId: copy.copyId, accessionNo: copy.accessionNo, memberUserId: person.userId, issuedOn, dueOn, reservationId: reservation?.reservationId ?? null },
      },
      tx,
    );
    return { issueId, dueOn, title: copy.title, accessionNo: copy.accessionNo, memberName: person.name };
  });
}

export type ReturnResult = {
  title: string;
  accessionNo: string;
  memberName: string;
  daysLate: number;
  fine: { amount: number; invoiced: boolean } | null;
  damage: { amount: number; invoiced: boolean } | null;
  heldFor: string | null;
};

export async function returnBook(params: {
  issueId: number;
  returnedOn: string;
  damaged: boolean;
  /** For a damaged book; null: nothing to pay. */
  chargeRupees: number | null;
  actorUserId: number;
}): Promise<ReturnResult> {
  const config = await getLibraryConfig();
  const { returnedOn } = params;
  const result = await withTransaction(async (tx) => {
    const [loan] = await tx
      .select({
        status: bookIssue.status, issuedOn: bookIssue.issuedOn, dueOn: bookIssue.dueOn, userId: libraryMember.userId,
        copyId: bookCopy.copyId, bookId: bookCopy.bookId, accessionNo: bookCopy.accessionNo, title: book.title,
      })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(eq(bookIssue.issueId, params.issueId))
      .limit(1)
      .for("update");
    if (loan?.status !== "issued") throw new LibraryError("This book is back already.");
    const wrongDay = deskDateError(returnedOn, todayKolkataIso(), { date: loan.issuedOn, why: `It was given on ${formatIndiaDate(loan.issuedOn)}.` });
    if (wrongDay) throw new LibraryError(wrongDay);
    const copy = loan;
    const person = await resolvePerson(loan.userId);

    await tx
      .update(bookIssue)
      .set({ status: "returned", returnedOn, returnedByUser: params.actorUserId, remarks: params.damaged ? "Returned damaged" : null, updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, params.issueId));

    const daysLate = chargeableDaysLate(loan.dueOn, returnedOn, config.graceDays);
    const fine = await chargeFine(tx, {
      issueId: params.issueId,
      person: { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null },
      amountPaise: overdueFinePaise(daysLate, config.finePerDay, config.maxFinePerBook),
      daysLate,
      rate: config.finePerDay,
      reason: "overdue",
      description: `Library fine — ${copy.title} [${copy.accessionNo}] returned ${daysLate} day${daysLate === 1 ? "" : "s"} late`,
      config,
      actorUserId: params.actorUserId,
    });

    let damage: Awaited<ReturnType<typeof chargeFine>> = null;
    if (params.damaged && params.chargeRupees) {
      damage = await chargeFine(tx, {
        issueId: params.issueId,
        person: { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null },
        amountPaise: Math.round(params.chargeRupees * 100),
        daysLate: 0,
        rate: null,
        reason: "damaged",
        description: `Damaged library book — ${copy.title} [${copy.accessionNo}]`,
        config,
        actorUserId: params.actorUserId,
      });
    }

    let heldFor: { memberUserId: number } | null = null;
    if (params.damaged) {
      await tx
        .update(bookCopy)
        .set({ status: "damaged", updatedAt: utcNowSql() })
        .where(eq(bookCopy.copyId, copy.copyId));
    } else {
      heldFor = await shelveOrHold(tx, copy.copyId, copy.bookId, config, params.actorUserId);
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.return",
        entityName: "book_issue",
        entityId: params.issueId,
        newValue: {
          accessionNo: copy.accessionNo,
          returnedOn,
          daysLate,
          damaged: params.damaged,
          fine: fine?.amount ?? 0,
          damageCharge: damage?.amount ?? 0,
        },
      },
      tx,
    );
    return { copy, person, daysLate, fine, damage, heldFor };
  });
  const holder = result.heldFor ? await resolvePerson(result.heldFor.memberUserId) : null;
  return {
    title: result.copy.title,
    accessionNo: result.copy.accessionNo,
    memberName: result.person?.name ?? "Member",
    daysLate: result.daysLate,
    fine: result.fine ? { amount: result.fine.amount, invoiced: result.fine.invoiced } : null,
    damage: result.damage ? { amount: result.damage.amount, invoiced: result.damage.invoiced } : null,
    heldFor: holder?.name ?? (result.heldFor ? "the next member" : null),
  };
}

export async function renewLoan(params: {
  issueId: number;
  actorUserId: number;
  /** Set when a member renews their own loan; the loan must be theirs. */
  selfUserId?: number;
}): Promise<string> {
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookIssue.status,
        dueOn: bookIssue.dueOn,
        renewCount: bookIssue.renewCount,
        bookId: bookCopy.bookId,
        memberType: libraryMember.memberType,
        maxBooks: libraryMember.maxBooks,
        memberStatus: libraryMember.status,
        userId: libraryMember.userId,
      })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(eq(bookIssue.issueId, params.issueId))
      .limit(1)
      .for("update");
    const loan = rows[0];
    if (!loan || (params.selfUserId != null && loan.userId !== params.selfUserId)) throw new LibraryError("Loan not found.");
    const person = await resolvePerson(loan.userId);
    const rule: LoanRule = resolveLoanRule(loan.memberType, config.loanRules, loan.maxBooks);
    const waiting = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookReservation)
      .where(and(eq(bookReservation.bookId, loan.bookId), eq(bookReservation.status, "pending")));
    const block = renewBlockReason({
      status: loan.status,
      dueOn: loan.dueOn,
      renewCount: loan.renewCount,
      maxRenewals: rule.maxRenewals,
      loanDays: rule.loanDays,
      mayBorrow: loan.memberStatus === "active" && person?.eligible === true,
      todayIso: today,
      othersWaiting: Number(waiting[0]?.n) > 0,
    });
    if (block) throw new LibraryError(block);
    // A renewal adds a full loan period to the current due date (never earlier than today).
    const base = loan.dueOn && loan.dueOn > today ? loan.dueOn : today;
    const dueOn = (await dueDateFrom(base, rule.loanDays))!;
    await tx
      .update(bookIssue)
      .set({ dueOn, renewCount: loan.renewCount + 1, updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, params.issueId));
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.renew",
        entityName: "book_issue",
        entityId: params.issueId,
        oldValue: { dueOn: loan.dueOn, renewCount: loan.renewCount },
        newValue: { dueOn, renewCount: loan.renewCount + 1, self: params.selfUserId != null },
      },
      tx,
    );
    return dueOn;
  });
}

/** A borrowed copy is lost: the loan closes and the copy is lost. The charge is what the desk confirmed. */
export async function markLoanLost(params: { issueId: number; chargeRupees: number | null; actorUserId: number }): Promise<{ title: string; total: number; invoiced: boolean }> {
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookIssue.status,
        dueOn: bookIssue.dueOn,
        copyId: bookIssue.copyId,
        accessionNo: bookCopy.accessionNo,
        title: book.title,
        userId: libraryMember.userId,
      })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .where(eq(bookIssue.issueId, params.issueId))
      .limit(1)
      .for("update");
    const loan = rows[0];
    if (!loan) throw new LibraryError("Loan not found.");
    if (loan.status !== "issued") throw new LibraryError("This book is not with anybody any more.");
    const person = await resolvePerson(loan.userId);
    const who = { kind: person?.kind ?? "student", enrollmentId: person?.enrollmentId ?? null };

    await tx
      .update(bookIssue)
      .set({ status: "lost", returnedOn: today, returnedByUser: params.actorUserId, remarks: "Reported lost", updatedAt: utcNowSql() })
      .where(eq(bookIssue.issueId, params.issueId));
    await tx
      .update(bookCopy)
      .set({ status: "lost", updatedAt: utcNowSql() })
      .where(eq(bookCopy.copyId, loan.copyId));

    const daysLate = chargeableDaysLate(loan.dueOn, today, config.graceDays);
    const overdue = await chargeFine(tx, {
      issueId: params.issueId,
      person: who,
      amountPaise: overdueFinePaise(daysLate, config.finePerDay, config.maxFinePerBook),
      daysLate,
      rate: config.finePerDay,
      reason: "overdue",
      description: `Library fine — ${loan.title} [${loan.accessionNo}] ${daysLate} day${daysLate === 1 ? "" : "s"} late`,
      config,
      actorUserId: params.actorUserId,
    });
    const lost = await chargeFine(tx, {
      issueId: params.issueId,
      person: who,
      amountPaise: Math.round((params.chargeRupees ?? 0) * 100),
      daysLate: 0,
      rate: null,
      reason: "lost",
      description: `Lost library book — ${loan.title} [${loan.accessionNo}]`,
      config,
      actorUserId: params.actorUserId,
    });
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.lost",
        entityName: "book_issue",
        entityId: params.issueId,
        newValue: { copyId: loan.copyId, overdue: overdue?.amount ?? 0, replacement: lost?.amount ?? 0 },
      },
      tx,
    );
    return {
      title: loan.title,
      total: (overdue?.amount ?? 0) + (lost?.amount ?? 0),
      invoiced: (overdue?.invoiced ?? true) && (lost?.invoiced ?? true),
    };
  });
}

export async function reserveBook(params: { userId: number; bookId: number; actorUserId: number }): Promise<number> {
  const person = await resolvePerson(params.userId);
  if (!person || !person.eligible) throw new LibraryError("Only current students and staff can reserve books.");
  await releaseExpiredHolds(params.actorUserId);
  const config = await getLibraryConfig();
  const today = todayKolkataIso();
  return withTransaction(async (tx) => {
    const member = await ensureMember(tx, person, params.actorUserId);
    const b = await tx.select({ isActive: book.isActive }).from(book).where(eq(book.bookId, params.bookId)).limit(1);
    if (!b[0] || b[0].isActive !== 1) throw new LibraryError("Book not found.");
    const [counts] = await tx
      .select({
        available: sql<number>`SUM(CASE WHEN ${bookCopy.status} = 'available' AND ${bookCopy.isReference} = 0 THEN 1 ELSE 0 END)`,
        loanable: sql<number>`SUM(CASE WHEN ${bookCopy.isReference} = 0 AND ${bookCopy.status} IN ('available','issued','on_hold') THEN 1 ELSE 0 END)`,
      })
      .from(bookCopy)
      .where(eq(bookCopy.bookId, params.bookId));
    const mine = await tx
      .select({ bookId: bookReservation.bookId })
      .from(bookReservation)
      .where(and(eq(bookReservation.memberId, member.memberId), inArray(bookReservation.status, ["pending", "ready"])));
    const borrowed = await tx
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookIssue)
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued"), eq(bookCopy.bookId, params.bookId)));
    const block = reserveBlockReason({
      memberStatus: member.status,
      availableCopies: Number(counts?.available ?? 0),
      loanableCopies: Number(counts?.loanable ?? 0),
      activeReservations: mine.length,
      maxReservations: config.maxReservations,
      alreadyReserved: mine.some((m) => m.bookId === params.bookId),
      alreadyBorrowed: Number(borrowed[0]?.n) > 0,
    });
    if (block) throw new LibraryError(block);
    const [res] = await tx.insert(bookReservation).values({
      bookId: params.bookId,
      memberId: member.memberId,
      reservedOn: today,
      status: "pending",
    });
    const reservationId = Number(res.insertId);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.reservation.create",
        entityName: "book_reservation",
        entityId: reservationId,
        newValue: { bookId: params.bookId, memberUserId: params.userId },
      },
      tx,
    );
    return reservationId;
  });
}

export async function cancelReservation(params: {
  reservationId: number;
  actorUserId: number;
  selfUserId?: number;
}): Promise<void> {
  const config = await getLibraryConfig();
  await withTransaction(async (tx) => {
    const rows = await tx
      .select({
        status: bookReservation.status,
        copyId: bookReservation.copyId,
        bookId: bookReservation.bookId,
        userId: libraryMember.userId,
      })
      .from(bookReservation)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookReservation.memberId))
      .where(eq(bookReservation.reservationId, params.reservationId))
      .limit(1)
      .for("update");
    const r = rows[0];
    if (!r || (params.selfUserId != null && r.userId !== params.selfUserId)) throw new LibraryError("Reservation not found.");
    if (r.status !== "pending" && r.status !== "ready") throw new LibraryError("This reservation is already closed.");
    await tx
      .update(bookReservation)
      .set({ status: "cancelled", updatedAt: utcNowSql() })
      .where(eq(bookReservation.reservationId, params.reservationId));
    if (r.status === "ready" && r.copyId) await shelveOrHold(tx, r.copyId, r.bookId, config, params.actorUserId);
    await recordAudit(
      {
        userId: params.actorUserId,
        action: "library.reservation.cancel",
        entityName: "book_reservation",
        entityId: params.reservationId,
        oldValue: { status: r.status },
        newValue: { status: "cancelled", self: params.selfUserId != null },
      },
      tx,
    );
  });
}

// ---- Member view and reports -------------------------------------------------

export type LoanDTO = {
  issueId: number;
  bookId: number;
  title: string;
  author: string | null;
  accessionNo: string;
  issuedOn: string;
  dueOn: string | null;
  returnedOn: string | null;
  status: string;
  renewCount: number;
  daysOverdue: number;
};

export type FineDTO = {
  fineId: number;
  issueId: number;
  amount: string;
  reason: string | null;
  status: string;
  daysLate: number;
  invoiceId: number | null;
  waiveReason: string | null;
  createdAt: string;
  title: string;
  accessionNo: string;
  memberUserId: number;
  memberName: string;
};

function loanSelect() {
  return db
    .select({
      issueId: bookIssue.issueId,
      bookId: book.bookId,
      title: book.title,
      author: book.author,
      accessionNo: bookCopy.accessionNo,
      price: bookCopy.price,
      issuedOn: bookIssue.issuedOn,
      dueOn: bookIssue.dueOn,
      returnedOn: bookIssue.returnedOn,
      status: bookIssue.status,
      renewCount: bookIssue.renewCount,
      memberUserId: libraryMember.userId,
      memberType: libraryMember.memberType,
      memberName: memberNameSql,
    })
    .from(bookIssue)
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId));
}

function withOverdue<T extends { dueOn: string | null; status: string }>(rows: T[], today: string) {
  return rows.map((r) => ({
    ...r,
    daysOverdue: r.status === "issued" && r.dueOn && r.dueOn < today ? chargeableDaysLate(r.dueOn, today, 0) : 0,
  }));
}

export async function listFines(filters: { status?: string; memberUserId?: number; limit?: number }): Promise<FineDTO[]> {
  const conds = [];
  if (filters.status) conds.push(eq(libraryFine.status, filters.status));
  if (filters.memberUserId) conds.push(eq(libraryMember.userId, filters.memberUserId));
  return db
    .select({
      fineId: libraryFine.fineId,
      issueId: libraryFine.issueId,
      amount: libraryFine.amount,
      reason: libraryFine.reason,
      status: libraryFine.status,
      daysLate: libraryFine.daysLate,
      invoiceId: libraryFine.invoiceId,
      waiveReason: libraryFine.waiveReason,
      createdAt: libraryFine.createdAt,
      title: book.title,
      accessionNo: bookCopy.accessionNo,
      memberUserId: libraryMember.userId,
      memberName: memberNameSql,
    })
    .from(libraryFine)
    .innerJoin(bookIssue, eq(bookIssue.issueId, libraryFine.issueId))
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(libraryFine.fineId))
    .limit(filters.limit ?? 200);
}

export async function getMemberOverview(userId: number) {
  const person = await resolvePerson(userId);
  if (!person) return null;
  const today = todayKolkataIso();
  const [member, config] = await Promise.all([findMember(db, userId), getLibraryConfig()]);
  const rule = resolveLoanRule(person.kind, config.loanRules, member?.maxBooks);
  if (!member) {
    return { person, member: null, rule, config, loans: [], history: [], reservations: [], fines: [], today };
  }
  const [current, history, reservations, fines] = await Promise.all([
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued")))
      .orderBy(asc(bookIssue.dueOn)),
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), inArray(bookIssue.status, ["returned", "lost"])))
      .orderBy(desc(bookIssue.issueId))
      .limit(20),
    listReservations({ memberUserId: userId, statuses: ["pending", "ready"] }),
    listFines({ memberUserId: userId, limit: 50 }),
  ]);
  return {
    person,
    member,
    rule,
    config,
    loans: withOverdue(current, today),
    history: withOverdue(history, today),
    reservations,
    fines,
    today,
  };
}

export async function getLibraryStats() {
  const today = todayKolkataIso();
  const [[titles], [copies], [loans], [holds], [fines]] = await Promise.all([
    db.select({ n: sql<number>`COUNT(*)` }).from(book).where(eq(book.isActive, 1)),
    db
      .select({
        total: sql<number>`SUM(CASE WHEN ${bookCopy.status} <> 'withdrawn' THEN 1 ELSE 0 END)`,
        available: sql<number>`SUM(CASE WHEN ${bookCopy.status} = 'available' THEN 1 ELSE 0 END)`,
      })
      .from(bookCopy),
    db
      .select({
        out: sql<number>`COUNT(*)`,
        overdue: sql<number>`SUM(CASE WHEN ${bookIssue.dueOn} < ${today} THEN 1 ELSE 0 END)`,
      })
      .from(bookIssue)
      .where(eq(bookIssue.status, "issued")),
    db
      .select({
        ready: sql<number>`SUM(CASE WHEN ${bookReservation.status} = 'ready' THEN 1 ELSE 0 END)`,
        waiting: sql<number>`SUM(CASE WHEN ${bookReservation.status} = 'pending' THEN 1 ELSE 0 END)`,
      })
      .from(bookReservation)
      .where(inArray(bookReservation.status, ["pending", "ready"])),
    db
      .select({ n: sql<number>`COUNT(*)`, amount: sql<string>`COALESCE(SUM(${libraryFine.amount}), 0)` })
      .from(libraryFine)
      .where(eq(libraryFine.status, "pending")),
  ]);
  return {
    titles: Number(titles?.n ?? 0),
    copies: Number(copies?.total ?? 0),
    available: Number(copies?.available ?? 0),
    onLoan: Number(loans?.out ?? 0),
    overdue: Number(loans?.overdue ?? 0),
    holdsReady: Number(holds?.ready ?? 0),
    waiting: Number(holds?.waiting ?? 0),
    pendingFines: Number(fines?.n ?? 0),
    pendingFineAmount: Number(fines?.amount ?? 0),
  };
}

/** What the bell tells a borrower: the loans and the reserved books ready to collect. */
export async function getLibraryDashboardForUser(userId: number) {
  const member = await findMember(db, userId);
  if (!member) return null;
  const today = todayKolkataIso();
  const [loans, ready] = await Promise.all([
    loanSelect()
      .where(and(eq(bookIssue.memberId, member.memberId), eq(bookIssue.status, "issued")))
      .orderBy(asc(bookIssue.dueOn)),
    db
      .select({ n: sql<number>`COUNT(*)` })
      .from(bookReservation)
      .where(and(eq(bookReservation.memberId, member.memberId), eq(bookReservation.status, "ready"), sql`${bookReservation.expiresOn} >= ${today}`)),
  ]);
  if (loans.length === 0 && Number(ready[0]?.n ?? 0) === 0) return null;
  return {
    loans: withOverdue(loans, today),
    holdsReady: Number(ready[0]?.n ?? 0),
  };
}
