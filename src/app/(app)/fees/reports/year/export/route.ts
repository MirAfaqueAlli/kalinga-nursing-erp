import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { listReportChoices, REPORTS_VIEW, yearPlace } from "@/lib/fee-reports";
import { loadFeeRows } from "@/lib/fees-overview";
import { ofYear, readYearFilter, yearBatches, yearSheet } from "@/lib/money-report-rules";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The fees of one academic year as an Excel file, with every student. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, REPORTS_VIEW)) return new Response("Forbidden", { status: 403 });
  const [college, { courses, sessions }, all] = await Promise.all([getCollegeName(), listReportChoices(), loadFeeRows()]);
  const filter = readYearFilter(Object.fromEntries(new URL(request.url).searchParams), sessions);
  const rows = ofYear(all, filter);
  const place = yearPlace(filter, sessions, courses, yearBatches(rows));
  const file = writeXlsx(yearSheet({ college, title: ["Fees of the year", place.session, place.only].filter(Boolean).join(", "), rows }));
  await recordAudit({ userId: user.userId, action: "fees.report.year.export", entityName: "invoice", entityId: String(filter.ay ?? 0), newValue: { ...filter, students: rows.length } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="fees-of-${place.session.replace(/[^\w-]+/g, "-")}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
