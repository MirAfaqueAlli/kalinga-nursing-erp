/**
 * Pure integer-paise fee calculation, applicability filtering, remainder spreading,
 * and installment due-date scheduling shared between C10 (Fee Setup) and C11 (Billing).
 */

export type FeeAppliesTo = "all" | "hostellers" | "day_scholars";

export type FeeStructureItemInput = {
  itemId: number;
  headId: number;
  headName: string;
  appliesTo: FeeAppliesTo;
  isRefundable: boolean;
  amount: number;
  isOneTime: boolean;
  isActive?: boolean;
};

export type PaymentPlanInput = {
  planId: number;
  name: string;
  monthsPerInstallment: number;
  installmentsPerYear: number;
};

export type FirstDueRuleMode = "admission_plus_days" | "academic_year_start";

export type FirstDueRule = {
  mode: FirstDueRuleMode;
  offsetDays: number;
};

export type FeeCalculationLine = {
  itemId: number;
  headId: number;
  headName: string;
  appliesTo: FeeAppliesTo;
  isRefundable: boolean;
  isOneTime: boolean;
  amountPaise: number;
  amount: number;
};

export type CalculatedInstallmentLine = {
  headId: number;
  headName: string;
  appliesTo: FeeAppliesTo;
  isRefundable: boolean;
  isOneTime: boolean;
  amountPaise: number;
  amount: number;
};

export type CalculatedInstallment = {
  installmentNo: number;
  dueDate: string; // YYYY-MM-DD
  amountPaise: number;
  amount: number;
  lines: CalculatedInstallmentLine[];
};

export type FeeBreakdownSummary = {
  lines: FeeCalculationLine[];
  totalPaise: number;
  total: number;
  recurringTotalPaise: number;
  recurringTotal: number;
  oneTimeTotalPaise: number;
  oneTimeTotal: number;
  installments: CalculatedInstallment[];
};

export function toPaise(amount: number | string | null | undefined): number {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

/**
 * Like `toPaise` but keeps the sign. Use it when summing stored rows that can be negative:
 * invoice lines (fine waivers, deposit releases, adjustments) and payments (refund reversals).
 * `toPaise` turns negatives into 0, which is right for user input but silently drops these rows.
 */
export function toSignedPaise(amount: number | string | null | undefined): number {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Number((Math.round(paise) / 100).toFixed(2));
}

export function formatInrAmount(amount: number): string {
  const val = Number.isFinite(amount) ? amount : 0;
  return `₹ ${val.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeFirstDueRule(raw: unknown): FirstDueRule {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const mode: FirstDueRuleMode =
      obj.mode === "academic_year_start"
        ? "academic_year_start"
        : "admission_plus_days";
    const offsetRaw = Number(obj.offsetDays ?? 15);
    const offsetDays = Number.isFinite(offsetRaw)
      ? Math.max(0, Math.min(365, Math.round(offsetRaw)))
      : 15;
    return { mode, offsetDays };
  }
  if (typeof raw === "string") {
    const s = raw.trim().toLowerCase();
    const match = s.match(/(\d+)/);
    const offsetDays = match ? Math.max(0, Math.min(365, Number(match[1]))) : 15;
    if (s.includes("academic") || s.includes("ay")) {
      return { mode: "academic_year_start", offsetDays };
    }
    return { mode: "admission_plus_days", offsetDays };
  }
  return { mode: "admission_plus_days", offsetDays: 15 };
}

export function addDaysIsoUtc(isoDate: string, days: number): string {
  const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dt = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  dt.setUTCDate(dt.getUTCDate() + Math.trunc(days));
  return dt.toISOString().slice(0, 10);
}

function daysInUtcMonth(year: number, zeroBasedMonth: number): number {
  return new Date(Date.UTC(year, zeroBasedMonth + 1, 0)).getUTCDate();
}

function addMonthsWithDayUtc(
  baseIso: string,
  monthsToAdd: number,
  targetDayOfMonth: number,
): string {
  const match = baseIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const y0 = match ? Number(match[1]) : new Date().getUTCFullYear();
  const m0 = match ? Number(match[2]) - 1 : new Date().getUTCMonth();

  const totalMonths = y0 * 12 + m0 + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12;
  const maxDay = daysInUtcMonth(targetYear, targetMonth);
  const safeDay = Math.max(1, Math.min(Math.round(targetDayOfMonth), maxDay));

  const mm = String(targetMonth + 1).padStart(2, "0");
  const dd = String(safeDay).padStart(2, "0");
  return `${targetYear}-${mm}-${dd}`;
}

/**
 * The last date of every instalment: the first from `first_due_rule`, the next ones on
 * `due_day_of_month`, as far apart as the plan says. No date goes past the end of the
 * academic year: a student who joins late gets the same number of instalments, closer together.
 */
export function computeInstallmentDueDates(params: {
  /** The day the student gets the bill. */
  startDate: string;
  academicYearStartDate?: string | null;
  academicYearEndDate?: string | null;
  firstDueRule: FirstDueRule;
  dueDayOfMonth: number;
  monthsPerInstallment: number;
  installmentsPerYear: number;
}): string[] {
  const count = Math.max(1, Math.round(params.installmentsPerYear));
  const stepMonths = Math.max(1, Math.round(params.monthsPerInstallment));
  const dueDay = Number.isFinite(params.dueDayOfMonth)
    ? Math.max(1, Math.min(31, Math.round(params.dueDayOfMonth)))
    : 10;

  let firstDue = addDaysIsoUtc(params.startDate, params.firstDueRule.offsetDays);
  if (params.firstDueRule.mode === "academic_year_start" && params.academicYearStartDate) {
    const ofYear = addDaysIsoUtc(params.academicYearStartDate, params.firstDueRule.offsetDays);
    // Whoever gets the bill after that day has the same number of days, not an overdue bill.
    if (ofYear >= params.startDate) firstDue = ofYear;
  }
  const end = params.academicYearEndDate && params.academicYearEndDate > params.startDate ? params.academicYearEndDate : null;
  if (end && firstDue > end) firstDue = end;

  for (let step = stepMonths; step >= 1; step--) {
    const dates = [firstDue];
    for (let i = 1; i < count; i++) dates.push(addMonthsWithDayUtc(firstDue, i * step, dueDay));
    if (!end || dates[count - 1] <= end) return dates;
  }

  // Not enough months left: spread evenly over the days that are.
  const last = end ?? firstDue;
  const days = Math.round((Date.parse(last) - Date.parse(firstDue)) / 86_400_000);
  if (days >= count - 1) return Array.from({ length: count }, (_, i) => addDaysIsoUtc(firstDue, Math.floor((days * i) / (count - 1))));
  const packed = addDaysIsoUtc(last, 1 - count);
  const from = packed > params.startDate ? packed : params.startDate;
  return Array.from({ length: count }, (_, i) => addDaysIsoUtc(from, i));
}

/**
 * Checks whether a fee head rule applies to a student given their hosteller status.
 */
export function doesFeeHeadApply(
  appliesTo: FeeAppliesTo,
  isHosteller: boolean,
): boolean {
  if (appliesTo === "all") return true;
  if (appliesTo === "hostellers") return isHosteller === true;
  if (appliesTo === "day_scholars") return isHosteller === false;
  return true;
}

/**
 * Computes applicable lines, exact total (in paise and rupees), and installment breakdown.
 * Integer remainder paise from every recurring head is spread onto Installment #1
 * so `sum(installments) === total` holds with zero paise loss.
 */
export function computeFeePlanBreakdown(params: {
  items: readonly FeeStructureItemInput[];
  isHosteller: boolean;
  plan: PaymentPlanInput;
  startDate: string;
  academicYearStartDate?: string | null;
  academicYearEndDate?: string | null;
  firstDueRule?: FirstDueRule;
  dueDayOfMonth?: number;
}): FeeBreakdownSummary {
  const firstDueRule = params.firstDueRule ?? {
    mode: "admission_plus_days",
    offsetDays: 15,
  };
  const dueDayOfMonth = params.dueDayOfMonth ?? 10;
  const n = Math.max(1, Math.round(params.plan.installmentsPerYear));

  const applicableItems = params.items.filter(
    (it) => it.isActive !== false && doesFeeHeadApply(it.appliesTo, params.isHosteller),
  );

  const lines: FeeCalculationLine[] = applicableItems.map((it) => {
    const amtPaise = toPaise(it.amount);
    return {
      itemId: it.itemId,
      headId: it.headId,
      headName: it.headName,
      appliesTo: it.appliesTo,
      isRefundable: it.isRefundable,
      isOneTime: it.isOneTime,
      amountPaise: amtPaise,
      amount: paiseToRupees(amtPaise),
    };
  });

  const dueDates = computeInstallmentDueDates({
    startDate: params.startDate,
    academicYearStartDate: params.academicYearStartDate,
    academicYearEndDate: params.academicYearEndDate,
    firstDueRule,
    dueDayOfMonth,
    monthsPerInstallment: params.plan.monthsPerInstallment,
    installmentsPerYear: n,
  });

  const installmentBuckets: CalculatedInstallment[] = dueDates.map((dueDate, idx) => ({
    installmentNo: idx + 1,
    dueDate,
    amountPaise: 0,
    amount: 0,
    lines: [],
  }));

  let recurringTotalPaise = 0;
  let oneTimeTotalPaise = 0;

  for (const line of lines) {
    if (line.amountPaise <= 0) continue;

    if (line.isOneTime) {
      oneTimeTotalPaise += line.amountPaise;
      installmentBuckets[0].lines.push({
        headId: line.headId,
        headName: line.headName,
        appliesTo: line.appliesTo,
        isRefundable: line.isRefundable,
        isOneTime: true,
        amountPaise: line.amountPaise,
        amount: paiseToRupees(line.amountPaise),
      });
    } else {
      recurringTotalPaise += line.amountPaise;
      const basePaise = Math.floor(line.amountPaise / n);
      const remainderPaise = line.amountPaise - basePaise * n;

      for (let idx = 0; idx < n; idx++) {
        const partPaise = idx === 0 ? basePaise + remainderPaise : basePaise;
        if (partPaise <= 0) continue;
        installmentBuckets[idx].lines.push({
          headId: line.headId,
          headName: line.headName,
          appliesTo: line.appliesTo,
          isRefundable: line.isRefundable,
          isOneTime: false,
          amountPaise: partPaise,
          amount: paiseToRupees(partPaise),
        });
      }
    }
  }

  for (const inst of installmentBuckets) {
    const sumPaise = inst.lines.reduce((s, l) => s + l.amountPaise, 0);
    inst.amountPaise = sumPaise;
    inst.amount = paiseToRupees(sumPaise);
  }

  const totalPaise = recurringTotalPaise + oneTimeTotalPaise;

  return {
    lines,
    totalPaise,
    total: paiseToRupees(totalPaise),
    recurringTotalPaise,
    recurringTotal: paiseToRupees(recurringTotalPaise),
    oneTimeTotalPaise,
    oneTimeTotal: paiseToRupees(oneTimeTotalPaise),
    installments: installmentBuckets,
  };
}
