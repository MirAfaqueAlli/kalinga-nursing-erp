import { eq } from "drizzle-orm";

import { student } from "@/db/schema";
import { db } from "@/db";
import { getSessionUser } from "@/lib/auth";
import { loadDocbookRenderContext } from "@/lib/docbook";
import { usesGnmForm } from "@/lib/docbook-form";
import { getYearResultsForStudent } from "@/lib/exams";
import { getHoursReport } from "@/lib/hours";
import { formatIndiaDate } from "@/lib/leave-rules";
import { hasPermission } from "@/lib/auth/can";
import { getStudentLevel } from "@/lib/student-access";
import { buildMultiPageTextPdf, type PdfText, wrapPdfLines } from "@/lib/pdf";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const studentId = Number(id);
  if (!Number.isFinite(studentId)) {
    return new Response("Not found", { status: 404 });
  }

  const canViewAny = hasPermission(user, "student.docbook.view") || (await getStudentLevel(user, studentId)) === "full";
  if (!canViewAny && !hasPermission(user, "student.self.view")) {
    return new Response("Forbidden", { status: 403 });
  }

  if (!canViewAny) {
    const own = await db
      .select({ studentId: student.studentId })
      .from(student)
      .where(eq(student.userId, user.userId))
      .limit(1);
    if (own.length === 0 || own[0].studentId !== studentId) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  // The GNM form is saved as PDF from its own page.
  if (await usesGnmForm(studentId)) {
    return new Response(null, { status: 307, headers: { Location: `/students/${studentId}/docbook` } });
  }

  const [ctx, hoursReport, yearResults] = await Promise.all([
    loadDocbookRenderContext(studentId),
    getHoursReport(studentId, { mode: "student" }),
    getYearResultsForStudent(studentId),
  ]);
  if (!ctx) return new Response("Not found", { status: 404 });

  const lines: Array<{ text: string; bold?: boolean; size?: number }> = [];
  const push = (text: string, opts?: { bold?: boolean; size?: number }) => {
    lines.push({ text, bold: opts?.bold, size: opts?.size ?? 10 });
  };

  push(ctx.institution.name.toUpperCase(), { bold: true, size: 15 });
  if (ctx.institution.address) push(ctx.institution.address, { size: 9 });
  push(`STUDENT DOCBOOK SUMMARY · Printed ${ctx.printedOnIndia}`, { bold: true, size: 11 });
  push("--------------------------------------------------------------------------------");

  const s = ctx.student;
  const cur = s.currentEnrollment;
  push("PART 1: BIODATA, ADDRESS & GUARDIANS", { bold: true, size: 11 });
  push(`Name: ${s.name}   |   Roll No: ${cur?.rollNo ?? "-"}   |   Admission No: ${s.admissionNo}`);
  push(
    `Father: ${s.fatherName ?? "-"}   |   Mother: ${s.motherName ?? "-"}   |   DOB: ${formatIndiaDate(s.dob)}`,
  );
  push(
    `Gender: ${s.gender ?? "-"}   |   Blood Group: ${s.bloodGroup ?? "-"}   |   Category: ${s.category ?? "-"}`,
  );
  push(`Phone: ${s.phone ?? "-"}   |   Email: ${s.email ?? "-"}`);
  push(
    `Programme: ${cur ? `${cur.programmeName} (${cur.batchName}, Yr ${cur.yearNo}, ${cur.isHosteller ? "Hosteller" : "Day Scholar"})` : "-"}`,
  );

  for (const addr of s.addresses) {
    for (const wl of wrapPdfLines(
      `Address (${addr.addressTypeLabel ?? addr.addressType ?? "Address"}): ${[addr.line1, addr.village, addr.district, addr.state, addr.pin].filter(Boolean).join(", ")}`,
    )) {
      push(wl, { size: 9 });
    }
  }
  for (const g of s.guardians) {
    push(
      `Guardian: ${g.name} (${g.relationLabel ?? g.relation ?? "-"}) · Ph: ${g.phone ?? "-"}`,
      { size: 9 },
    );
  }

  push("");
  push("PART 2: PREVIOUS STUDIES", { bold: true, size: 11 });
  if (s.previousEducation.length === 0) {
    push("No previous studies recorded.", { size: 9 });
  } else {
    for (const e of s.previousEducation) {
      push(
        `- ${e.levelLabel ?? "-"} (${e.boardName ?? "-"}): ${e.schoolName}, Year ${e.yearOfPassing ?? "-"}, ${e.percentage != null ? `${e.percentage}%` : "-"}`,
        { size: 9 },
      );
    }
  }

  push("");
  push("PART 3: SUBMITTED DOCUMENTS", { bold: true, size: 11 });
  if (s.documents.length === 0) {
    push("No documents recorded.", { size: 9 });
  } else {
    for (const d of s.documents) {
      push(
        `- ${d.docTypeLabel} | Ref: ${d.maskedNumber ?? "-"} | Status: ${d.verified ? "Verified" : "Pending"}`,
        { size: 9 },
      );
    }
  }

  push("");
  push("PART 4: LEAVE STATUS PER YEAR", { bold: true, size: 11 });
  if (ctx.leaveLedgers.length === 0) {
    push("No enrollment leave records.", { size: 9 });
  } else {
    for (const yr of ctx.leaveLedgers) {
      push(
        `Year ${yr.yearNo} — ${yr.programmeName} (${yr.ayLabel}) [Allowed Total: ${yr.totalAllowedDays}d | Availed Total: ${yr.totalAvailedDays}d]`,
        { bold: true, size: 10 },
      );
      if (yr.types.length === 0) {
        push("  No leave entitlements or requests configured.", { size: 9 });
      }
      for (const t of yr.types) {
        push(
          `  * ${t.leaveTypeName}: Allowed ${t.allowedDays}d | Availed ${t.availedDays}d | Remaining ${t.remainingDays}d`,
          { bold: true, size: 9 },
        );
        if (t.entries.length === 0) {
          push("      - No leave taken", { size: 9 });
        } else {
          for (const entry of t.entries) {
            push(
              `      - ${entry.dateRangeLabel} (${entry.days}d)${entry.reason ? ` — ${entry.reason}` : ""}`,
              { size: 9 },
            );
          }
        }
      }
    }
  }

  push("");
  push("PART 5: HOURS PER SUBJECT PER YEAR", { bold: true, size: 11 });
  if (!hoursReport || hoursReport.years.length === 0) {
    push("No instruction hours recorded.", { size: 9 });
  } else {
    for (const yr of hoursReport.years) {
      push(
        `Year ${yr.yearNo}${yr.ayLabel ? ` (${yr.ayLabel})` : ""} [Rec ${yr.totalRecommendedHours}h | Obt ${yr.totalObtainedHours}h | Short ${yr.totalShortfallHours}h]`,
        { bold: true, size: 10 },
      );
      for (const sub of yr.subjects) {
        push(
          `  * ${sub.courseCode} ${sub.courseTitle}: Theory ${sub.theory.obtainedHours}/${sub.theory.recommendedHours}h · Practical ${sub.practical.obtainedHours}/${sub.practical.recommendedHours}h · Total ${sub.totalObtainedHours}/${sub.totalRecommendedHours}h${sub.hasManualAdjustment ? " [Manual]" : ""}`,
          { size: 9 },
        );
      }
      if (yr.clinicalAndInternship) {
        push("  Clinical Area and Internship:", { bold: true, size: 9 });
        for (const cr of yr.clinicalAndInternship.rows) {
          push(
            `    - ${cr.areaName}: Obt ${cr.obtainedHours} / Rec ${cr.recommendedHours}h (${cr.hospitalName ?? "—"})`,
            { size: 9 },
          );
        }
      }
    }
    push(
      `GRAND TOTAL: Recommended ${hoursReport.grandTotals.totalRecommendedHours}h | Obtained ${hoursReport.grandTotals.totalObtainedHours}h | Shortfall ${hoursReport.grandTotals.totalShortfallHours}h`,
      { bold: true, size: 10 },
    );
  }

  push("");
  push("PART 6: PAPER-WISE RESULTS PER YEAR", { bold: true, size: 11 });
  const fmt = (m: number | null, absent: boolean) => (absent ? "AB" : m == null ? "-" : String(m));
  if (yearResults.length === 0) {
    push("No enrollment years recorded.", { size: 9 });
  } else {
    for (const yr of yearResults) {
      push(`Year ${yr.yearNo}${yr.ayLabel ? ` (${yr.ayLabel})` : ""}`, { bold: true, size: 10 });
      if (yr.result.courses.length === 0) push("  No curriculum courses with assessment components.", { size: 9 });
      for (const c of yr.result.courses) {
        const parts = c.components
          .map((comp) => `${comp.label} ${comp.inTotal && (comp.mark == null || (comp.mark.marks == null && !comp.mark.absent)) ? "in total" : comp.mark ? fmt(comp.mark.marks, comp.mark.absent) : "-"}/${comp.maxMarks}`)
          .join(" · ");
        for (const wl of wrapPdfLines(
          `  * ${c.code} ${c.title}: ${parts} | Total ${c.pct != null ? `${c.total}/${c.max}` : "-"} | Grade ${c.grade ?? "-"} | ${c.status.toUpperCase()}`,
        )) {
          push(wl, { size: 9 });
        }
      }
    }
  }

  push("");
  push("PART 7: EXAM SUMMARY PER YEAR", { bold: true, size: 11 });
  for (const yr of yearResults) {
    const res = yr.result;
    const status =
      res.status === "fail" ? `FAIL (${res.failedCourses} subject(s))` : res.status === "incomplete" ? "INCOMPLETE" : "PASS";
    push(
      `Year ${yr.yearNo}: ${res.pct != null ? `${res.total}/${res.max} · ${res.pct.toFixed(2)}%` : "-"} | Division: ${res.division ?? "-"} | Result: ${status}`,
      { size: 9 },
    );
  }

  push("");
  push("--------------------------------------------------------------------------------");
  push("Student Sign: ______________   Coordinator: ______________   Principal: ______________", {
    size: 9,
  });

  // Paginate cleanly into A4 portrait pages (800 -> 56pt bottom margin)
  const pages: PdfText[][] = [];
  let current: PdfText[] = [];
  let y = 800;

  for (const item of lines) {
    const step = (item.size ?? 10) + 5;
    if (y - step < 56) {
      pages.push(current);
      current = [];
      y = 800;
    }
    current.push({
      text: item.text,
      x: 42,
      y,
      size: item.size ?? 10,
      font: item.bold ? "Helvetica-Bold" : "Helvetica",
    });
    y -= step;
  }
  if (current.length > 0) pages.push(current);

  const pdf = buildMultiPageTextPdf(pages);
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="docbook-${(cur?.rollNo ?? s.admissionNo).replace(/[^A-Za-z0-9._-]+/g, "-")}.pdf"`,
    },
  });
}
