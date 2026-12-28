import { eq } from "drizzle-orm";
import { BookText, Clock } from "lucide-react";
import Link from "next/link";

import { StudentHours } from "@/components/hours/student-hours";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { student } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { loadOneStudentHours } from "@/lib/hours-sheet";

/** The student's own hours. */
export default async function MyHoursPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const session = await requirePermission("student.self.view");
  const [me] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, session.userId)).limit(1);
  const own = me ? await loadOneStudentHours(null, me.studentId, (await searchParams).year) : null;
  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          badge="Hours"
          badgeText={own?.student.batchName}
          title="My Hours"
          actions={
            own ? (
              <>
                <Link href={`/students/${own.student.studentId}/docbook`} className={`${sky.button} ${sky.ghost}`}>
                  <BookText size={16} aria-hidden /> Docbook
                </Link>
                <PrintButton doc="hours" />
              </>
            ) : null
          }
        />
      </div>
      {own ? (
        <StudentHours own={own} path="/hours/my" subjectHref={null} />
      ) : (
        <SkyEmpty icon={<Clock size={22} aria-hidden />} title="You are not in a batch yet" />
      )}
    </SkyPage>
  );
}
