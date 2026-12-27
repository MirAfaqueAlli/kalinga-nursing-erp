import { UserX } from "lucide-react";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import { MyWeek } from "@/components/academics/my-week";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { nowIndia } from "@/lib/class-cover";
import { isValidIsoDate } from "@/lib/leave-rules";
import { loadStudentWeek } from "@/lib/my-week";
import { weekOf } from "@/lib/my-week-rules";
import { getStudentEnrollmentForUser } from "@/lib/student-leave";

const PATH = "/academics/student-timetable";

/** A student's own week, with substitutes, papers, hospital duty and days off in it. */
export default async function MyTimetablePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const session = await requireAnyPermission(["student.self.view", "academics.timetable.view"]);
  const sp = await searchParams;
  const now = nowIndia();
  const date = sp.date && isValidIsoDate(sp.date) ? sp.date : now.date;

  const own = await getStudentEnrollmentForUser(session.userId);
  // Students only: everyone else has the whole week on the Timetable page.
  if (!own && hasPermission(session, "academics.timetable.view")) redirect("/academics/timetable");
  if (!own) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="My Timetable" />
        <section className={sky.card}>
          <SkyEmpty icon={<UserX size={22} aria-hidden />} title="You are not in a batch yet" text="Please ask the college office." />
        </section>
      </SkyPage>
    );
  }

  const week = await loadStudentWeek({ ...own, dates: weekOf(date), now });
  const place = `${own.batchName}, ${ordinalYear(own.yearNo)}`;
  return (
    <SkyPage>
      <div className={c.noPrint}>
        <SkyHero back={{ href: "/academics" }} badge="Academics" badgeText={place} title="My Timetable" />
      </div>
      <MyWeek
        path={PATH}
        date={date}
        today={now.date}
        days={week.days}
        columns={week.columns}
        breaks={week.breaks}
        bounds={week.year}
        printTitle={`Timetable of ${place}`}
      />
    </SkyPage>
  );
}
