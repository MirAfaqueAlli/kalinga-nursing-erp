import { and, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { facultyQualification } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { toCsvLine } from "@/lib/import/spreadsheet";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { hasTeachingDetails, loadStaffDirectory, readStaffFilters } from "@/lib/staff-directory";
import { leavingReasonLabel } from "@/lib/staff-service-rules";

export const dynamic = "force-dynamic";

/** A cell Excel won't read as a formula; long numbers stay text. */
function cell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** The Staff Directory as filtered on screen, as a CSV file that opens in Excel. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, "staff.profile.edit")) return new Response("Forbidden", { status: 403 });

  const filters = readStaffFilters(Object.fromEntries(new URL(request.url).searchParams.entries()));
  const [{ rows }, quals] = await Promise.all([
    loadStaffDirectory(filters),
    db
      .select({
        staffId: facultyQualification.staffId,
        degree: facultyQualification.degree,
        university: facultyQualification.university,
        yearPassed: facultyQualification.yearPassed,
      })
      .from(facultyQualification)
      .where(and(eq(facultyQualification.isActive, 1), eq(facultyQualification.verificationStatus, "verified")))
      .orderBy(desc(facultyQualification.yearPassed)),
  ]);
  const degrees = new Map<number, string[]>();
  for (const q of quals) {
    const detail = [q.university, q.yearPassed].filter(Boolean).join(", ");
    degrees.set(q.staffId, [...(degrees.get(q.staffId) ?? []), detail ? `${q.degree} (${detail})` : q.degree]);
  }

  const lines = [
    toCsvLine([
      "Employee code",
      "Name",
      "Designation",
      "Staff type",
      "Gender",
      "Date of birth",
      "Joined on",
      "Qualifications (checked)",
      "Council reg. no.",
      "Council reg. valid till",
      "Specialisation",
      "Experience (years)",
      "Phone",
      "Email",
      "Address",
      "Login",
      "Status",
      "Left on",
      "Why they left",
    ]),
    ...rows.map((s) =>
      toCsvLine(
        [
          s.employeeCode,
          s.name,
          s.designationTitle,
          s.staffTypeLabel ?? s.staffType,
          s.gender,
          s.dob ? formatIndiaDate(s.dob) : "",
          s.joinDate ? formatIndiaDate(s.joinDate) : "",
          (degrees.get(s.staffId) ?? []).join("; "),
          s.councilRegNo,
          s.councilValidTill ? formatIndiaDate(s.councilValidTill) : "",
          s.specialization,
          (hasTeachingDetails(s.staffType) && s.experienceYears) || "",
          s.phone,
          s.email,
          s.address,
          s.username,
          s.status === "active" ? "Active" : s.status === "inactive" ? "Inactive" : s.status,
          s.leftOn ? formatIndiaDate(s.leftOn) : "",
          leavingReasonLabel(s.leftReason),
        ].map(cell),
      ),
    ),
  ];

  await recordAudit({
    userId: user.userId,
    action: "staff.export",
    entityName: "staff",
    entityId: null,
    newValue: { filters, rows: rows.length },
  });

  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="staff-${todayKolkataIso()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
