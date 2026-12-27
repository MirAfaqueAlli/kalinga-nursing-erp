import { CalendarClock } from "lucide-react";

import x from "@/components/exams/exams.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { getStaffIdForUser } from "@/lib/clinical";
import { daysUntil } from "@/lib/exam-paper-rules";
import { getMyDuties } from "@/lib/invigilation";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** The papers a staff member watches. */
export default async function MyInvigilationPage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const session = await requirePermission("staff.self.view");
  const [sp, staffId] = await Promise.all([searchParams, getStaffIdForUser(session.userId)]);
  const duties = staffId ? await getMyDuties(staffId) : [];
  const past = sp.show === "past";
  const shown = duties.filter((d) => d.upcoming !== past);
  const today = todayKolkataIso();

  return (
    <SkyPage>
      <SkyHero
        badge="Exams"
        title="My Invigilation"
        tabs={
          duties.length > 0
            ? [
                { label: "Coming", value: duties.filter((d) => d.upcoming).length, href: "/exams/duties", active: !past },
                { label: "Past", value: duties.filter((d) => !d.upcoming).length, href: "/exams/duties?show=past", active: past },
              ]
            : undefined
        }
        tabsLabel="My invigilation"
      />
      {shown.length === 0 ? (
        <SkyEmpty
          icon={<CalendarClock size={22} aria-hidden />}
          title={!staffId ? "Your login is not linked to a staff record" : past ? "No past duties" : "No exam duties coming up"}
          text={staffId ? undefined : "Ask the office to link it."}
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Paper</th>
                  <th>Your duty</th>
                  <th>With</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((d) => (
                  <tr key={d.scheduleId}>
                    <td className={x.day}>
                      <strong>{d.examDate ? formatIndiaDate(d.examDate) : "No date yet"}</strong>
                      <small>{[d.windowLabel, d.examDate && !past ? daysUntil(d.examDate, today) : null].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td className={x.subject}>
                      <strong>{d.courseTitle}</strong>
                      <small>{[d.examName, d.batchName].join(" · ")}</small>
                      {past
                        ? null
                        : d.notes.map((n) => (
                            <small key={n} className={x.look}>
                              {n}
                            </small>
                          ))}
                    </td>
                    <td data-label="Your duty">{d.roleLabel}</td>
                    <td data-label="With">{d.coInvigilators.length ? d.coInvigilators.join(", ") : "Nobody else"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </SkyPage>
  );
}
