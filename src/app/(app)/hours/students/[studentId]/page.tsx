import { BookText, User } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { StudentHours } from "@/components/hours/student-hours";
import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_REPORT, studentPath } from "@/lib/attendance-day";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { STUDENT_PAGES } from "@/lib/student-access-rules";
import { BATCH_HOURS_PATH, HOURS_REPORT, loadOneStudentHours, studentHoursPath } from "@/lib/hours-sheet";
import { subjectPath } from "@/lib/student-attendance";

/** One student's hours of a year of study, or of the whole course. */
export default async function StudentHoursPage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const session = await requirePermission(HOURS_REPORT);
  const id = Number((await params).studentId);
  const own = await loadOneStudentHours(session, id, (await searchParams).year);
  if (!own) notFound();
  const seesAttendance = hasAnyPermission(session, ATTENDANCE_REPORT);
  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          back={{ href: `${BATCH_HOURS_PATH}?batchId=${own.student.batchId}` }}
          badge="Hours"
          badgeText={[own.student.rollNo ?? own.student.admissionNo, own.student.batchName].join(" · ")}
          title={own.student.name}
          actions={
            <>
              {hasAnyPermission(session, STUDENT_PAGES) ? (
                <Link href={`/students/directory/${id}`} className={`${sky.button} ${sky.ghost}`}>
                  <User size={16} aria-hidden /> Student record
                </Link>
              ) : null}
              {hasAnyPermission(session, ["student.docbook.view", "student.profile.view"]) ? (
                <Link href={`/students/${id}/docbook`} className={`${sky.button} ${sky.ghost}`}>
                  <BookText size={16} aria-hidden /> Docbook
                </Link>
              ) : null}
              <PrintButton doc="hours" />
            </>
          }
        />
      </div>
      <StudentHours
        own={own}
        path={studentHoursPath(id)}
        subjectHref={seesAttendance ? subjectPath : null}
        notMarkedHref={seesAttendance ? `${studentPath(own.student.enrollmentId)}?show=not_taken&month=all#classes` : null}
      />
    </SkyPage>
  );
}
