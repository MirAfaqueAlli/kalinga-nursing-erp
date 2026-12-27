import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { caseFilterText, decisionFacts, DISCIPLINE_DESK, listCases, readCaseFilter } from "@/lib/discipline";
import { CASE_STATUS_LABELS, isCaseStatus, registerSheet } from "@/lib/discipline-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, DISCIPLINE_DESK)) return new Response("Forbidden", { status: 403 });
  const filter = readCaseFilter(Object.fromEntries(new URL(request.url).searchParams));
  const [college, only, rows] = await Promise.all([getCollegeName(), caseFilterText(filter), listCases(filter)]);
  const file = writeXlsx(
    registerSheet({
      college,
      only,
      date: formatIndiaDate,
      rows: rows.map((x) => ({
        caseNo: x.caseNo,
        reportedOn: x.reportedOn,
        happenedOn: x.happenedOn,
        student: x.studentName,
        admissionNo: x.admissionNo,
        batch: x.batchName,
        kind: x.kind ?? "Other",
        title: x.title,
        status: isCaseStatus(x.status) ? CASE_STATUS_LABELS[x.status] : x.status,
        punishment: x.punishment,
        fine: Number(x.fine ?? 0) || null,
        days: decisionFacts({ ...x, fine: null })
          .map((d) => `${d.label}: ${d.value}`)
          .join("; "),
      })),
    }),
  );
  await recordAudit({ userId: user.userId, action: "discipline.export", entityName: "discipline_case", newValue: { rows: rows.length } });
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="discipline-${todayKolkataIso()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
