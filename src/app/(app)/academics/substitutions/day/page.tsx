import { and, eq, inArray } from "drizzle-orm";
import { CalendarCheck } from "lucide-react";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import { DayField } from "@/components/academics/cover-forms";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import { db } from "@/db";
import { courseOffering, institution, staff, substitution } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { COVER_PATH, coverScope, coverTime, coverWhere, listCovers, MY_COVERS, nowIndia } from "@/lib/class-cover";
import { whyNoClasses } from "@/lib/days-off";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { getIsoDayOfWeek, weekdayLabel } from "@/lib/timetable-rules";

/** Who takes whose classes on one day, for the notice board. */
export default async function SubstituteDayPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const session = await requirePermission("academics.substitution.view");
  const sp = await searchParams;
  const now = nowIndia();
  const date = sp.date && isValidIsoDate(sp.date) ? sp.date : now.date;
  const [{ arranges, batchIds }, [me], [inst]] = await Promise.all([
    coverScope(session),
    db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, session.userId)).limit(1),
    db.select({ name: institution.name }).from(institution).limit(1),
  ]);
  if (!arranges && me) redirect(MY_COVERS);
  const [covers, off] = await Promise.all([
    listCovers({
      where: and(
        eq(substitution.subDate, date),
        batchIds ? inArray(courseOffering.batchId, batchIds.length > 0 ? batchIds : [0]) : undefined,
      ),
    }),
    whyNoClasses(date, null),
  ]);
  // A class its own teacher takes after all needs no notice.
  const rows = covers.filter((x) => x.status !== "cancelled" && x.status !== "not_needed");
  const day = `${weekdayLabel(getIsoDayOfWeek(date))}, ${formatIndiaDate(date)}`;

  return (
    <SkyPage>
      <div className={c.noPrint}>
        <SkyHero
          back={{ href: COVER_PATH }}
          badge="Substitute Teachers"
          title="Day list"
          actions={
            <>
              <DayField key={date} action={`${COVER_PATH}/day`} value={date} />
              {rows.length > 0 ? <PrintButton doc="timetable" /> : null}
            </>
          }
        />
      </div>
      {rows.length === 0 ? (
        <SkyEmpty
          icon={<CalendarCheck size={22} aria-hidden />}
          title={off ? `No classes on ${day}: ${off}` : `No substitute teachers on ${day}`}
        />
      ) : (
        <section className={`${sky.card} ${sky.rise} ${c.sheet}`}>
          <div className={c.dayTitle}>
            {inst?.name ? <p>{inst.name}</p> : null}
            <h2>Substitute teachers, {day}</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${c.dayTable}`}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Class</th>
                  <th>Subject</th>
                  <th>Teacher away</th>
                  <th>Substitute</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.subId}>
                    <td data-label="Time">{coverTime(x)}</td>
                    <td data-label="Class">{coverWhere(x)}</td>
                    <td data-label="Subject">{x.title}</td>
                    <td data-label="Teacher away">{x.teacherName ?? "–"}</td>
                    <td data-label="Substitute">
                      {x.status === "accepted" ? (
                        <strong>{x.substituteName}</strong>
                      ) : x.status === "not_held" ? (
                        "Class not held"
                      ) : x.status === "assigned" ? (
                        <span className={c.missing}>{x.substituteName} (not confirmed)</span>
                      ) : (
                        <span className={c.missing}>Not arranged yet</span>
                      )}
                    </td>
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
