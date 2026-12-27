import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { HOURS_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { openOldHours, yearTitle } from "@/lib/hours-sheet";
import { oldHoursSheet } from "@/lib/old-hours-rules";
import { ATTENDANCE_EDIT_LOCKED } from "@/lib/teaching-access";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The sheet for typing in a batch's old hours in Excel: its students and the subjects of one year. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, ["hours.record.edit", HOURS_EDIT_DEPARTMENT, ATTENDANCE_EDIT_LOCKED])) return new Response("Forbidden", { status: 403 });

  const q = new URL(request.url).searchParams;
  const { open } = await openOldHours(user, { batchId: q.get("batchId"), year: q.get("year") });
  // Never another batch or year than the one asked for.
  if (!open || open.batch.batchId !== Number(q.get("batchId")) || open.yearNo !== Number(q.get("year"))) return new Response("Forbidden", { status: 403 });

  const year = yearTitle(open.yearNo);
  const file = writeXlsx(oldHoursSheet({ title: `Old hours: ${open.batch.name}, ${year}`, subjects: open.subjects, students: open.students }));
  await recordAudit({
    userId: user.userId,
    action: "hours.batch.export",
    entityName: "batch",
    entityId: open.batch.batchId,
    newValue: { year, sheet: "old hours", students: open.students.length },
  });
  const clean = (x: string) => x.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="old-hours-${clean(open.batch.name)}-${clean(year)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
