import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { DAYS_VIEW, listDays } from "@/lib/day-close";
import { daysSheet, filterDays, readDayFilter } from "@/lib/day-close-rules";
import { cashScope } from "@/lib/day-close-tabs";
import { todayCollegeIso } from "@/lib/fees";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list of cash days, all pages of it, as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, DAYS_VIEW)) return new Response("Forbidden", { status: 403 });
  const filter = readDayFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [college, { days }] = await Promise.all([getCollegeName(), listDays(cashScope(user))]);
  const list = filterDays(days, filter);
  const today = todayCollegeIso();
  const file = writeXlsx(daysSheet({ college, filter, today, list }));
  await recordAudit({ userId: user.userId, action: "fees.dayclose.export", entityName: "cash_day_close", entityId: today, newValue: { ...filter, days: list.length } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="day-close-${today}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
