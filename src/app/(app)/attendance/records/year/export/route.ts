import { asc } from "drizzle-orm";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { openYear } from "@/lib/attendance-year";
import { yearNotes, yearSheet } from "@/lib/attendance-year-rules";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { todayKolkataIso } from "@/lib/leave-rules";
import { showLabels } from "@/lib/low-attendance-rules";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open full-year sheet as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, ATTENDANCE_REPORT)) return new Response("Forbidden", { status: 403 });

  const q = new URL(request.url).searchParams;
  const asked = Number(q.get("batchId"));
  const [{ batches, open }, [inst]] = await Promise.all([
    openYear(user, { batchId: q.get("batchId"), ayId: q.get("ayId") }),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);
  // Never another batch than the one asked for.
  if (!open || !batches.some((b) => b.batchId === asked)) return new Response("Forbidden", { status: 403 });

  const onlyLow = q.get("show") === "low";
  const students = onlyLow ? open.students.filter((x) => x.lowSubjects > 0) : open.students;
  const lowLabel = showLabels(open.min, 0).low;
  const { upTo, unmarked } = yearNotes({
    today: open.isRunning ? todayKolkataIso() : null,
    unmarked: open.notTaken.classes,
    lowLabel,
    lowAfter: open.lowAfter,
    hasEarly: false,
    hasPractical: false,
  });
  const file = writeXlsx(
    yearSheet({
      college: inst?.name ?? "",
      title: [open.courseTitle, open.batch.name].join(", "),
      year: open.yearLabel,
      notes: [
        [upTo ? `Counted ${upTo}.` : null, onlyLow ? `Only students ${lowLabel.toLowerCase()} in a subject.` : null, unmarked]
          .filter(Boolean)
          .join(" "),
      ].filter((x) => x !== ""),
      lowLabel,
      columns: open.columns,
      students,
    }),
  );
  await recordAudit({
    userId: user.userId,
    action: "attendance.year.export",
    entityName: "batch",
    entityId: open.batch.batchId,
    newValue: { year: open.yearLabel, students: students.length },
  });

  const name = open.batch.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="attendance-${name}-${open.yearLabel.replace(/[^A-Za-z0-9-]+/g, "")}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
