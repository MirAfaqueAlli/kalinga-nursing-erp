/** How a bill is spread over its instalments (pure, integer paise). */
import { allocateDiscountAcrossInstallments } from "./billing-math";

export type Slot = { installmentNo: number; dueDate: string; amountPaise: number };

/**
 * What every instalment should be:
 * - `plan`: the year's fees, `charges`: extra charges with their own last date;
 * - `fines`: late fine still on the bill, by instalment number;
 * - `loose`: charges without a date of their own (they go with the next open instalment),
 *   or money taken off the bill when negative;
 * - `discount`: off the year's fees first, off charges only when more is left.
 * Never goes below what was already paid (`paid`, by instalment number).
 */
export function spreadBill(p: {
  plan: readonly Slot[];
  charges: readonly Slot[];
  fines: ReadonlyMap<number, number>;
  loose: number;
  discount: number;
  paid: ReadonlyMap<number, number>;
}): Slot[] {
  const paidOn = (no: number) => p.paid.get(no) ?? 0;
  const withFine = (list: readonly Slot[]) => list.map((x) => ({ ...x, amountPaise: x.amountPaise + (p.fines.get(x.installmentNo) ?? 0) }));
  const plan = withFine(p.plan);
  const charges = withFine(p.charges);
  const all = [...plan, ...charges].sort((x, y) => x.dueDate.localeCompare(y.dueDate) || x.installmentNo - y.installmentNo);

  // Fines of an instalment that is no longer there stay on the bill.
  const numbers = new Set(all.map((x) => x.installmentNo));
  let loose = p.loose;
  for (const [no, paise] of p.fines) if (!numbers.has(no)) loose += paise;

  let off = Math.max(0, p.discount);
  if (loose < 0) {
    off -= loose;
    loose = 0;
  }
  // First where a charge was already paid together with its instalment.
  for (const x of all) {
    const take = Math.min(loose, Math.max(0, paidOn(x.installmentNo) - x.amountPaise));
    x.amountPaise += take;
    loose -= take;
  }
  if (loose > 0) {
    const target = all.find((x) => x.amountPaise > paidOn(x.installmentNo)) ?? all[all.length - 1];
    if (target) target.amountPaise += loose;
  }

  const take = (list: Slot[]): Slot[] => {
    const done = allocateDiscountAcrossInstallments(list.map((x) => ({ ...x, paidPaise: paidOn(x.installmentNo) })), off);
    off -= done.reduce((n, x) => n + x.discountAppliedPaise, 0);
    return done.map((x) => ({ installmentNo: x.installmentNo, dueDate: x.dueDate, amountPaise: x.netAmountPaise }));
  };
  return [...take(plan), ...take(charges)];
}

/** Puts what was already paid on new instalments, the oldest last date first. What is more than all of them stays on the last one. */
export function fillPaid(slots: readonly Slot[], paidPaise: number): Array<Slot & { paidPaise: number }> {
  let left = Math.max(0, paidPaise);
  const inOrder = [...slots].sort((x, y) => x.dueDate.localeCompare(y.dueDate) || x.installmentNo - y.installmentNo);
  return inOrder.map((x, i) => {
    const paid = i === inOrder.length - 1 ? left : Math.min(left, x.amountPaise);
    left -= paid;
    // An instalment is never smaller than what was paid on it.
    return { ...x, amountPaise: Math.max(x.amountPaise, paid), paidPaise: paid };
  });
}

/** Checks last dates typed for the instalments; null when they can be used. */
export function dueDatesProblem(dates: readonly string[], count: number, from: string | null, valid: (iso: string) => boolean): string | null {
  if (dates.length !== count) return "Choose the last date of every instalment.";
  for (const [i, d] of dates.entries()) {
    if (!valid(d)) return `Choose the last date of instalment ${i + 1}.`;
    if (from && d < from) return `The last date of instalment ${i + 1} is before the academic year begins.`;
    if (i > 0 && d <= dates[i - 1]) return `The last date of instalment ${i + 1} must be after the one before it.`;
  }
  return null;
}
