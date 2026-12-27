import { getApaarIds } from "@/lib/apaar";
import { getSessionUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { toCsvLine } from "@/lib/import/spreadsheet";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { getStudentAccess, levelInBatch } from "@/lib/student-access";
import { loadDirectory, readDirectoryFilters } from "@/lib/student-directory";

export const dynamic = "force-dynamic";

/** A cell Excel won't read as a formula; long numbers stay text. */
function cell(v: string | number | null | undefined): string {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** The Student Directory as filtered on screen, as a CSV file that opens in Excel. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  // A teacher gets the students of the batch they coordinate; every student needs the right to see them.
  const access = await getStudentAccess(user);
  if (!access.all && access.full.size === 0) return new Response("Forbidden", { status: 403 });

  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  const filters = readDirectoryFilters(params);
  const [{ rows: found }, religions, statuses] = await Promise.all([
    loadDirectory(filters, access),
    getMaster("religion"),
    getMaster("enrollment_status"),
  ]);
  const rows = found.filter((r) => access.all || levelInBatch(access, r.enrollment?.batchId) === "full");
  const apaar = await getApaarIds(rows.map((r) => r.student.studentId));
  const religion = new Map(religions.map((m) => [m.valueId, m.label]));
  const statusLabel = new Map<string, string>([["alumni", "Alumni"], ...statuses.map((m) => [m.code, m.label] as [string, string])]);

  const header = [
    "Admission No.",
    "Registration No.",
    ...(apaar.ready ? ["APAAR ID"] : []),
    "Name",
    "Father's name",
    "Mother's name",
    "Gender",
    "Date of birth",
    "Blood group",
    "Category",
    "Religion",
    "Phone",
    "Email",
    "Programme",
    "Batch",
    "Year",
    "Section",
    "Roll No.",
    "Hostel",
    "Status",
    "Admission date",
  ];
  const lines = [
    toCsvLine(header),
    ...rows.map(({ student: s, enrollment: en }) =>
      toCsvLine(
        [
          s.admissionNo,
          s.councilEnrollmentNo,
          ...(apaar.ready ? [apaar.ids.get(s.studentId) ?? ""] : []),
          s.name,
          s.fatherName,
          s.motherName,
          s.gender,
          s.dob ? formatIndiaDate(s.dob) : "",
          s.bloodGroup,
          s.category,
          s.religionId ? religion.get(s.religionId) ?? "" : "",
          s.phone,
          s.email,
          en?.programmeName,
          en?.batchName,
          en?.yearNo,
          en?.sectionName,
          en?.rollNo,
          en ? (en.isHosteller ? "Hosteller" : "Day scholar") : "",
          statusLabel.get(s.status) ?? s.status,
          s.admissionDate ? formatIndiaDate(s.admissionDate) : "",
        ].map(cell),
      ),
    ),
  ];

  await recordAudit({
    userId: user.userId,
    action: "student.export",
    entityName: "student",
    entityId: null,
    newValue: { filters, rows: rows.length },
  });

  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="students-${todayKolkataIso()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
