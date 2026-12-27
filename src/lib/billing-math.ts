/**
 * Pure integer-paise money math, Indian rupees-in-words converter, sequential receipt/invoice
 * number formatters, discount allocation, late-fine calculation, and oldest-first payment
 * allocation helpers for Chunk C11 (Billing & Payments).
 */

import { paiseToRupees, toPaise } from "./fee-calc";

// ---- Indian Rupee Words Converter -------------------------------------------

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
] as const;

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
] as const;

function twoDigitsToWords(n: number): string {
  if (n <= 0) return "";
  if (n < 20) return ONES[n];
  const ten = Math.floor(n / 10);
  const rem = n % 10;
  return rem > 0 ? `${TENS[ten]} ${ONES[rem]}` : TENS[ten];
}

function integerBelowThousand(n: number): string {
  if (n <= 0) return "";
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds > 0) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(" ");
}

function indianIntegerToWords(wholeRupees: number): string {
  if (wholeRupees <= 0) return "Zero";
  let rem = Math.floor(wholeRupees);
  const parts: string[] = [];

  const crore = Math.floor(rem / 10_000_000);
  rem %= 10_000_000;
  if (crore > 0) parts.push(`${indianIntegerToWords(crore)} Crore`);

  const lakh = Math.floor(rem / 100_000);
  rem %= 100_000;
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);

  const thousand = Math.floor(rem / 1_000);
  rem %= 1_000;
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);

  if (rem > 0) parts.push(integerBelowThousand(rem));

  return parts.join(" ").trim();
}

export function amountToIndianWords(amountRupees: number): string {
  const paise = toPaise(Math.abs(amountRupees));
  if (paise === 0) return "Rupees Zero Only";
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  const rupeesText = indianIntegerToWords(whole);
  if (frac > 0) {
    return `Rupees ${rupeesText} and ${twoDigitsToWords(frac)} Paise Only`;
  }
  return `Rupees ${rupeesText} Only`;
}

// ---- Receipt & Invoice Number Formatting ------------------------------------

export function formatReceiptNumber(
  pattern: string | null | undefined,
  params: { ayLabel: string; seq: number; year?: number },
): string {
  const tpl = pattern?.trim() || "RCP-{AY}-{SEQ5}";
  const year = params.year ?? new Date().getUTCFullYear();
  const ayClean = params.ayLabel.trim() || String(year);
  const seqNum = Math.max(1, Math.floor(params.seq));

  let formatted = tpl
    .replaceAll("{AY}", ayClean)
    .replaceAll("{YEAR}", String(year))
    .replaceAll("{YY}", String(year).slice(-2))
    .replace(/\{SEQ(\d*)\}/g, (_match, digits: string) =>
      String(seqNum).padStart(digits ? Number(digits) : 5, "0"),
    );

  if (formatted === tpl && !tpl.includes("{SEQ")) {
    formatted = `${tpl}-${String(seqNum).padStart(5, "0")}`;
  }
  return formatted;
}

export function formatInvoiceNumber(
  params: { ayLabel: string; seq: number; year?: number; pattern?: string },
): string {
  return formatReceiptNumber(params.pattern ?? "INV-{AY}-{SEQ5}", {
    ayLabel: params.ayLabel,
    seq: params.seq,
    year: params.year,
  });
}

// ---- Calendar Diff Helpers --------------------------------------------------

export function diffDaysIsoUtc(laterIso: string, earlierIso: string): number {
  const m1 = laterIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  const m2 = earlierIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m1 || !m2) return 0;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.floor((t1 - t2) / 86_400_000);
}

// ---- Discount Allocation Across Installments --------------------------------

export type DiscountableInstallment = {
  installmentNo: number;
  dueDate: string;
  amountPaise: number;
  paidPaise?: number;
};

/**
 * Reduces installment targets proportionally across unpaid (`amountPaise - paidPaise`) portions
 * so:
 *   1. Already-paid amounts are NEVER eroded (`newAmountPaise >= paidPaise`).
 *   2. Exact integer-paise arithmetic preserves `sum(newAmountPaise) === max(sumGross - discount, sumPaid)`.
 */
export function allocateDiscountAcrossInstallments<T extends DiscountableInstallment>(
  installments: readonly T[],
  totalDiscountPaise: number,
): Array<T & { netAmountPaise: number; discountAppliedPaise: number }> {
  if (installments.length === 0) return [];

  const sorted = [...installments].sort((a, b) => a.installmentNo - b.installmentNo);
  const reducibleCaps = sorted.map((inst) =>
    Math.max(0, inst.amountPaise - (inst.paidPaise ?? 0)),
  );
  const totalReducible = reducibleCaps.reduce((s, c) => s + c, 0);
  const targetDiscount = Math.min(Math.max(0, Math.round(totalDiscountPaise)), totalReducible);

  if (targetDiscount === 0 || totalReducible === 0) {
    return sorted.map((inst) => ({
      ...inst,
      netAmountPaise: inst.amountPaise,
      discountAppliedPaise: 0,
    }));
  }

  // Whole rupees stay whole: nobody should owe ₹8,585.36 because of a ₹50,000 discount.
  const unit = [targetDiscount, ...reducibleCaps].every((x) => x % 100 === 0) ? 100 : 1;

  // Largest-remainder / proportional reduction across reducible installments
  const exactShares = reducibleCaps.map((cap) => (cap * targetDiscount) / totalReducible);
  const floored = exactShares.map((s, idx) => Math.min(reducibleCaps[idx], Math.floor(s / unit) * unit));
  let remaining = targetDiscount - floored.reduce((s, v) => s + v, 0);

  if (remaining > 0) {
    // Distribute residual discount starting from earliest installment with remaining capacity
    // (one unit each) so Installment #1 absorbs small rounding first (matching C10 conventions cleanly)
    const indexed = sorted.map((_, idx) => ({
      idx,
      frac: exactShares[idx] - floored[idx],
      capLeft: reducibleCaps[idx] - floored[idx],
    }));
    indexed.sort((a, b) => b.frac - a.frac || a.idx - b.idx);
    for (const most of [unit, Infinity]) {
      for (const entry of indexed) {
        const take = Math.min(most, remaining, entry.capLeft);
        if (take <= 0) continue;
        floored[entry.idx] += take;
        entry.capLeft -= take;
        remaining -= take;
      }
    }
  }

  return sorted.map((inst, idx) => ({
    ...inst,
    netAmountPaise: inst.amountPaise - floored[idx],
    discountAppliedPaise: floored[idx],
  }));
}

// ---- Oldest-First Payment Allocation & Status Computation -------------------

export type InstallmentStatus = "due" | "partial" | "paid" | "overdue" | "waived";

export type AllocatableInstallment = {
  installmentId: number;
  installmentNo: number;
  dueDate: string;
  amountPaise: number;
  paidPaise: number;
  status: InstallmentStatus;
};

export type InstallmentAllocationPart = {
  installmentId: number;
  installmentNo: number;
  appliedPaise: number;
  previousPaidPaise: number;
  newPaidPaise: number;
  previousStatus: InstallmentStatus;
  newStatus: InstallmentStatus;
};

export function deriveInstallmentStatus(params: {
  amountPaise: number;
  paidPaise: number;
  dueDate: string;
  asOfDateIso: string;
  currentStatus?: InstallmentStatus;
}): InstallmentStatus {
  if (params.currentStatus === "waived") return "waived";
  if (params.paidPaise >= params.amountPaise) return "paid";
  if (params.paidPaise > 0) return "partial";
  return params.dueDate < params.asOfDateIso ? "overdue" : "due";
}

export function allocatePaymentOldestFirst(params: {
  installments: readonly AllocatableInstallment[];
  paymentPaise: number;
  asOfDateIso: string;
  preferredInstallmentId?: number | null;
}): {
  allocations: InstallmentAllocationPart[];
  allocatedPaise: number;
  unallocatedPaise: number;
} {
  let remaining = Math.max(0, Math.round(params.paymentPaise));
  if (remaining === 0) {
    return { allocations: [], allocatedPaise: 0, unallocatedPaise: 0 };
  }

  const ordered = [...params.installments]
    .filter((i) => i.status !== "paid" && i.status !== "waived")
    .sort((a, b) => {
      if (params.preferredInstallmentId) {
        if (a.installmentId === params.preferredInstallmentId) return -1;
        if (b.installmentId === params.preferredInstallmentId) return 1;
      }
      return a.dueDate.localeCompare(b.dueDate) || a.installmentNo - b.installmentNo;
    });

  const allocations: InstallmentAllocationPart[] = [];
  let allocatedPaise = 0;

  for (const inst of ordered) {
    if (remaining <= 0) break;
    const dueOnThis = Math.max(0, inst.amountPaise - inst.paidPaise);
    if (dueOnThis <= 0) continue;

    const apply = Math.min(remaining, dueOnThis);
    const newPaidPaise = inst.paidPaise + apply;
    const newStatus = deriveInstallmentStatus({
      amountPaise: inst.amountPaise,
      paidPaise: newPaidPaise,
      dueDate: inst.dueDate,
      asOfDateIso: params.asOfDateIso,
    });

    allocations.push({
      installmentId: inst.installmentId,
      installmentNo: inst.installmentNo,
      appliedPaise: apply,
      previousPaidPaise: inst.paidPaise,
      newPaidPaise,
      previousStatus: inst.status,
      newStatus,
    });
    remaining -= apply;
    allocatedPaise += apply;
  }

  return {
    allocations,
    allocatedPaise,
    unallocatedPaise: remaining,
  };
}

// ---- Late Fee Fine Calculation ----------------------------------------------

export type LateFeeRuleInput = {
  ruleId: number;
  headId: number | null;
  afterDays: number;
  finePerDayRupees: number;
  maxFineRupees: number;
  isActive: boolean;
  /** Days before this one are never fined, so a new rule doesn't fine old dues all at once. */
  fromIso?: string | null;
};

export type ComputedLateFine = {
  totalFinePaise: number;
  totalFineRupees: number;
  breakdown: Array<{
    installmentNo: number;
    dueDate: string;
    overdueDays: number;
    chargeableDays: number;
    finePaise: number;
    ruleId: number;
  }>;
};

/**
 * Computes late fines on currently unpaid overdue installments using active LATE_FEE_RULE entries.
 *
 * Fines are tracked per installment: `billedFinePaise` is the gross fine already posted to the
 * invoice for that installment (including any part later waived). The result is the fine still
 * to post as of `asOfDateIso`: `min(cap, chargeableDays × perDay) − alreadyCounted`, where
 * `alreadyCounted = max(billedFinePaise, waivedFinePaise)`. Running it again on the same day
 * therefore adds nothing, and a waived fine is never charged again (only days after the waiver
 * can add a new fine, up to the cap).
 *
 * Global rules (`headId === null`) apply once per overdue installment; to avoid double-charging,
 * the matching active rule with the highest daily rate is used.
 */
export function calculateApplicableLateFine(params: {
  installments: ReadonlyArray<{
    installmentNo: number;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
    waivedFinePaise?: number;
    billedFinePaise?: number;
    status: InstallmentStatus;
  }>;
  rules: readonly LateFeeRuleInput[];
  invoiceHeadIds?: readonly (number | null)[];
  asOfDateIso: string;
}): ComputedLateFine {
  const activeRules = params.rules.filter((r) => r.isActive);
  if (activeRules.length === 0) {
    return { totalFinePaise: 0, totalFineRupees: 0, breakdown: [] };
  }

  const headSet = new Set(
    (params.invoiceHeadIds ?? []).filter((h): h is number => typeof h === "number" && h > 0),
  );
  const matchingRules = activeRules.filter(
    (r) => r.headId === null || headSet.has(r.headId),
  );
  if (matchingRules.length === 0) {
    return { totalFinePaise: 0, totalFineRupees: 0, breakdown: [] };
  }

  const primaryRule = [...matchingRules].sort(
    (a, b) => toPaise(b.finePerDayRupees) - toPaise(a.finePerDayRupees),
  )[0];

  const breakdown: ComputedLateFine["breakdown"] = [];
  let rawFinePaise = 0;

  for (const inst of params.installments) {
    if (inst.status === "paid" || inst.status === "waived") continue;
    if (inst.amountPaise <= inst.paidPaise) continue;

    const overdueDays = diffDaysIsoUtc(params.asOfDateIso, inst.dueDate);
    if (overdueDays <= primaryRule.afterDays) continue;

    const sinceRule = primaryRule.fromIso ? diffDaysIsoUtc(params.asOfDateIso, primaryRule.fromIso) : Infinity;
    const chargeableDays = Math.min(overdueDays - primaryRule.afterDays, sinceRule);
    if (chargeableDays <= 0) continue;
    const perDayPaise = toPaise(primaryRule.finePerDayRupees);
    const maxFinePaise = toPaise(primaryRule.maxFineRupees);
    const uncapped = chargeableDays * perDayPaise;
    const capped = maxFinePaise > 0 ? Math.min(uncapped, maxFinePaise) : uncapped;
    const alreadyCounted = Math.max(inst.billedFinePaise ?? 0, inst.waivedFinePaise ?? 0);
    const afterWaived = Math.max(0, capped - alreadyCounted);

    if (afterWaived > 0) {
      rawFinePaise += afterWaived;
      breakdown.push({
        installmentNo: inst.installmentNo,
        dueDate: inst.dueDate,
        overdueDays,
        chargeableDays,
        finePaise: afterWaived,
        ruleId: primaryRule.ruleId,
      });
    }
  }

  return {
    totalFinePaise: rawFinePaise,
    totalFineRupees: paiseToRupees(rawFinePaise),
    breakdown,
  };
}

/**
 * How much late fine can be waived per installment: the fine posted and not yet waived, but
 * never more than the installment's unpaid balance (a fine already collected is refunded, not
 * waived).
 */
export function planLateFineWaiver(
  installments: ReadonlyArray<{
    installmentId: number;
    amountPaise: number;
    paidPaise: number;
    billedFinePaise: number;
    waivedFinePaise: number;
    status: InstallmentStatus;
  }>,
): { totalPaise: number; items: Array<{ installmentId: number; waivePaise: number }> } {
  const items: Array<{ installmentId: number; waivePaise: number }> = [];
  let totalPaise = 0;
  for (const inst of installments) {
    if (inst.status === "waived") continue;
    const outstandingFine = Math.max(0, inst.billedFinePaise - inst.waivedFinePaise);
    const unpaid = Math.max(0, inst.amountPaise - inst.paidPaise);
    const waivePaise = Math.min(outstandingFine, unpaid);
    if (waivePaise > 0) {
      items.push({ installmentId: inst.installmentId, waivePaise });
      totalPaise += waivePaise;
    }
  }
  return { totalPaise, items };
}


// ---- Plan Regeneration Reconciliation & Refund Deallocation -----------------

export type ReconciledInstallment = {
  installmentNo: number;
  dueDate: string;
  amountPaise: number;
  paidPaise: number;
  status: InstallmentStatus;
};

/**
 * Reconciles a target installment schedule (`targetSlots`, already net of discounts & extra
 * charges) against existing `paidPaise` per installment number so already-paid receipts are
 * never invalidated while `sum(amountPaise)` matches `netPayablePaise` (unless historical paid
 * already exceeds `netPayablePaise`).
 */
export function reconcileInstallmentSchedule(params: {
  targetSlots: ReadonlyArray<{ installmentNo: number; dueDate: string; amountPaise: number }>;
  existingByNo: ReadonlyMap<
    number,
    { dueDate: string; paidPaise: number; status: InstallmentStatus }
  >;
  asOfDateIso: string;
}): ReconciledInstallment[] {
  const sortedTargets = [...params.targetSlots].sort(
    (a, b) => a.installmentNo - b.installmentNo,
  );
  const maxExistingNo = Math.max(0, ...params.existingByNo.keys());
  const maxTargetNo = sortedTargets.length > 0 ? sortedTargets[sortedTargets.length - 1].installmentNo : 0;
  const maxNo = Math.max(maxExistingNo, maxTargetNo);

  const preliminary: Array<{
    installmentNo: number;
    dueDate: string;
    targetPaise: number;
    paidPaise: number;
  }> = [];

  for (let no = 1; no <= maxNo; no++) {
    const tgt = sortedTargets.find((t) => t.installmentNo === no);
    const ex = params.existingByNo.get(no);
    if (!tgt && (!ex || ex.paidPaise <= 0)) {
      continue;
    }
    preliminary.push({
      installmentNo: no,
      dueDate: tgt?.dueDate ?? ex!.dueDate,
      targetPaise: tgt?.amountPaise ?? 0,
      paidPaise: ex?.paidPaise ?? 0,
    });
  }

  let excessPaidAcrossLocked = 0;
  const reducibleUnpaid: Array<{
    installmentNo: number;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
  }> = [];

  for (const row of preliminary) {
    if (row.paidPaise > row.targetPaise) {
      excessPaidAcrossLocked += row.paidPaise - row.targetPaise;
    } else if (row.targetPaise > row.paidPaise) {
      reducibleUnpaid.push({
        installmentNo: row.installmentNo,
        dueDate: row.dueDate,
        amountPaise: row.targetPaise,
        paidPaise: row.paidPaise,
      });
    }
  }

  const reducedMap = new Map<number, number>();
  if (excessPaidAcrossLocked > 0 && reducibleUnpaid.length > 0) {
    const reduced = allocateDiscountAcrossInstallments(
      reducibleUnpaid,
      excessPaidAcrossLocked,
    );
    for (const r of reduced) {
      reducedMap.set(r.installmentNo, r.netAmountPaise);
    }
  }

  return preliminary.map((row) => {
    const rawAmountPaise =
      row.paidPaise > row.targetPaise
        ? row.paidPaise
        : (reducedMap.get(row.installmentNo) ?? row.targetPaise);
    const status = deriveInstallmentStatus({
      amountPaise: rawAmountPaise,
      paidPaise: row.paidPaise,
      dueDate: row.dueDate,
      asOfDateIso: params.asOfDateIso,
    });
    return {
      installmentNo: row.installmentNo,
      dueDate: row.dueDate,
      amountPaise: rawAmountPaise,
      paidPaise: row.paidPaise,
      status,
    };
  });
}

/**
 * Reverses `refundPaise` out of installments (latest paid installment first, prioritizing
 * `preferredInstallmentId` if present) when a refund is processed.
 */
export function deallocateRefundFromInstallments(params: {
  installments: readonly AllocatableInstallment[];
  refundPaise: number;
  asOfDateIso: string;
  preferredInstallmentId?: number | null;
  /** The latest last date first, the other way round than payments come in. */
  latestDateFirst?: boolean;
}): Array<{
  installmentId: number;
  installmentNo: number;
  reversedPaise: number;
  newPaidPaise: number;
  newStatus: InstallmentStatus;
}> {
  let remaining = Math.max(0, Math.round(params.refundPaise));
  if (remaining === 0) return [];

  const paidOrdered = [...params.installments]
    .filter((i) => i.paidPaise > 0)
    .sort((a, b) => {
      if (params.preferredInstallmentId) {
        if (a.installmentId === params.preferredInstallmentId) return -1;
        if (b.installmentId === params.preferredInstallmentId) return 1;
      }
      const byDate = b.dueDate.localeCompare(a.dueDate);
      const byNo = b.installmentNo - a.installmentNo;
      return params.latestDateFirst ? byDate || byNo : byNo || byDate;
    });

  const changes: Array<{
    installmentId: number;
    installmentNo: number;
    reversedPaise: number;
    newPaidPaise: number;
    newStatus: InstallmentStatus;
  }> = [];

  for (const inst of paidOrdered) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, inst.paidPaise);
    const newPaidPaise = inst.paidPaise - take;
    const newStatus = deriveInstallmentStatus({
      amountPaise: inst.amountPaise,
      paidPaise: newPaidPaise,
      dueDate: inst.dueDate,
      asOfDateIso: params.asOfDateIso,
    });
    changes.push({
      installmentId: inst.installmentId,
      installmentNo: inst.installmentNo,
      reversedPaise: take,
      newPaidPaise,
      newStatus,
    });
    remaining -= take;
  }

  return changes;
}
