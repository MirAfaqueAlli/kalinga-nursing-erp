import type { BandItem } from "@/components/sky/kit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { BANK_CHECK_PATH, DAYS_PATH, DEPOSITS_PATH, listDays, listDeposits, sumBank, type Actor } from "@/lib/day-close";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";

/** Whose cash this person sees: everybody's (null), or only their own. */
export const cashScope = (user: SessionUser): number | null => (hasPermission(user, "fees.dayclose.review") ? null : user.userId);
export const cashActor = (user: SessionUser): Actor => ({ userId: user.userId, helps: hasPermission(user, "fees.dayclose.reopen") });

/** What every page of Day Close needs: the days, who holds cash, and the figures on top. */
export async function loadDayClose(user: SessionUser, active: "days" | "difference" | "bank" | "check") {
  const scope = cashScope(user);
  const today = todayCollegeIso();
  const month = `${today.slice(0, 7)}-01`;
  const checks = scope === null;
  const [{ days, holders }, deposits, toFind] = await Promise.all([
    listDays(scope),
    listDeposits({ person: scope, from: month, to: today }),
    checks ? sumBank({ q: "", show: null, mode: "", from: "", to: "" }) : null,
  ]);
  const open = days.filter((d) => d.status !== "closed" && d.day < today).length;
  const off = days.filter((d) => d.difference && d.day >= month).length;
  const band: BandItem[] = [
    { label: open === 1 ? "Day not closed" : "Days not closed", value: open, href: open > 0 ? `${DAYS_PATH}?show=open` : DAYS_PATH, active: active === "days" },
    { label: "Differences this month", value: off, href: `${DAYS_PATH}?show=difference&from=${month}`, active: active === "difference" },
    {
      label: "Put in the bank this month",
      value: rupees(deposits.filter((d) => !d.cancelledBy).reduce((n, d) => n + Math.round(d.amount * 100), 0) / 100),
      href: DEPOSITS_PATH,
      active: active === "bank",
    },
    ...(toFind ? [{ label: "To find in the bank", value: toFind.count, href: BANK_CHECK_PATH, active: active === "check" }] : []),
  ];
  return { days, holders, band, today };
}
