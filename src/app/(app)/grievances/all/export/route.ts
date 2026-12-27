import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { GRIEVANCE_STATUS_LABELS, isGrievanceStatus, registerSheet } from "@/lib/grievance-rules";
import { DESK_VIEW, filterText, getViewer, listGrievances, readGrievanceFilter } from "@/lib/grievances";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, DESK_VIEW)) return new Response("Forbidden", { status: 403 });
  const filter = readGrievanceFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [college, only, { rows }] = await Promise.all([getCollegeName(), filterText(filter), getViewer(user).then((v) => listGrievances(v, filter))]);
  const file = writeXlsx(registerSheet({ college, only, date: formatIndiaDate, rows: rows.map((r) => ({ ...r, status: isGrievanceStatus(r.status) ? GRIEVANCE_STATUS_LABELS[r.status] : r.status })) }));
  await recordAudit({ userId: user.userId, action: "grievance.export", entityName: "grievance", newValue: { rows: rows.length } });
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="grievances-${todayKolkataIso()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
