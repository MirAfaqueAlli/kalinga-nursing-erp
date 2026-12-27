import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { todayCollegeIso } from "@/lib/fees";
import { readReceiptFilter, receiptsSheet } from "@/lib/receipt-rules";
import { getCollegeName, listReceipts, RECEIPTS_VIEW } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list of receipts, all pages of it, as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, RECEIPTS_VIEW)) return new Response("Forbidden", { status: 403 });
  const filter = readReceiptFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [college, list] = await Promise.all([getCollegeName(), listReceipts(filter)]);
  const today = todayCollegeIso();
  const file = writeXlsx(receiptsSheet({ college, filter, list }));
  await recordAudit({ userId: user.userId, action: "fees.receipt.export", entityName: "receipt", entityId: today, newValue: { ...filter, receipts: list.length } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="receipts-${today}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
