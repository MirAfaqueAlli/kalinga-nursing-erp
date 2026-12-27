import { asc } from "drizzle-orm";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { findsStudent } from "@/lib/attendance-records-rules";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { HOURS_REPORT, openBatchHours } from "@/lib/hours-sheet";
import { chooseStudents, hoursSheet, sheetNotes, subjectsSheet } from "@/lib/hours-sheet-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open sheet of a batch's hours as an Excel file: its students, or its subjects. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, HOURS_REPORT)) return new Response("Forbidden", { status: 403 });

  const q = new URL(request.url).searchParams;
  const asked = Number(q.get("batchId"));
  const [{ open }, [inst]] = await Promise.all([
    openBatchHours(user, { batchId: q.get("batchId"), year: q.get("year"), ccId: q.get("view") === "subjects" ? null : q.get("ccId") }),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);
  // Never another batch than the one asked for.
  if (!open || open.batch.batchId !== asked) return new Response("Forbidden", { status: 403 });

  const bySubject = q.get("view") === "subjects";
  const onlyMissed = q.get("show") === "missed";
  const search = (q.get("q") ?? "").trim().slice(0, 100);
  const students = chooseStudents(open.students, onlyMissed ? "missed" : "all").filter((x) =>
    findsStudent(search, { name: x.name, numbers: [x.rollNo, x.admissionNo, x.regNo] }),
  );
  const { upTo, unmarked } = sheetNotes({ today: open.isRunning ? todayKolkataIso() : null, unmarked: open.notMarked?.classes ?? 0, students });
  const about = { college: inst?.name ?? "", title: `${open.programme}, ${open.batch.name}`, period: open.period };
  const notes = (list: Array<string | null>) => [list.filter(Boolean).join(" ")].filter((x) => x !== "");
  const counted = upTo ? `Counted ${upTo}.` : null;
  const file = writeXlsx(
    bySubject
      ? subjectsSheet({ ...about, notes: notes([counted, unmarked]), subjects: open.subjects })
      : hoursSheet({
          ...about,
          notes: notes([
            open.subject ? `${open.subject.title}.` : null,
            counted,
            onlyMissed ? "Only students with missed hours." : null,
            search ? `Only “${search}”.` : null,
            unmarked,
          ]),
          parts: open.parts,
          students,
        }),
  );
  await recordAudit({
    userId: user.userId,
    action: "hours.batch.export",
    entityName: "batch",
    entityId: open.batch.batchId,
    newValue: bySubject
      ? { year: open.period, sheet: "subjects" }
      : { year: open.period, subject: open.subject?.title ?? null, students: students.length },
  });

  const clean = (x: string) => x.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="hours-${bySubject ? "subjects-" : ""}${clean(open.batch.name)}-${clean(open.period)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
