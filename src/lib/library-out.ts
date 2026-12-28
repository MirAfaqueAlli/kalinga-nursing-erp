/** Library: the books people have now, the amounts to pay, and the Overview. */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import { batch, book, bookCopy, bookIssue, bookReservation, designation, enrollment, feeCharge, feeInstallment, invoice, invoiceLine, libraryFine, libraryMember, programme, staff, student } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { ordinalYear } from "@/lib/batch-rules";
import { takeFineOffTx } from "@/lib/billing";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { rupees } from "@/lib/fees-overview-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getLibraryConfig, getLibraryStats, LibraryError, listReservations, memberNameSql, releaseExpiredHolds, searchCatalog } from "@/lib/library";
import { chargeableDaysLate, isDueSoon, isFinedMemberType, outFlags, type OutFlags, overdueFinePaise, paiseToRupees } from "@/lib/library-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { askRefund, RefundError } from "@/lib/refunds";
import { studentNo } from "@/lib/roll-no";
import { tellTakenOff } from "@/lib/student-changes";

export const OUT_PATH = "/library/overdue";

// ---- Who the borrowers are ---------------------------------------------------------------

type Borrower = { name: string; code: string; detail: string | null; batchId: number | null; batchName: string | null; hereNow: boolean };

/** Name, code and course or designation. A student who left has the last batch. */
async function loadBorrowers(userIds: number[]): Promise<Map<number, Borrower>> {
  const out = new Map<number, Borrower>();
  if (userIds.length === 0) return out;
  const [workers, students] = await Promise.all([
    db
      .select({ userId: staff.userId, name: staff.name, code: staff.employeeCode, status: staff.status, title: designation.title })
      .from(staff)
      .innerJoin(designation, eq(designation.designationId, staff.designationId))
      .where(inArray(staff.userId, userIds)),
    db
      .select({ userId: student.userId, name: student.name, code: studentNo, status: enrollment.status, yearNo: enrollment.yearNo, batchId: batch.batchId, batchName: batch.name, course: programme.name })
      .from(student)
      .leftJoin(enrollment, eq(enrollment.studentId, student.studentId))
      .leftJoin(batch, eq(batch.batchId, enrollment.batchId))
      .leftJoin(programme, eq(programme.programmeId, batch.programmeId))
      .where(inArray(student.userId, userIds))
      .orderBy(sql`${enrollment.status} = 'active' DESC`, desc(enrollment.yearNo), desc(enrollment.enrollmentId)),
  ]);
  for (const x of workers) out.set(x.userId!, { name: x.name, code: x.code, detail: x.title, batchId: null, batchName: null, hereNow: x.status === "active" });
  // A student comes before a staff record, as at the desk; the first row is the present year.
  const seen = new Set<number>();
  for (const x of students) {
    if (seen.has(x.userId!)) continue;
    seen.add(x.userId!);
    out.set(x.userId!, { name: x.name, code: x.code, detail: x.course ? `${x.course}, ${ordinalYear(x.yearNo!)}` : null, batchId: x.batchId, batchName: x.batchName, hereNow: x.status === "active" });
  }
  return out;
}

// ---- Books out ---------------------------------------------------------------------------

export type BookOut = Borrower &
  OutFlags & {
    issueId: number;
    userId: number;
    kind: string;
    title: string;
    accessionNo: string;
    issuedOn: string;
    dueOn: string | null;
    /** What the late fine would be today; 0 without one. */
    fineSoFar: number;
  };

/** Every book somebody has now, the one given first on top. */
export async function listBooksOut(today = todayKolkataIso()): Promise<BookOut[]> {
  const [config, loans] = await Promise.all([
    getLibraryConfig(),
    db
      .select({ issueId: bookIssue.issueId, userId: libraryMember.userId, kind: libraryMember.memberType, title: book.title, accessionNo: bookCopy.accessionNo, issuedOn: bookIssue.issuedOn, dueOn: bookIssue.dueOn })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
      .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
      .innerJoin(book, eq(book.bookId, bookCopy.bookId))
      .where(eq(bookIssue.status, "issued"))
      .orderBy(asc(bookIssue.issuedOn), asc(bookIssue.issueId)),
  ]);
  const people = await loadBorrowers([...new Set(loans.map((l) => l.userId))]);
  return loans.map((l) => {
    const who = people.get(l.userId) ?? { name: `User ${l.userId}`, code: "", detail: null, batchId: null, batchName: null, hereNow: false };
    const fine = isFinedMemberType(l.kind, config.finedTypes) ? overdueFinePaise(chargeableDaysLate(l.dueOn, today, config.graceDays), config.finePerDay, config.maxFinePerBook) : 0;
    return { ...l, ...who, ...outFlags({ issuedOn: l.issuedOn, dueOn: l.dueOn, hereNow: who.hereNow }, today, config.longMonths), fineSoFar: paiseToRupees(fine) };
  });
}

// ---- Amounts -----------------------------------------------------------------------------

export type AmountState = "open" | "fees" | "paid" | "off";
export type AmountRow = { fineId: number; userId: number; name: string; title: string; accessionNo: string; reason: string | null; daysLate: number; amount: number; createdAt: string; why: string | null; state: AmountState };

/** The line of an amount on the bill. Other sections use the same source with their own numbers; the text tells them apart. */
const onBill = and(eq(invoiceLine.invoiceId, libraryFine.invoiceId), eq(invoiceLine.referenceId, libraryFine.fineId), eq(invoiceLine.source, "extra_charge"), sql`${invoiceLine.description} LIKE '%library%'`);

/**
 * Every late, lost and damaged amount, the newest first, and whether it was paid with the fees.
 * Most amounts go into an instalment that is open; those count as paid when the whole bill is.
 */
export async function listAmounts(): Promise<AmountRow[]> {
  const rows = await db
    .select({
      fineId: libraryFine.fineId, userId: libraryMember.userId, name: memberNameSql, title: book.title, accessionNo: bookCopy.accessionNo,
      reason: libraryFine.reason, daysLate: libraryFine.daysLate, amount: libraryFine.amount, createdAt: libraryFine.createdAt, why: libraryFine.waiveReason, status: libraryFine.status,
      billStatus: invoice.status, toPay: feeInstallment.amount, paid: feeInstallment.paidAmount,
    })
    .from(libraryFine)
    .innerJoin(bookIssue, eq(bookIssue.issueId, libraryFine.issueId))
    .innerJoin(libraryMember, eq(libraryMember.memberId, bookIssue.memberId))
    .innerJoin(bookCopy, eq(bookCopy.copyId, bookIssue.copyId))
    .innerJoin(book, eq(book.bookId, bookCopy.bookId))
    .leftJoin(invoice, eq(invoice.invoiceId, libraryFine.invoiceId))
    .leftJoin(invoiceLine, and(onBill, eq(invoiceLine.isActive, 1)))
    .leftJoin(feeCharge, eq(feeCharge.lineId, invoiceLine.lineId))
    .leftJoin(feeInstallment, eq(feeInstallment.installmentId, feeCharge.installmentId))
    .orderBy(desc(libraryFine.fineId));
  const seen = new Set<number>();
  return rows
    .filter((r) => !seen.has(r.fineId) && seen.add(r.fineId))
    .map(({ status, billStatus, toPay, paid, amount, ...r }) => ({
      ...r,
      amount: Number(amount),
      state: status === "waived" ? "off" : status === "pending" ? "open" : (toPay === null ? billStatus === "paid" : Number(paid) >= Number(toPay)) ? "paid" : "fees",
    }));
}

/**
 * The Principal takes an amount off the student's fees again. What was paid for it counts
 * for the other fees; what is then paid too much waits in Refunds for somebody else.
 * Returns the message to show.
 */
export async function takeOffFees(p: { fineId: number; reason: string; actorUserId: number; username: string }): Promise<string> {
  const reason = p.reason.trim();
  if (reason.length < 3) throw new LibraryError("Write the reason.");
  const saved = await withTransaction(async (tx) => {
    const [fine] = await tx.select().from(libraryFine).where(eq(libraryFine.fineId, p.fineId)).limit(1).for("update");
    if (!fine) throw new LibraryError("This amount was not found.");
    if (fine.status !== "invoiced") throw new LibraryError(fine.status === "waived" ? "This amount is taken off already." : "This amount is not on the fees.");
    // Before anything of the bill is read: a payment being saved now is then seen.
    await tx.execute(sql`SELECT invoice_id FROM invoice WHERE invoice_id = ${fine.invoiceId} FOR UPDATE`);
    const [line] = await tx
      .select({ lineId: invoiceLine.lineId, isActive: invoiceLine.isActive })
      .from(libraryFine)
      .innerJoin(invoiceLine, onBill)
      .where(eq(libraryFine.fineId, p.fineId))
      .orderBy(desc(invoiceLine.isActive), desc(invoiceLine.lineId))
      .limit(1);
    if (!line) throw new LibraryError("This amount was not found on the student's bill.");
    const off = await takeFineOffTx({ lineId: line.lineId, reason, actorUserId: p.actorUserId }, tx);
    let refundAsked = false;
    if (off.overPaise > 0) {
      try {
        await askRefund({ enrollmentId: off.enrollmentId, kind: "excess", amountPaise: off.overPaise, reason: "Library amount taken off", actorUserId: p.actorUserId }, tx);
        refundAsked = true;
      } catch (e) {
        // It comes off all the same; the office asks for the money by hand.
        if (!(e instanceof RefundError)) throw e;
      }
    }
    await tx.update(libraryFine).set({ status: "waived", waivedBy: p.actorUserId, waiveReason: reason.slice(0, 255), updatedAt: utcNowSql() }).where(eq(libraryFine.fineId, p.fineId));
    await recordAudit(
      { userId: p.actorUserId, action: "library.fine.unbill", entityName: "library_fine", entityId: p.fineId, oldValue: { status: "invoiced", amount: fine.amount }, newValue: { status: "waived", reason } },
      tx,
    );
    return { ...off, refundAsked, amount: Number(fine.amount) };
  });

  await tellTakenOff({ enrollmentId: saved.enrollmentId, what: "Library amount", amount: saved.amount, reason, actorUserId: p.actorUserId, username: p.username });
  const said = ["The amount is off the student's fees."];
  const [used, over] = [(saved.paidPaise - saved.overPaise) / 100, saved.overPaise / 100];
  if (used > 0) said.push(`${rupees(used)} already paid now counts for the other fees.`);
  if (over > 0) said.push(saved.refundAsked ? `${rupees(over)} was paid too much and waits in Refunds, for somebody else to approve.` : `${rupees(over)} was paid too much. Ask for it in Refunds.`);
  const tickets = (await recheckHallTicketsAfterPayment({ enrollmentId: saved.enrollmentId, actorUserId: p.actorUserId })).filter((t) => t.released).map((t) => t.examName);
  if (tickets.length > 0) said.push(`Hall ticket issued: ${[...new Set(tickets)].join(", ")}.`);
  return said.join(" ");
}

// ---- Reserved books ----------------------------------------------------------------------

/** Reserved books that can be handed out: kept at the desk, or a copy is on the shelf for the first in the queue. */
async function listReservedNow(today: string) {
  const rows = await listReservations({ statuses: ["pending", "ready"] });
  const firsts = rows.filter((r) => r.status === "pending" && r.queuePosition === 1);
  const free =
    firsts.length > 0
      ? await db
          .select({ bookId: bookCopy.bookId })
          .from(bookCopy)
          .where(and(inArray(bookCopy.bookId, firsts.map((r) => r.bookId)), eq(bookCopy.status, "available"), eq(bookCopy.isReference, 0)))
      : [];
  const onShelf = new Set(free.map((x) => x.bookId));
  return rows.flatMap((r) => {
    const base = { reservationId: r.reservationId, title: r.title, userId: r.memberUserId, name: r.memberName };
    if (r.status === "ready") return (r.expiresOn ?? today) >= today ? [{ ...base, accessionNo: r.accessionNo, until: r.expiresOn }] : [];
    return r.queuePosition === 1 && onShelf.has(r.bookId) ? [{ ...base, accessionNo: null, until: null }] : [];
  });
}

/** What waits at the desk, for the bell. */
export async function countDeskWork(today: string) {
  const [out, reserved] = await Promise.all([listBooksOut(today), listReservedNow(today)]);
  return { late: out.filter((x) => x.daysLate > 0).length, left: out.filter((x) => x.left).length, reserved: reserved.length };
}

// ---- The Overview ------------------------------------------------------------------------

/** `deskUserId`: whoever works at the desk; books not collected in time go to the next in the queue first. */
export async function getLibraryHome(deskUserId: number | null) {
  const today = todayKolkataIso();
  if (deskUserId) await releaseExpiredHolds(deskUserId);
  const [stats, out, reserved, waiting, noCopies, config] = await Promise.all([
    getLibraryStats(),
    listBooksOut(today),
    listReservedNow(today),
    db.select({ n: sql<number>`COUNT(*)` }).from(bookReservation).where(eq(bookReservation.status, "pending")),
    searchCatalog({ show: "nocopies", limit: 1 }),
    getLibraryConfig(),
  ]);
  return {
    titles: stats.titles,
    copies: stats.copies,
    onShelf: stats.available,
    out: out.length,
    late: out.filter((x) => x.daysLate > 0).length,
    left: out.filter((x) => x.left).length,
    long: out.filter((x) => x.long).length,
    longMonths: config.longMonths,
    dueSoon: out.filter((x) => isDueSoon(x.dueOn, today)),
    reserved,
    // Those who can't get a copy yet.
    waiting: Number(waiting[0]?.n ?? 0) - reserved.filter((x) => !x.until).length,
    open: { count: stats.pendingFines, amount: stats.pendingFineAmount },
    noCopies: noCopies.total,
  };
}
