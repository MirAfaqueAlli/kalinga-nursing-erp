import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { recordAudit } from "@/lib/audit";
import { loadAuditEntries, readAuditFilters } from "@/lib/audit-view";
import { auditChanges, changesAsText, describeAuditAction, entityLabel } from "@/lib/audit-view-rules";
import { dbClockOffsetMinutes } from "@/lib/db-clock";
import { formatDbTimeIst } from "@/lib/db-time";
import { toCsvLine } from "@/lib/import/spreadsheet";

export const dynamic = "force-dynamic";

const MAX_ROWS = 10_000;

/** A cell Excel won't read as a formula. */
function cell(v: string | null | undefined): string {
  const s = v ?? "";
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** The Audit Log entries matching the page's filters, as a CSV file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, "core.audit.view")) return new Response("Forbidden", { status: 403 });

  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  const filters = readAuditFilters(params);
  const dbOffset = await dbClockOffsetMinutes();
  const { rows, total } = await loadAuditEntries(filters, dbOffset, { limit: MAX_ROWS, offset: 0 });

  const lines = [
    toCsvLine(["Time (IST)", "Person", "What happened", "Record", "Record ID", "Changes", "Network address", "Action code"]),
    ...rows.map((r) =>
      toCsvLine(
        [
          formatDbTimeIst(r.occurredAt, dbOffset),
          r.username ?? "System",
          describeAuditAction(r.action, r.entityName),
          entityLabel(r.entityName),
          r.entityId ?? "",
          changesAsText(auditChanges(r.oldValue, r.newValue)),
          r.ip ?? "",
          r.action,
        ].map(cell),
      ),
    ),
  ];

  await recordAudit({
    userId: user.userId,
    action: "audit.export",
    entityName: "audit_log",
    entityId: null,
    newValue: { filters, rows: rows.length, total },
  });

  const stamp = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit-log-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
