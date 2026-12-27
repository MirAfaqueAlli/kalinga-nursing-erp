import { History, SearchX, Table2, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import t from "@/components/attendance/attendance.module.css";
import h from "@/components/hours/hours.module.css";
import { PartBars } from "@/components/hours/part-bars";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { REGISTER_PATH, ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import {
  BATCH_HOURS_PATH,
  findForHours,
  HOURS_PATH,
  HOURS_REPORT,
  loadHoursOverview,
  OLD_HOURS_PATH,
  studentHoursPath,
  type BatchHoursCard,
} from "@/lib/hours-sheet";

const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

function BatchCard({ b, seesAttendance }: { b: BatchHoursCard; seesAttendance: boolean }) {
  const href = `${BATCH_HOURS_PATH}?batchId=${b.batchId}`;
  const waiting = b.notMarked ? `${b.notMarked.classes} ${b.notMarked.classes === 1 ? "class" : "classes"}` : "";
  return (
    <section className={`${sky.card} ${sky.rise} ${h.batch}`}>
      <header>
        <div>
          <h2>
            <Link href={href}>{b.name}</Link>
          </h2>
          <small>{[b.yearTitle, students(b.students)].filter(Boolean).join(" · ")}</small>
        </div>
        <Link href={href} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
          Open
        </Link>
      </header>
      {b.parts.length === 0 ? (
        <p className={h.none}>No hours in the Curriculum for this year yet</p>
      ) : (
        <>
          <PartBars
            word="held"
            yearPassed={b.yearPassed}
            bars={b.parts.map((x) => ({ id: x.part.valueId, label: x.part.label, value: x.held, needed: x.needed }))}
          />
          <dl className={h.facts}>
            <div>
              <dt>Done by a student, on average</dt>
              <dd>{b.donePct === null ? "–" : `${b.donePct}%`}</dd>
            </div>
            <div>
              <dt>Students who missed hours</dt>
              <dd>{b.missed > 0 ? <Link href={`${href}&show=missed`}>{b.missed}</Link> : "None"}</dd>
            </div>
            {b.notMarked ? (
              <div className={h.wait}>
                <dt>Attendance not marked</dt>
                <dd>
                  {seesAttendance ? (
                    <Link href={`${REGISTER_PATH}?${new URLSearchParams({ batchId: String(b.batchId), month: b.notMarked.since.slice(0, 7) })}`}>{waiting}</Link>
                  ) : (
                    waiting
                  )}
                </dd>
              </div>
            ) : null}
          </dl>
        </>
      )}
    </section>
  );
}

/** How far each batch is with the hours of its year. */
export default async function HoursOverviewPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const session = await requireAnyPermission([HOURS_REPORT, "student.self.view"]);
  if (!hasPermission(session, HOURS_REPORT)) redirect("/hours/my");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const [{ batches, withoutBatch, mayAdd }, found] = await Promise.all([loadHoursOverview(session), q ? findForHours(session, q) : null]);
  const running = batches.filter((b) => b.students > 0);
  const empty = batches.filter((b) => b.students === 0);
  const tiles = [
    { href: BATCH_HOURS_PATH, title: "Batch Hours", line: "Every student, print or Excel", icon: Table2, show: true },
    { href: OLD_HOURS_PATH, title: "Old Hours", line: "Done before the ERP", icon: History, show: mayAdd },
  ].filter((x) => x.show);

  return (
    <SkyPage>
      <SkyHero badge="Hours" title="Hours Tracking" />
      <div className={h.find}>
        <LeaveFilter key={q} action={HOURS_PATH} hidden={{}} q={q} searchPlaceholder="Find a student" selects={[]} clearHref={q ? HOURS_PATH : null} />
      </div>
      {found ? (
        <section className={`${sky.card} ${sky.rise} ${t.day}`}>
          {found.length === 0 ? (
            <SkyEmpty icon={<SearchX size={22} aria-hidden />} title={`Nobody found for “${q}”`} />
          ) : (
            <ul className={`${t.short} ${t.scrolls}`}>
              {found.map((x) => (
                <li key={x.studentId}>
                  <Link href={studentHoursPath(x.studentId)}>
                    <span>
                      {x.name}
                      <small>{[x.rollNo ?? x.admissionNo, x.batchName].join(" · ")}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          <div className={`${a.tiles} ${sky.rise}`}>
            {tiles.map((x) => {
              const Icon = x.icon;
              return (
                <Link key={x.href} href={x.href} className={a.tile}>
                  <span className={a.tileIcon}>
                    <Icon size={20} strokeWidth={1.9} aria-hidden />
                  </span>
                  <strong>{x.title}</strong>
                  <small>{x.line}</small>
                </Link>
              );
            })}
          </div>
          {running.length === 0 ? (
            <SkyEmpty icon={<Users size={22} aria-hidden />} title={batches.length === 0 ? "No batch yet" : "No students yet"} />
          ) : (
            <div className={h.batches}>
              {running.map((b) => (
                <BatchCard key={b.batchId} b={b} seesAttendance={hasAnyPermission(session, ATTENDANCE_REPORT)} />
              ))}
            </div>
          )}
          {running.length > 0 && empty.length > 0 ? <p className={h.without}>No students yet: {empty.map((b) => b.name).join(", ")}</p> : null}
          {batches.length > 0 && withoutBatch.length > 0 ? <p className={h.without}>No batch yet: {withoutBatch.join(", ")}</p> : null}
        </>
      )}
    </SkyPage>
  );
}
