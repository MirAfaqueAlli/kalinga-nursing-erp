import { asc } from "drizzle-orm";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { openRegister } from "@/lib/attendance-register";
import { registerSheet } from "@/lib/attendance-register-rules";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { monthName } from "@/lib/staff-attendance-rules";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open register as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, ATTENDANCE_REPORT)) return new Response("Forbidden", { status: 403 });

  const q = new URL(request.url).searchParams;
  const asked = Number(q.get("batchId"));
  const [{ batches, open }, [inst]] = await Promise.all([
    openRegister(user, { batchId: q.get("batchId"), month: q.get("month"), offeringId: q.get("offeringId") }),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);
  // Never another batch than the one asked for.
  if (!open || !batches.some((b) => b.batchId === asked)) return new Response("Forbidden", { status: 403 });

  const file = writeXlsx(
    registerSheet({
      college: inst?.name ?? "",
      title: [open.courseTitle, open.batch.name, open.subject?.title ?? "all subjects"].join(", "),
      month: monthName(open.month),
      days: open.view.days,
      students: open.view.students,
    }),
  );
  await recordAudit({
    userId: user.userId,
    action: "attendance.register.export",
    entityName: "batch",
    entityId: open.batch.batchId,
    newValue: { month: open.month, offeringId: open.subject?.offeringId ?? null, students: open.view.students.length },
  });

  const name = open.batch.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="attendance-register-${name}-${open.month}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
