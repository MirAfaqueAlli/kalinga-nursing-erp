/** What the fee reports read (no writes). */
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";

import type { BandItem } from "@/components/sky/kit";
import { db } from "@/db";
import { academicYear, batch, enrollment, feeHead, invoice, invoiceLine, masterValue, payment, paymentHead, programme } from "@/db/schema";
import { yearLabel } from "@/lib/counter-rules";
import { listDays, listDeposits } from "@/lib/day-close";
import { isMissingTable } from "@/lib/db-errors";
import { addDaysIsoUtc, toSignedPaise } from "@/lib/fee-calc";
import { chargedPerBucket, splitByWeights } from "@/lib/fee-report-rules";
import { todayCollegeIso } from "@/lib/fees";
import { buildCashPart, buildMoneyReport, type CashPart, type MoneyFilter, type MoneyReport, type YearBatch, type YearFilter } from "@/lib/money-report-rules";
import { paymentModeLabel } from "@/lib/refund-rules";

export const REPORTS_VIEW = ["fees.report.view", "fees.billing.view"];
export const MONEY_PATH = "/fees/reports";
export const YEAR_PATH = "/fees/reports/year";

export const reportTabs = (active: "money" | "year"): BandItem[] => [
  { label: "Money received", value: null, href: MONEY_PATH, active: active === "money" },
  { label: "Fees of the year", value: null, href: YEAR_PATH, active: active === "year" },
];

/** The splits of these payments, null while change 80 is not run. */
async function savedParts(paymentIds: number[]) {
  try {
    const rows = await db.select().from(paymentHead).where(inArray(paymentHead.paymentId, paymentIds.length > 0 ? paymentIds : [0]));
    const out = new Map<number, Array<{ bucket: string; paise: number }>>();
    for (const r of rows) out.set(r.paymentId, [...(out.get(r.paymentId) ?? []), { bucket: r.bucket, paise: toSignedPaise(r.amount) }]);
    return out;
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

/** `kept`: false while old months can still change, because change 80 is not run. */
export async function getMoneyReport(f: MoneyFilter): Promise<MoneyReport & { kept: boolean }> {
  const [pays, heads] = await Promise.all([
    db
      .select({
        paymentId: payment.paymentId,
        reversedPaymentId: payment.reversedPaymentId,
        gatewayStatus: payment.gatewayStatus,
        invoiceId: payment.invoiceId,
        amount: payment.amount,
        mode: payment.mode,
        label: masterValue.label,
        paidOn: payment.paidOn,
        programmeName: programme.name,
        yearNo: enrollment.yearNo,
      })
      .from(payment)
      .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(masterValue, eq(payment.modeId, masterValue.valueId))
      .where(
        and(
          gte(payment.paidOn, `${f.from} 00:00:00`),
          lt(payment.paidOn, `${addDaysIsoUtc(f.to, 1)} 00:00:00`),
          f.course ? eq(batch.programmeId, f.course) : undefined,
          f.year ? eq(enrollment.yearNo, f.year) : undefined,
        ),
      ),
    db.select({ headId: feeHead.headId, name: feeHead.name, back: feeHead.isRefundable }).from(feeHead),
  ]);
  const saved = await savedParts(pays.map((p) => p.paymentId));
  const bills = [...new Set(pays.flatMap((p) => (saved?.has(p.paymentId) ? [] : [p.invoiceId])))];
  const lines =
    bills.length > 0
      ? await db
          .select({ invoiceId: invoiceLine.invoiceId, headId: invoiceLine.headId, source: invoiceLine.source, amount: invoiceLine.amount })
          .from(invoiceLine)
          .where(and(inArray(invoiceLine.invoiceId, bills), eq(invoiceLine.isActive, 1)))
      : [];
  const charged = new Map(bills.map((b) => [b, chargedPerBucket(lines.flatMap((l) => (l.invoiceId === b ? [{ ...l, amountPaise: toSignedPaise(l.amount) }] : [])))]));
  const rows = pays.map((p) => {
    const amountPaise = toSignedPaise(p.amount);
    return {
      ...p,
      amountPaise,
      day: p.paidOn.slice(0, 10),
      modeLabel: paymentModeLabel(p.mode, p.label),
      parts: saved?.get(p.paymentId) ?? splitByWeights(amountPaise, charged.get(p.invoiceId)!),
    };
  });
  const report = buildMoneyReport(rows, heads.map((h) => ({ headId: h.headId, name: h.name, isDeposit: h.back === 1 })), f);
  return { ...report, kept: saved !== null };
}

/** The cash of everybody. A course has no cash of its own, so with one chosen there is none. */
export async function getCashPart(f: MoneyFilter): Promise<CashPart | null> {
  if (f.course || f.year) return null;
  const [{ days, holders }, deposits] = await Promise.all([listDays(null), listDeposits({ person: null, from: f.from, to: f.to })]);
  const today = todayCollegeIso();
  const part = buildCashPart({ days, holders, deposits: deposits.filter((d) => !d.cancelledBy), from: f.from, to: f.to, today });
  // What is in hand today says nothing about an old period without any cash.
  const moved = part.people.some((p) => p.taken || p.givenBack || p.banked || p.difference);
  return moved || (f.to === today && part.people.length > 0) ? part : null;
}

export async function listReportChoices() {
  const [courses, sessions] = await Promise.all([
    db.select({ programmeId: programme.programmeId, name: programme.name, years: programme.durationYears }).from(programme).orderBy(asc(programme.name)),
    db
      .select({ ayId: academicYear.ayId, label: academicYear.label, startDate: academicYear.startDate, endDate: academicYear.endDate, isCurrent: academicYear.isCurrent })
      .from(academicYear)
      .orderBy(asc(academicYear.startDate)),
  ]);
  return { courses, sessions: sessions.reverse() };
}

/** "GNM, 2nd year", or null when the report is of everybody. */
export function onlyText(f: Pick<MoneyFilter, "course" | "year">, courses: ReadonlyArray<{ programmeId: number; name: string }>): string | null {
  const parts = [courses.find((c) => c.programmeId === f.course)?.name, f.year ? yearLabel(f.year) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/** The names of what the year report shows. */
export function yearPlace(
  f: YearFilter,
  sessions: ReadonlyArray<{ ayId: number; label: string }>,
  courses: ReadonlyArray<{ programmeId: number; name: string }>,
  batches: readonly YearBatch[],
): { session: string; only: string | null } {
  const batch = f.batch ? batches[0] : undefined;
  return {
    session: sessions.find((s) => s.ayId === f.ay)?.label ?? "",
    only: batch ? `${batch.name}, ${batch.programmeName}` : (courses.find((c) => c.programmeId === f.course)?.name ?? null),
  };
}
