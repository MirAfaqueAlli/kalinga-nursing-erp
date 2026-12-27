import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { toCsvLine } from "@/lib/import/spreadsheet";
import { todayKolkataIso } from "@/lib/leave-rules";
import {
  ATTENDANCE_DESK,
  ATTENDANCE_MARKS,
  ATTENDANCE_SCOPE,
  dayResult,
  loadAttendanceMonth,
  monthName,
  readMonth,
} from "@/lib/staff-attendance";

export const dynamic = "force-dynamic";

/** A cell Excel won't read as a formula. */
function cell(v: string | number): string {
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** The monthly report as a CSV file for Excel: the figures, then each day's letter. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, ATTENDANCE_DESK)) return new Response("Forbidden", { status: 403 });

  const today = todayKolkataIso();
  const month = readMonth(new URL(request.url).searchParams.get("month"), today);
  const scope = await getDepartmentScope(user, ATTENDANCE_SCOPE);
  const people = await loadAttendanceMonth(month, today, { canSee: (x) => deptInScope(scope, x.deptId) });

  const letter = (p: (typeof people)[number], i: number) => {
    const d = p.days[i];
    if (d.outside) return "";
    const res = dayResult(d);
    if (res === "off") return "-";
    return ATTENDANCE_MARKS.find((m) => m.code === res)?.short ?? "";
  };
  const lines = [
    toCsvLine([`Staff attendance, ${monthName(month)}`]),
    toCsvLine([`${ATTENDANCE_MARKS.map((m) => `${m.short} = ${m.label}`).join(", ")}, - = Sunday or holiday`]),
    toCsvLine([
      "Employee code",
      "Name",
      "Designation",
      "Working days",
      "Present",
      "Half day",
      "On duty",
      "Leave",
      "Leave not approved",
      "Absent",
      "Not marked",
      "Holidays worked",
      "Days worked",
      ...(people[0]?.days.map((d) => d.date.slice(8)) ?? []),
    ]),
    ...people.map((p) =>
      toCsvLine([
        cell(p.employeeCode),
        cell(p.name),
        cell(p.designationTitle),
        ...[
          p.summary.workingDays,
          p.summary.present,
          p.summary.halfDay,
          p.summary.onDuty,
          p.summary.leave,
          p.summary.noRequest,
          p.summary.absent,
          p.summary.unmarked,
          p.summary.extra,
          p.summary.worked,
        ].map(String),
        ...p.days.map((_, i) => letter(p, i)),
      ]),
    ),
  ];

  await recordAudit({
    userId: user.userId,
    action: "staff_attendance.export",
    entityName: "staff_attendance",
    entityId: month,
    newValue: { month, rows: people.length },
  });

  return new Response(`\uFEFF${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="staff-attendance-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
