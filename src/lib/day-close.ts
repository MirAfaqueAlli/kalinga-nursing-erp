/**
 * Day Close: the cash book of everybody who takes fees. Owns `cash_day_close`, `cash_day_count`,
 * `cash_deposit` and `payment_bank_check`.
 *
 * A payment is in the book of whoever took it, on the day it was typed (not the date on the
 * receipt), so nothing can come into a day that was already counted. Online gateway payments and
 * moves between two years are left out. Days are closed in order; the count of the last closed
 * day is where the cash book goes on.
 */

import { alias } from "drizzle-orm/mysql-core";
import { and, asc, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import {
  cashDayClose,
  cashDayCount,
  cashDeposit,
  enrollment,
  institution,
  invoice,
  masterValue,
  payment,
  paymentBankCheck,
  receipt,
  staff,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import {
  countProblem,
  denominationTotalPaise,
  isCounterMoney,
  mostToBankPaise,
  runCashBook,
  summariseCounterDay,
  type BankFilter,
  type BookDay,
  type DayRow,
  type ModeSummary,
} from "@/lib/day-close-rules";
import { isMissingTable } from "@/lib/db-errors";
import { paiseToRupees, toPaise, toSignedPaise } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { withoutCancelled } from "@/lib/receipt-rules";
import { paymentModeLabel } from "@/lib/refund-rules";
import { isVoided } from "@/lib/void-payments";

export const DAYS_PATH = "/fees/day-close";
export const DEPOSITS_PATH = `${DAYS_PATH}/bank`;
export const BANK_CHECK_PATH = `${DAYS_PATH}/check`;
export const DAYS_VIEW = ["fees.payment.collect", "fees.dayclose.review"];
export const dayHref = (userId: number, day: string) => `${DAYS_PATH}/${userId}/${day}`;

export class DayCloseError extends Error {}

const NEEDS_79 = "Day Close works after database change 79 is run.";
type Reader = Tx | typeof db;

/** What a query gives while change 79 is not run yet. */
async function orNone<T>(query: Promise<T>, none: T): Promise<T> {
  try {
    return await query;
  } catch (e) {
    if (isMissingTable(e)) return none;
    throw e;
  }
}
const needs79 = (e: unknown): never => {
  if (isMissingTable(e)) throw new DayCloseError(NEEDS_79);
  throw e;
};
export const hasDayBook = () => orNone(db.select({ id: cashDeposit.depositId }).from(cashDeposit).limit(1).then(() => true), false);

const personName = sql<string>`COALESCE(${staff.name}, ${userAccount.username})`;
const day = (iso: string) => formatIndiaDate(iso);
const money = (paise: number) => paiseToRupees(paise).toFixed(2);

// ---- Is a day still open -------------------------------------------------------------

const lockPerson = (userId: number, tx: Tx) => tx.execute(sql`SELECT user_id FROM user_account WHERE user_id = ${userId} FOR UPDATE`);

/**
 * Whether this person closed the day. Holds the person, so a day can't be closed while a payment
 * is being saved; and reads past the snapshot of the transaction.
 */
export async function isDayClosedTx(userId: number, dayIso: string, tx: Tx): Promise<boolean> {
  await lockPerson(userId, tx);
  const [row] = await tx
    .select({ status: cashDayClose.status })
    .from(cashDayClose)
    .where(and(eq(cashDayClose.collectorUserId, userId), eq(cashDayClose.closeDate, dayIso)))
    .limit(1)
    .for("share");
  return row?.status === "closed";
}

/** Billing calls this before it writes a payment: money taken now belongs to today. */
export async function assertCounterDayOpenTx(userId: number | null | undefined, tx: Tx): Promise<void> {
  if (!userId) return;
  if (await isDayClosedTx(userId, todayCollegeIso(), tx)) {
    throw new DayCloseError("You already closed your day today, so no money can be taken. The Principal can open your day again.");
  }
}

// ---- Reading the book ------------------------------------------------------------------

/** The day a payment is in the book: when it was typed; a cancelled one goes off its own day. */
const typedAt = sql`COALESCE(IF(payment.gateway_status = 'receipt_cancelled', (SELECT o.created_at FROM payment o WHERE o.payment_id = payment.reversed_payment_id), NULL), payment.created_at)`;
const bookDay = sql<string>`DATE_FORMAT(COALESCE(CONVERT_TZ(${typedAt}, @@session.time_zone, '+05:30'), ${typedAt}), '%Y-%m-%d')`;
/** After the last day its person closed. */
const notClosed = sql`${bookDay} > COALESCE((SELECT MAX(c.close_date) FROM cash_day_close c WHERE c.collector_user_id = payment.received_by_user_id AND c.status = 'closed'), '')`;

/** Counter payments of people, those cancelled in time left out. */
async function loadBook(where: SQL | undefined, q: Reader) {
  const rows = await q
    .select({
      paymentId: payment.paymentId,
      reversedPaymentId: payment.reversedPaymentId,
      userId: payment.receivedByUserId,
      day: bookDay,
      amount: payment.amount,
      mode: payment.mode,
      gatewayStatus: payment.gatewayStatus,
      label: masterValue.label,
    })
    .from(payment)
    .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
    .where(and(sql`${payment.receivedByUserId} IS NOT NULL`, where));
  return withoutCancelled(rows)
    .filter(isCounterMoney)
    .map((r) => ({ ...r, userId: r.userId!, modeLabel: paymentModeLabel(r.mode, r.label), amountPaise: toSignedPaise(r.amount) }));
}

export type CashBook = ReturnType<typeof runCashBook> & { userId: number; lastClosed: string | null; reopened: string[] };

/** The cash book of one person, or of everybody who ever took money, from their last closed day on. */
export async function loadCashBooks(userId: number | null, q: Reader = db): Promise<CashBook[]> {
  const [rows, closes, deposits] = [
    await loadBook(and(notClosed, userId === null ? undefined : eq(payment.receivedByUserId, userId)), q),
    await q
      .select({ userId: cashDayClose.collectorUserId, day: cashDayClose.closeDate, status: cashDayClose.status, counted: cashDayClose.countedCash })
      .from(cashDayClose)
      .where(userId === null ? undefined : eq(cashDayClose.collectorUserId, userId))
      .orderBy(asc(cashDayClose.closeDate)),
    await orNone(
      q
        .select({ userId: cashDeposit.userId, day: cashDeposit.depositedOn, amount: cashDeposit.amount, afterCount: cashDeposit.afterCount })
        .from(cashDeposit)
        .where(and(isNull(cashDeposit.cancelledAt), userId === null ? undefined : eq(cashDeposit.userId, userId))),
      [],
    ),
  ];
  const people = userId === null ? [...new Set([...rows, ...closes].map((r) => r.userId))] : [userId];
  return people.map((id) => {
    const mine = closes.filter((c) => c.userId === id);
    const last = mine.filter((c) => c.status === "closed").at(-1);
    const reopened = mine.filter((c) => c.status === "reopened").map((c) => c.day);
    return {
      userId: id,
      lastClosed: last?.day ?? null,
      reopened,
      ...runCashBook({
        last: last ? { day: last.day, countedPaise: toSignedPaise(last.counted) } : null,
        rows: rows.filter((r) => r.userId === id),
        deposits: deposits.filter((d) => d.userId === id).map((d) => ({ day: d.day, amountPaise: toPaise(d.amount), afterCount: d.afterCount === 1 })),
        reopened,
      }),
    };
  });
}

async function namesOf(userIds: readonly number[]): Promise<Map<number, string>> {
  if (userIds.length === 0) return new Map();
  const rows = await db
    .select({ userId: userAccount.userId, name: personName })
    .from(userAccount)
    .leftJoin(staff, eq(staff.userId, userAccount.userId))
    .where(inArray(userAccount.userId, [...userIds]));
  return new Map(rows.map((r) => [r.userId, r.name]));
}

type Summary = { modes: ModeSummary[]; before: number; taken: number; givenBack: number; banked: number; later: number };
function readJson<T>(v: unknown): T | null {
  return v == null ? null : ((typeof v === "string" ? JSON.parse(v) : v) as T);
}
/** Older closings kept only the list of modes. */
function readSummary(v: unknown): Partial<Summary> {
  const x = readJson<Partial<Summary> | unknown[]>(v);
  return !x || Array.isArray(x) ? {} : x;
}

const openRow = (userId: number, name: string, d: BookDay, reopened: boolean): DayRow => ({
  userId,
  name,
  day: d.day,
  status: reopened ? "reopened" : "open",
  count: d.count,
  before: d.beforePaise / 100,
  taken: d.takenPaise / 100,
  givenBack: d.givenBackPaise / 100,
  banked: d.bankedPaise / 100,
  expected: d.expectedPaise / 100,
  counted: null,
  difference: null,
  reason: null,
  other: d.otherPaise / 100,
  closedBy: null,
  closedAt: null,
});

export type Holder = { userId: number; name: string; inHand: number; lastClosed: string | null };

/** Every cash day, the newest first, and the cash each person holds now. */
export async function listDays(userId: number | null): Promise<{ days: DayRow[]; holders: Holder[] }> {
  const [books, closed] = await Promise.all([
    loadCashBooks(userId),
    db
      .select({
        userId: cashDayClose.collectorUserId,
        day: cashDayClose.closeDate,
        count: cashDayClose.paymentCount,
        expected: cashDayClose.expectedCash,
        counted: cashDayClose.countedCash,
        difference: cashDayClose.variance,
        reason: cashDayClose.varianceReason,
        summary: cashDayClose.summary,
        closedBy: cashDayClose.closedBy,
        closedAt: cashDayClose.closedAt,
      })
      .from(cashDayClose)
      .where(and(eq(cashDayClose.status, "closed"), userId === null ? undefined : eq(cashDayClose.collectorUserId, userId))),
  ]);
  const names = await namesOf([...new Set([...books.map((b) => b.userId), ...closed.flatMap((c) => [c.userId, c.closedBy])])]);
  const name = (id: number) => names.get(id) ?? "–";
  const days: DayRow[] = [
    ...books.flatMap((b) => b.open.map((d) => openRow(b.userId, name(b.userId), d, b.reopened.includes(d.day)))),
    ...closed.map((c): DayRow => {
      const s = readSummary(c.summary);
      return {
        userId: c.userId,
        name: name(c.userId),
        day: c.day,
        status: "closed",
        count: c.count,
        before: s.before ?? 0,
        taken: s.taken ?? 0,
        givenBack: s.givenBack ?? 0,
        banked: s.banked ?? 0,
        expected: Number(c.expected),
        counted: Number(c.counted),
        difference: Number(c.difference),
        reason: c.reason,
        other: (s.modes ?? []).reduce((n, m) => n + (m.mode === "cash" ? 0 : m.netPaise), 0) / 100,
        closedBy: name(c.closedBy),
        closedAt: c.closedAt,
      };
    }),
  ].sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
  return {
    days,
    holders: books
      .map((b) => ({ userId: b.userId, name: name(b.userId), inHand: b.inHandPaise / 100, lastClosed: b.lastClosed }))
      .sort((a, b) => b.inHand - a.inHand || a.name.localeCompare(b.name)),
  };
}

/** Days before today that nobody closed, the oldest first. */
export async function listUnclosedDays(userId: number | null): Promise<Array<{ userId: number; name: string; date: string }>> {
  const today = todayCollegeIso();
  const books = await loadCashBooks(userId);
  const names = await namesOf(books.map((b) => b.userId));
  return books
    .flatMap((b) => b.open.filter((d) => d.day < today).map((d) => ({ userId: b.userId, name: names.get(b.userId) ?? "–", date: d.day })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

// ---- One day -----------------------------------------------------------------------------

export type DayEntry = {
  paymentId: number;
  paidOn: string;
  mode: string;
  modeLabel: string;
  number: string | null;
  amount: number;
  receiptId: number | null;
  receiptNo: string | null;
  name: string;
  cancelled: boolean;
};

export type CashDay = {
  userId: number;
  name: string;
  day: string;
  status: "open" | "reopened" | "closed";
  modes: ModeSummary[];
  count: number;
  entries: DayEntry[];
  deposits: Deposit[];
  before: number;
  taken: number;
  givenBack: number;
  banked: number;
  expected: number;
  /** Cash that came and went since: it lies in the same drawer when the day is counted late. */
  later: number;
  /** Open days before this one, the oldest. */
  olderOpen: string | null;
  /** The last closed day: the only one that can be opened again. */
  isLastClosed: boolean;
  close: { counted: number; difference: number; reason: string | null; notes: Record<string, number>; by: number; byName: string; at: string } | null;
  earlier: Array<{ countId: number; counted: number; difference: number; reason: string | null; by: string; at: string; openedBy: string; openedAt: string; why: string }>;
};

export async function getCashDay(userId: number, dayIso: string, q: Reader = db): Promise<CashDay | null> {
  const names = await namesOf([userId]);
  if (!names.has(userId)) return null;
  const [book] = await loadCashBooks(userId, q);
  const [close] = await q
    .select()
    .from(cashDayClose)
    .where(and(eq(cashDayClose.collectorUserId, userId), eq(cashDayClose.closeDate, dayIso)))
    .limit(1);
  const closed = close?.status === "closed";
  const open = book.open.find((d) => d.day === dayIso);
  if (!closed && !open) return null;

  const rows = (
    await q
      .select({
        paymentId: payment.paymentId,
        reversedPaymentId: payment.reversedPaymentId,
        gatewayStatus: payment.gatewayStatus,
        paidOn: payment.paidOn,
        amount: payment.amount,
        mode: payment.mode,
        label: masterValue.label,
        number: payment.transactionRef,
        receiptId: receipt.receiptId,
        receiptNo: receipt.receiptNo,
        name: student.name,
      })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
      .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .where(and(eq(payment.receivedByUserId, userId), sql`${bookDay} = ${dayIso}`))
      .orderBy(asc(payment.paymentId))
  )
    .filter(isCounterMoney)
    .map((r) => ({ ...r, modeLabel: paymentModeLabel(r.mode, r.label), amountPaise: toSignedPaise(r.amount) }));
  const counted = withoutCancelled(rows);
  const live = new Set(counted.map((r) => r.paymentId));
  const summary = summariseCounterDay(counted);
  const kept = readSummary(close?.summary);

  const counts = close
    ? await orNone(q.select().from(cashDayCount).where(eq(cashDayCount.closeId, close.closeId)).orderBy(asc(cashDayCount.countId)), [])
    : [];
  const who = await namesOf([...new Set([...(close ? [close.closedBy] : []), ...counts.flatMap((c) => [c.countedBy, c.reopenedBy])])]);
  const person = (id: number) => who.get(id) ?? "–";

  return {
    userId,
    name: names.get(userId)!,
    day: dayIso,
    status: close?.status ?? "open",
    modes: summary.modes,
    count: summary.paymentCount,
    entries: rows
      // The row that takes a cancelled receipt off says nothing of its own.
      .filter((r) => live.has(r.paymentId) || r.amountPaise > 0)
      .map((r) => ({
        paymentId: r.paymentId,
        paidOn: r.paidOn,
        mode: r.mode ?? "cash",
        modeLabel: r.modeLabel,
        number: r.number,
        amount: r.amountPaise / 100,
        receiptId: r.receiptId,
        receiptNo: r.receiptNo,
        name: r.name,
        cancelled: !live.has(r.paymentId),
      })),
    deposits: (await listDeposits({ person: userId, from: dayIso, to: dayIso })).filter((d) => !d.cancelledBy),
    before: closed ? (kept.before ?? 0) : open!.beforePaise / 100,
    taken: closed ? (kept.taken ?? 0) : open!.takenPaise / 100,
    givenBack: closed ? (kept.givenBack ?? 0) : open!.givenBackPaise / 100,
    banked: closed ? (kept.banked ?? 0) : open!.bankedPaise / 100,
    expected: closed ? Number(close.expectedCash) : open!.expectedPaise / 100,
    later: closed ? (kept.later ?? 0) : (book.inHandPaise - open!.expectedPaise) / 100,
    olderOpen: closed ? null : (book.open.find((d) => d.day < dayIso)?.day ?? null),
    isLastClosed: closed && book.lastClosed === dayIso,
    close: closed
      ? {
          counted: Number(close.countedCash),
          difference: Number(close.variance),
          reason: close.varianceReason,
          notes: readJson<Record<string, number>>(close.denominations) ?? {},
          by: close.closedBy,
          byName: person(close.closedBy),
          at: close.closedAt,
        }
      : null,
    earlier: counts.map((c) => ({
      countId: c.countId,
      counted: Number(c.countedCash),
      difference: Number(c.variance),
      reason: c.varianceReason,
      by: person(c.countedBy),
      at: c.countedAt,
      openedBy: person(c.reopenedBy),
      openedAt: c.reopenedAt,
      why: c.reopenReason,
    })),
  };
}

export async function getCollege() {
  const [row] = await db.select().from(institution).orderBy(asc(institution.institutionId)).limit(1);
  return row ?? null;
}

// ---- Closing and opening again -------------------------------------------------------------

/** `helps`: may do it for somebody who is away. */
export type Actor = { userId: number; helps: boolean };

const inTx = <T,>(run: (tx: Tx) => Promise<T>, externalTx?: Tx) => (externalTx ? run(externalTx) : withTransaction(run)).catch(needs79);

/**
 * Closes a day with a count of all the cash the person holds now. What came or went after that
 * day is taken off the count, so a day can also be closed late.
 */
export async function closeCashDay(
  x: { userId: number; day: string; notes: Record<string, number>; reason: string; actor: Actor },
  externalTx?: Tx,
): Promise<{ difference: number; reason: string | null; name: string }> {
  if (x.actor.userId !== x.userId && !x.actor.helps) throw new DayCloseError("You can close only your own day.");
  const counted = denominationTotalPaise(x.notes);
  if (counted.error) throw new DayCloseError(counted.error);
  const today = todayCollegeIso();
  if (!isValidIsoDate(x.day) || x.day > today) throw new DayCloseError("Open the page again.");
  const name = (await namesOf([x.userId])).get(x.userId) ?? "–";

  return inTx(async (tx) => {
    await lockPerson(x.userId, tx);
    // Fails before change 79, when an opened day could not keep its first count.
    await tx.select({ id: cashDayCount.countId }).from(cashDayCount).limit(1);
    const [existing] = await tx
      .select({ closeId: cashDayClose.closeId, status: cashDayClose.status })
      .from(cashDayClose)
      .where(and(eq(cashDayClose.collectorUserId, x.userId), eq(cashDayClose.closeDate, x.day)))
      .limit(1);
    if (existing?.status === "closed") throw new DayCloseError("This day is already closed. Load the page again.");
    const [book] = await loadCashBooks(x.userId, tx);
    const d = book.open.find((b) => b.day === x.day);
    if (!d) throw new DayCloseError("Nothing was taken on this day, so there is nothing to close.");
    if (book.open[0].day !== x.day) throw new DayCloseError(`Close ${day(book.open[0].day)} first.`);

    const problem = countProblem({ shouldBePaise: book.inHandPaise, countedPaise: counted.totalPaise, reason: x.reason });
    if (problem) throw new DayCloseError(problem);
    const overPaise = counted.totalPaise - book.inHandPaise;
    const reason = overPaise === 0 ? null : x.reason.trim().slice(0, 255);
    const { modes } = summariseCounterDay((await loadBook(and(eq(payment.receivedByUserId, x.userId), sql`${bookDay} = ${x.day}`), tx)));
    const summary: Summary = {
      modes,
      before: d.beforePaise / 100,
      taken: d.takenPaise / 100,
      givenBack: d.givenBackPaise / 100,
      banked: d.bankedPaise / 100,
      later: (book.inHandPaise - d.expectedPaise) / 100,
    };
    const values = {
      status: "closed" as const,
      summary,
      paymentCount: d.count,
      expectedCash: money(d.expectedPaise),
      countedCash: money(d.expectedPaise + overPaise),
      variance: money(overPaise),
      denominations: Object.fromEntries(Object.entries(x.notes).filter(([, n]) => n > 0)),
      varianceReason: reason,
      closedBy: x.actor.userId,
      closedAt: utcNowSql(),
    };
    let closeId = existing?.closeId;
    if (closeId) await tx.update(cashDayClose).set(values).where(eq(cashDayClose.closeId, closeId));
    else closeId = Number((await tx.insert(cashDayClose).values({ closeDate: x.day, collectorUserId: x.userId, ...values }))[0].insertId);
    await recordAudit(
      {
        userId: x.actor.userId,
        action: existing ? "fees.dayclose.reclose" : "fees.dayclose.close",
        entityName: "cash_day_close",
        entityId: closeId,
        newValue: { date: x.day, collectorUserId: x.userId, expectedCash: values.expectedCash, countedCash: values.countedCash, variance: values.variance, reason, paymentCount: d.count },
      },
      tx,
    );
    return { difference: overPaise / 100, reason, name };
  }, externalTx);
}

/** Only somebody else opens a day again, and only the last closed one. The count stays readable. */
export async function reopenCashDay(x: { userId: number; day: string; reason: string; actor: Actor }, externalTx?: Tx): Promise<void> {
  if (x.actor.userId === x.userId) throw new DayCloseError("Somebody else has to open your own day again.");
  if (!x.actor.helps) throw new DayCloseError("Only the Principal can open a day again.");
  const reason = x.reason.trim().slice(0, 255);
  if (reason.length < 5) throw new DayCloseError("Write why the day is opened again.");
  await inTx(async (tx) => {
    await lockPerson(x.userId, tx);
    const [last] = await tx
      .select()
      .from(cashDayClose)
      .where(and(eq(cashDayClose.collectorUserId, x.userId), eq(cashDayClose.status, "closed")))
      .orderBy(desc(cashDayClose.closeDate))
      .limit(1);
    if (!last || last.closeDate < x.day) throw new DayCloseError("This day is not closed. Load the page again.");
    if (last.closeDate > x.day) throw new DayCloseError(`Open ${day(last.closeDate)} again first.`);
    const now = utcNowSql();
    await tx.insert(cashDayCount).values({
      closeId: last.closeId,
      expectedCash: last.expectedCash,
      countedCash: last.countedCash,
      variance: last.variance,
      varianceReason: last.varianceReason,
      denominations: readJson(last.denominations),
      countedBy: last.closedBy,
      countedAt: last.closedAt,
      reopenedBy: x.actor.userId,
      reopenedAt: now,
      reopenReason: reason,
    });
    await tx
      .update(cashDayClose)
      .set({ status: "reopened", reopenedBy: x.actor.userId, reopenedAt: now, reopenReason: reason })
      .where(eq(cashDayClose.closeId, last.closeId));
    // The next count of the day will be without this money.
    await tx
      .update(cashDeposit)
      .set({ afterCount: 0 })
      .where(and(eq(cashDeposit.userId, x.userId), eq(cashDeposit.depositedOn, x.day), eq(cashDeposit.afterCount, 1)));
    await recordAudit(
      {
        userId: x.actor.userId,
        action: "fees.dayclose.reopen",
        entityName: "cash_day_close",
        entityId: last.closeId,
        oldValue: { status: "closed", expectedCash: last.expectedCash, countedCash: last.countedCash, variance: last.variance, reason: last.varianceReason },
        newValue: { status: "reopened", reason },
      },
      tx,
    );
  }, externalTx);
}

// ---- Cash put in the bank --------------------------------------------------------------------

export type Deposit = {
  depositId: number;
  userId: number;
  name: string;
  amount: number;
  day: string;
  slipNo: string;
  afterCount: boolean;
  enteredBy: string;
  enteredById: number;
  /** UTC */
  enteredAt: string;
  cancelledBy: string | null;
  cancelReason: string | null;
  /** Not yet part of a count, so it can still be taken back. */
  free: boolean;
};

export async function listDeposits(f: { person: number | null; from: string; to: string }): Promise<Deposit[]> {
  const by = alias(staff, "entered_staff");
  const byUser = alias(userAccount, "entered_user");
  const off = alias(staff, "cancelled_staff");
  const offUser = alias(userAccount, "cancelled_user");
  const rows = await orNone(
    db
      .select({
        depositId: cashDeposit.depositId,
        userId: cashDeposit.userId,
        name: personName,
        amount: cashDeposit.amount,
        day: cashDeposit.depositedOn,
        slipNo: cashDeposit.slipNo,
        afterCount: cashDeposit.afterCount,
        enteredBy: sql<string>`COALESCE(${by.name}, ${byUser.username})`,
        enteredById: cashDeposit.enteredBy,
        enteredAt: cashDeposit.enteredAt,
        cancelledBy: sql<string | null>`COALESCE(${off.name}, ${offUser.username})`,
        cancelReason: cashDeposit.cancelReason,
        lastClosed: sql<string | null>`(SELECT DATE_FORMAT(MAX(c.close_date), '%Y-%m-%d') FROM cash_day_close c WHERE c.collector_user_id = ${cashDeposit.userId} AND c.status = 'closed')`,
      })
      .from(cashDeposit)
      .innerJoin(userAccount, eq(cashDeposit.userId, userAccount.userId))
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .innerJoin(byUser, eq(cashDeposit.enteredBy, byUser.userId))
      .leftJoin(by, eq(by.userId, byUser.userId))
      .leftJoin(offUser, eq(cashDeposit.cancelledBy, offUser.userId))
      .leftJoin(off, eq(off.userId, offUser.userId))
      .where(
        and(
          f.person === null ? undefined : eq(cashDeposit.userId, f.person),
          f.from ? sql`${cashDeposit.depositedOn} >= ${f.from}` : undefined,
          f.to ? sql`${cashDeposit.depositedOn} <= ${f.to}` : undefined,
        ),
      )
      .orderBy(desc(cashDeposit.depositedOn), desc(cashDeposit.depositId)),
    [],
  );
  return rows.map(({ lastClosed, ...r }) => ({
    ...r,
    amount: Number(r.amount),
    afterCount: r.afterCount === 1,
    free: r.cancelledBy === null && isFree({ day: r.day, afterCount: r.afterCount === 1 }, lastClosed),
  }));
}

const isFree = (d: { day: string; afterCount: boolean }, lastClosed: string | null) => !lastClosed || d.day > lastClosed || (d.afterCount && d.day === lastClosed);

export async function addDeposit(
  x: { userId: number; amount: number; day: string; slipNo: string; actor: Actor },
  externalTx?: Tx,
): Promise<{ inHand: number }> {
  if (x.actor.userId !== x.userId && !x.actor.helps) throw new DayCloseError("You can enter only your own cash.");
  const today = todayCollegeIso();
  const slip = x.slipNo.trim();
  if (!isValidIsoDate(x.day)) throw new DayCloseError("Choose the day it went to the bank.");
  if (x.day > today) throw new DayCloseError("The day can't be after today.");
  if (slip.length < 2) throw new DayCloseError("Enter the number on the bank slip.");
  if (slip.length > 100) throw new DayCloseError("The slip number is too long.");
  const paise = toPaise(x.amount);
  return inTx(async (tx) => {
    await lockPerson(x.userId, tx);
    const [book] = await loadCashBooks(x.userId, tx);
    if (book.lastClosed && x.day < book.lastClosed) {
      throw new DayCloseError(`The cash was counted on ${day(book.lastClosed)}. Choose that day or a later one.`);
    }
    if (paise > book.inHandPaise) throw new DayCloseError(`Only ${rupees(Math.max(0, book.inHandPaise) / 100)} is in hand.`);
    const most = mostToBankPaise(book.steps, x.day);
    if (paise > most) throw new DayCloseError(`On ${day(x.day)} only ${rupees(most / 100)} was in hand. Check the day.`);
    const [same] = await tx
      .select({ on: cashDeposit.depositedOn })
      .from(cashDeposit)
      .where(and(eq(cashDeposit.userId, x.userId), eq(cashDeposit.slipNo, slip), isNull(cashDeposit.cancelledAt)))
      .limit(1);
    if (same) throw new DayCloseError(`This slip number is already entered for ${day(same.on)}.`);
    const [ins] = await tx.insert(cashDeposit).values({
      userId: x.userId,
      amount: money(paise),
      depositedOn: x.day,
      slipNo: slip,
      afterCount: book.lastClosed === x.day ? 1 : 0,
      enteredBy: x.actor.userId,
      enteredAt: utcNowSql(),
    });
    await recordAudit(
      { userId: x.actor.userId, action: "fees.dayclose.deposit", entityName: "cash_deposit", entityId: Number(ins.insertId), newValue: { collectorUserId: x.userId, amount: money(paise), date: x.day, slipNo: slip } },
      tx,
    );
    return { inHand: (book.inHandPaise - paise) / 100 };
  }, externalTx);
}

/** A deposit typed wrong. Once it is part of a count, that day has to be opened again first. */
export async function cancelDeposit(x: { depositId: number; reason: string; actor: Actor }, externalTx?: Tx): Promise<void> {
  const reason = x.reason.trim().slice(0, 255);
  if (reason.length < 5) throw new DayCloseError("Write what was wrong.");
  const [found] = await db.select({ userId: cashDeposit.userId }).from(cashDeposit).where(eq(cashDeposit.depositId, x.depositId)).limit(1).catch(needs79);
  if (!found) throw new DayCloseError("This entry was not found.");
  if (x.actor.userId !== found.userId && !x.actor.helps) throw new DayCloseError("You can change only your own cash.");
  await inTx(async (tx) => {
    await lockPerson(found.userId, tx);
    const [d] = await tx.select().from(cashDeposit).where(eq(cashDeposit.depositId, x.depositId)).limit(1);
    if (d.cancelledAt) throw new DayCloseError("This was already taken back.");
    const [last] = await tx
      .select({ day: cashDayClose.closeDate })
      .from(cashDayClose)
      .where(and(eq(cashDayClose.collectorUserId, found.userId), eq(cashDayClose.status, "closed")))
      .orderBy(desc(cashDayClose.closeDate))
      .limit(1);
    if (!isFree({ day: d.depositedOn, afterCount: d.afterCount === 1 }, last?.day ?? null)) {
      throw new DayCloseError(`It is already part of the count of ${day(last.day)}. The Principal can open that day again.`);
    }
    await tx.update(cashDeposit).set({ cancelledBy: x.actor.userId, cancelledAt: utcNowSql(), cancelReason: reason }).where(eq(cashDeposit.depositId, x.depositId));
    await recordAudit(
      { userId: x.actor.userId, action: "fees.dayclose.deposit_cancel", entityName: "cash_deposit", entityId: x.depositId, oldValue: { amount: d.amount, date: d.depositedOn, slipNo: d.slipNo }, newValue: { reason } },
      tx,
    );
  }, externalTx);
}

// ---- Seen in the bank --------------------------------------------------------------------------

/** Money that has to show in the bank statement: everything over the counter that is not cash. */
const inBank = () =>
  and(
    sql`${payment.amount} > 0`,
    sql`COALESCE(${payment.mode}, 'cash') NOT IN ('cash', 'credit_transfer')`,
    sql`COALESCE(${payment.gatewayStatus}, '') NOT IN ('paid_online', 'credit_transfer')`,
    sql`NOT ${isVoided()}`,
  );
const seen = sql`EXISTS (SELECT 1 FROM payment_bank_check b WHERE b.payment_id = payment.payment_id AND b.is_seen = 1)`;

function bankWhere(f: BankFilter): SQL | undefined {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  return and(
    inBank(),
    f.show === "all" ? undefined : f.show === "seen" ? seen : sql`NOT ${seen}`,
    f.mode ? eq(payment.mode, f.mode) : undefined,
    f.from ? sql`${payment.paidOn} >= ${`${f.from} 00:00:00`}` : undefined,
    f.to ? sql`${payment.paidOn} <= ${`${f.to} 23:59:59`}` : undefined,
    f.q ? or(sql`${student.name} LIKE ${like}`, sql`${payment.transactionRef} LIKE ${like}`, sql`${receipt.receiptNo} LIKE ${like}`) : undefined,
  );
}

export type BankRow = {
  paymentId: number;
  paidOn: string;
  name: string;
  receiptId: number | null;
  receiptNo: string | null;
  modeLabel: string;
  number: string | null;
  amount: number;
  seenBy: string | null;
  /** UTC */
  seenAt: string | null;
};

export async function sumBank(f: BankFilter): Promise<{ count: number; amount: number }> {
  const [row] = await orNone(
    db
      .select({ count: sql<string>`COUNT(*)`, amount: sql<string>`COALESCE(SUM(${payment.amount}), 0)` })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .where(bankWhere(f)),
    [{ count: "0", amount: "0" }],
  );
  return { count: Number(row.count), amount: Number(row.amount) };
}

/** The oldest first, as a bank statement goes. */
export async function listBank(f: BankFilter, page: { size: number; skip: number }): Promise<BankRow[]> {
  const rows = await orNone(
    db
      .select({
        paymentId: payment.paymentId,
        paidOn: payment.paidOn,
        name: student.name,
        receiptId: receipt.receiptId,
        receiptNo: receipt.receiptNo,
        mode: payment.mode,
        label: masterValue.label,
        number: payment.transactionRef,
        amount: payment.amount,
        isSeen: paymentBankCheck.isSeen,
        seenBy: personName,
        seenAt: paymentBankCheck.checkedAt,
      })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(receipt, eq(receipt.paymentId, payment.paymentId))
      .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
      .leftJoin(paymentBankCheck, eq(paymentBankCheck.paymentId, payment.paymentId))
      .leftJoin(userAccount, eq(paymentBankCheck.checkedBy, userAccount.userId))
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .where(bankWhere(f))
      .orderBy(asc(payment.paidOn), asc(payment.paymentId))
      .limit(page.size)
      .offset(page.skip),
    [],
  );
  return rows.map(({ isSeen, mode, label, ...r }) => ({
    ...r,
    modeLabel: paymentModeLabel(mode, label),
    amount: Number(r.amount),
    seenBy: isSeen === 1 ? r.seenBy : null,
    seenAt: isSeen === 1 ? r.seenAt : null,
  }));
}

export async function setSeenInBank(x: { paymentId: number; seen: boolean; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.execute(sql`SELECT payment_id FROM payment WHERE payment_id = ${x.paymentId} FOR UPDATE`);
    const [p] = await tx.select({ id: payment.paymentId }).from(payment).where(and(eq(payment.paymentId, x.paymentId), inBank())).limit(1);
    if (!p) throw new DayCloseError("This payment does not count any more. Load the page again.");
    const values = { isSeen: x.seen ? 1 : 0, checkedBy: x.actorUserId, checkedAt: utcNowSql() };
    await tx.insert(paymentBankCheck).values({ paymentId: x.paymentId, ...values }).onDuplicateKeyUpdate({ set: values });
    await recordAudit({ userId: x.actorUserId, action: "fees.dayclose.bank_check", entityName: "payment", entityId: x.paymentId, newValue: { seen: x.seen } }, tx);
  }).catch(needs79);
}
