import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { getCashPart, getMoneyReport, listReportChoices, onlyText, REPORTS_VIEW } from "@/lib/fee-reports";
import { todayCollegeIso } from "@/lib/fees";
import { moneySheet, readMoneyFilter } from "@/lib/money-report-rules";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open report of money received as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, REPORTS_VIEW)) return new Response("Forbidden", { status: 403 });
  const today = todayCollegeIso();
  const filter = readMoneyFilter(Object.fromEntries(new URL(request.url).searchParams), today);
  const [college, report, cash, { courses }] = await Promise.all([getCollegeName(), getMoneyReport(filter), getCashPart(filter), listReportChoices()]);
  const file = writeXlsx(moneySheet({ college, filter, only: onlyText(filter, courses), report, cash }));
  await recordAudit({ userId: user.userId, action: "fees.report.money.export", entityName: "payment", entityId: today, newValue: { ...filter, received: report.total.received } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="money-received-${filter.from}-to-${filter.to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
