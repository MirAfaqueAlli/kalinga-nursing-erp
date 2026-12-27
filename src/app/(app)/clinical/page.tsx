import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Award,
  BookOpenCheck,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  ListChecks,
  Syringe,
} from "lucide-react";

import { PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { countPendingLogEntries, getStaffIdForUser, listRotations } from "@/lib/clinical";
import { countCaseStudiesAwaiting } from "@/lib/clinical-assessment";
import { countUnclearedPostedStudents } from "@/lib/clinical-health";
import { listHospitals, listProcedures } from "@/lib/clinical-setup";
import { isPendingMigration } from "@/lib/db-errors";
import {
  ASSESSMENT_DEPARTMENT,
  CLINICAL_ATTENDANCE_DEPARTMENT,
  getDepartmentScope,
  LOGBOOK_DEPARTMENT,
} from "@/lib/department-scope";
import { formatIndiaDate } from "@/lib/leave-rules";

const STAFF_CLINICAL_PERMISSIONS = [
  "clinical.hospital.view",
  "clinical.procedure.view",
  "clinical.posting.view",
  "clinical.attendance.mark",
  "clinical.attendance.manage",
  CLINICAL_ATTENDANCE_DEPARTMENT,
  "clinical.logbook.view",
  "clinical.logbook.verify",
  "clinical.logbook.manage",
  LOGBOOK_DEPARTMENT,
  "clinical.assessment.record",
  "clinical.assessment.manage",
  ASSESSMENT_DEPARTMENT,
  "clinical.health.view",
  "clinical.health.record",
];

export default async function ClinicalHubPage() {
  const session = await requireAnyPermission([...STAFF_CLINICAL_PERMISSIONS, "student.self.view"]);
  // Students have no staff clinical permission: their clinical page is the log book.
  if (!session.isSuper && !hasAnyPermission(session, STAFF_CLINICAL_PERMISSIONS)) redirect("/clinical/my");

  const canHospitals = hasPermission(session, "clinical.hospital.view");
  const canProcedures = hasPermission(session, "clinical.procedure.view");
  const canRotations = hasPermission(session, "clinical.posting.view");
  const canDuty = hasAnyPermission(session, [
    "clinical.attendance.mark",
    "clinical.attendance.manage",
    CLINICAL_ATTENDANCE_DEPARTMENT,
  ]);
  // Department heads count their departments' students as well as their own rotations.
  const [logScope, assessScope] = await Promise.all([
    getDepartmentScope(session, { any: "clinical.logbook.manage", own: LOGBOOK_DEPARTMENT }),
    getDepartmentScope(session, { any: "clinical.assessment.manage", own: ASSESSMENT_DEPARTMENT }),
  ]);
  const canVerifyAll = logScope.all;
  const logDepts = [...logScope.deptIds];
  const canVerify = canVerifyAll || logDepts.length > 0 || hasPermission(session, "clinical.logbook.verify");
  const canLogbooks = canVerifyAll || hasPermission(session, "clinical.logbook.view");
  const canAssessAll = assessScope.all;
  const assessDepts = [...assessScope.deptIds];
  const canAssess = canAssessAll || assessDepts.length > 0 || hasPermission(session, "clinical.assessment.record");
  const staffId =
    (canVerify && !canVerifyAll) || (canAssess && !canAssessAll) ? await getStaffIdForUser(session.userId) : null;
  const verifyStaffId = hasPermission(session, "clinical.logbook.verify") ? staffId : null;
  const assessStaffId = hasPermission(session, "clinical.assessment.record") ? staffId : null;

  const [hospitals, procedures, training] = await Promise.all([
    canHospitals ? listHospitals() : Promise.resolve([]),
    canProcedures ? listProcedures() : Promise.resolve([]),
    Promise.all([
      canRotations ? listRotations({ phase: "ongoing" }) : Promise.resolve([]),
      canVerifyAll
        ? countPendingLogEntries(null)
        : verifyStaffId || logDepts.length > 0
          ? countPendingLogEntries(verifyStaffId, logDepts)
          : Promise.resolve(0),
    ])
      .then(([ongoing, pendingLogs]) => ({ ongoing, pendingLogs, migrationPending: false }))
      .catch((e: unknown) => {
        if (!isPendingMigration(e)) throw e;
        return { ongoing: [], pendingLogs: 0, migrationPending: true };
      }),
  ]);
  const { ongoing, pendingLogs, migrationPending } = training;
  const workToMark = canAssessAll
    ? await countCaseStudiesAwaiting(null)
    : assessStaffId || assessDepts.length > 0
      ? await countCaseStudiesAwaiting(assessStaffId, assessDepts)
      : 0;
  const canHealth = hasAnyPermission(session, ["clinical.health.view", "clinical.health.record"]);
  const uncleared = canHealth && !migrationPending ? await countUnclearedPostedStudents() : null;
  const postedNow = ongoing.reduce((s, r) => s + r.studentCount, 0);

  const areaCount = hospitals.reduce((s, h) => s + h.activeAreaCount, 0);
  const capacity = hospitals.reduce((s, h) => s + h.totalCapacity, 0);
  const attention = hospitals.filter((h) =>
    ["expired", "expiring", "no_mou", "not_started"].includes(h.mou.status),
  );
  const coursesWithProcedures = new Set(procedures.map((p) => p.courseId)).size;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Clinical Training"
        description="Hospitals and wards, class rotations, clinical duty attendance, and the procedure log book students keep for instructors to verify."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat label="Active Hospitals" value={hospitals.length} hint="With MoU tracking" />
        <Stat label="Clinical Areas" value={areaCount} hint="Active wards / units" />
        <Stat label="Student Capacity" value={capacity} hint="Across active areas" />
        <Stat
          label="Procedures"
          value={procedures.length}
          hint={`${coursesWithProcedures} course${coursesWithProcedures === 1 ? "" : "s"} covered`}
        />
        {canRotations ? (
          <Stat
            label="Rotations running"
            value={ongoing.length}
            hint={`${postedNow} student${postedNow === 1 ? "" : "s"} on duty postings`}
          />
        ) : null}
        {canAssess ? (
          <Stat
            label="Case studies to mark"
            value={workToMark}
            hint={
              canAssessAll
                ? "Across all rotations"
                : assessDepts.length > 0
                  ? "Your departments and rotations"
                  : "On rotations you supervise"
            }
          />
        ) : null}
        {canHealth && uncleared !== null ? (
          <Stat
            label="Posted, not health-cleared"
            value={uncleared}
            hint="Students on current or upcoming postings"
          />
        ) : null}
        {canVerify ? (
          <Stat
            label="Log entries to verify"
            value={pendingLogs}
            hint={
              canVerifyAll
                ? "Across all rotations"
                : logDepts.length > 0
                  ? "Your departments and rotations"
                  : "On rotations you supervise"
            }
          />
        ) : null}
      </div>

      {migrationPending ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Rotations, duty attendance and the log book need the database update{" "}
          <code>database/36_c16_clinical_training.sql</code> to be applied first.
        </div>
      ) : null}

      {canHospitals && attention.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <div className="font-semibold">MoU attention needed</div>
          <ul className="mt-1 list-disc pl-5 text-xs">
            {attention.map((h) => (
              <li key={h.hospitalId}>
                <Link href={`/clinical/hospitals/${h.hospitalId}`} className="font-medium underline">
                  {h.name}
                </Link>{" "}
                — {h.mou.label}
                {h.mouValidTill ? ` (valid till ${formatIndiaDate(h.mouValidTill)})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {canRotations ? (
          <HubCard
            href="/clinical/rotations"
            icon={<CalendarCheck className="h-5 w-5" />}
            title="Rotations & Postings"
            text="Post a class or section to a ward for a period with a supervisor and shift. Clashing postings, ward capacity and MoU validity are checked."
          />
        ) : null}
        {canDuty ? (
          <HubCard
            href="/clinical/attendance"
            icon={<ClipboardCheck className="h-5 w-5" />}
            title="Duty Attendance"
            text="Mark daily ward attendance and hours. Present hours count toward the student's clinical hours and docbook."
          />
        ) : null}
        {canVerify ? (
          <HubCard
            href="/clinical/verify"
            icon={<BookOpenCheck className="h-5 w-5" />}
            title="Verify Log Entries"
            text="Check procedures students logged and verify or reject them. Only verified entries count toward required numbers."
          />
        ) : null}
        {canAssess ? (
          <HubCard
            href="/clinical/case-studies"
            icon={<Award className="h-5 w-5" />}
            title="Case Studies & Care Plans"
            text="Mark the care plans, case studies and presentations students submit for their postings, or return them for rework. Evaluations are recorded from each rotation."
          />
        ) : null}
        {canHealth ? (
          <HubCard
            href="/clinical/health"
            icon={<Syringe className="h-5 w-5" />}
            title="Health & Vaccination Clearance"
            text="Record vaccinations, checkups and fitness certificates. Students who are not cleared cannot be posted to a ward without an approved override."
          />
        ) : null}
        {canLogbooks ? (
          <HubCard
            href="/clinical/logbook"
            icon={<FileText className="h-5 w-5" />}
            title="Student Log Books"
            text="Each student's postings, clinical hours and progress against the required procedure counts."
          />
        ) : null}
        {canHospitals ? (
          <HubCard
            href="/clinical/hospitals"
            icon={<Building2 className="h-5 w-5" />}
            title="Hospitals & Clinical Areas"
            text="Register affiliated hospitals with MoU start and end dates, then add wards / units with the number of students each can take."
          />
        ) : null}
        {canProcedures ? (
          <HubCard
            href="/clinical/procedures"
            icon={<ListChecks className="h-5 w-5" />}
            title="Procedure Master"
            text="Required procedures per course (e.g. normal deliveries conducted, antenatal examinations) with the minimum count each student must log."
          />
        ) : null}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
      <div className="mt-1 text-xs text-slate-500">{hint}</div>
    </div>
  );
}

function HubCard({
  href,
  icon,
  title,
  text,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-start gap-4 rounded-xl border border-slate-200 bg-white p-5 transition hover:border-teal-400 hover:shadow-sm"
    >
      <div className="rounded-lg bg-teal-50 p-2.5 text-teal-700">{icon}</div>
      <div>
        <h2 className="font-semibold text-slate-900">{title}</h2>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
      </div>
    </Link>
  );
}
