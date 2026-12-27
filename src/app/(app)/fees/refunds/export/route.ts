import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { todayCollegeIso } from "@/lib/fees";
import { getCollegeName } from "@/lib/receipts";
import { readRefundFilter, refundsSheet } from "@/lib/refund-rules";
import { listRefunds, REFUNDS_VIEW } from "@/lib/refunds";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list of refunds, all pages of it, as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, REFUNDS_VIEW)) return new Response("Forbidden", { status: 403 });
  const filter = readRefundFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [college, list] = await Promise.all([getCollegeName(), listRefunds(filter)]);
  const today = todayCollegeIso();
  const file = writeXlsx(refundsSheet({ college, filter, list }));
  await recordAudit({ userId: user.userId, action: "fees.refund.export", entityName: "refund_request", entityId: today, newValue: { ...filter, refunds: list.length } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="refunds-${today}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
