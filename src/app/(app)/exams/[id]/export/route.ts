import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { collegeName, isExamDocument, openExamDocument } from "@/lib/exam-documents";
import { marksSheet, resultsSheet, timetableSheet } from "@/lib/exam-paper-rules";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The timetable, the marks of one paper, or the results as an Excel file. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const q = new URL(request.url).searchParams;
  const doc = q.get("doc");
  if (!isExamDocument(doc) || !["timetable", "marks", "results"].includes(doc)) return new Response("Not found", { status: 404 });
  const examId = Number((await params).id);
  const d = await openExamDocument(user, examId, doc, Number(q.get("paper")) || null);
  if (d === "forbidden") return new Response("Forbidden", { status: 403 });
  if (!d) return new Response("Not found", { status: 404 });

  const about = { college: await collegeName(), exam: d.header.name, batch: d.header.batchName };
  const file =
    d.doc === "timetable"
      ? timetableSheet({ ...about, papers: d.papers })
      : d.doc === "marks"
        ? marksSheet({ ...about, paper: d.paper, categories: d.categories, rows: d.rows })
        : d.doc === "results"
          ? resultsSheet({ ...about, papers: d.papers, several: d.several, rows: d.rows })
          : null;
  if (!file) return new Response("Not found", { status: 404 });
  await recordAudit({
    userId: user.userId,
    action: `exams.${doc}.export`,
    entityName: "exam",
    entityId: examId,
    newValue: d.doc === "marks" ? { paper: d.paper.scheduleId, students: d.rows.length } : d.doc === "results" ? { students: d.rows.length } : {},
  });
  const clean = (x: string) => x.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return new Response(new Uint8Array(writeXlsx(file)), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${doc}-${d.doc === "marks" ? `${clean(d.paper.courseCode)}-` : ""}${clean(d.header.name)}-${clean(d.header.batchName)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
