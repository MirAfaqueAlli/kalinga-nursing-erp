import { CalendarDays, Copy } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import f from "@/components/fees/fees.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { feeHref, findCopy, listSessions, loadSetupYear, SETUP_PATH, setupTabs } from "@/lib/fee-setup";
import { rupees } from "@/lib/fees-overview-rules";

export const dynamic = "force-dynamic";

/** The fee of every course and year of study, set or not. */
export default async function FeeSetupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session, sessions] = await Promise.all([
    searchParams,
    requireAnyPermission(["fees.structure.view", "fees.head.view", "fees.plan.view", "fees.late_rule.view"]),
    listSessions(),
  ]);
  const tabs = setupTabs(session, "fees");
  if (!hasPermission(session, "fees.structure.view")) redirect(tabs[0].href!);
  const open = sessions.find((s) => String(s.ayId) === sp.year) ?? sessions.find((s) => s.isCurrent) ?? sessions.at(-1);
  const adds = hasPermission(session, "fees.structure.add");
  const [rows, copy] = await Promise.all([open ? loadSetupYear(open.ayId) : [], open && adds ? findCopy(sessions, open) : null]);

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Fee Setup"
        back={{ href: "/fees" }}
        tabs={tabs}
        tabsLabel="Fee Setup"
        actions={
          copy ? (
            <Link href={`${SETUP_PATH}/copy?from=${copy.from.ayId}&to=${copy.to.ayId}`} className={`${sky.button} ${sky.ghost}`}>
              <Copy size={16} aria-hidden />
              Copy {copy.from.label} to {copy.to.label}
            </Link>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      {!open ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<CalendarDays size={22} aria-hidden />} title="No academic year yet" text="Add the academic year first." />
        </section>
      ) : (
        <>
          <nav className={`${sky.chips} ${f.years}`} aria-label="Academic year">
            {[...sessions].reverse().map((s) => (
              <Link key={s.ayId} href={`${SETUP_PATH}?year=${s.ayId}`} aria-current={s.ayId === open.ayId ? "page" : undefined} className={`${sky.chip} ${s.ayId === open.ayId ? sky.chipActive : ""}`}>
                {s.label}
              </Link>
            ))}
          </nav>
          <section className={`${sky.card} ${sky.rise}`}>
            {rows.length === 0 ? (
              <SkyEmpty icon={<CalendarDays size={22} aria-hidden />} title="No course yet" text="Add the courses in Core Setup first." />
            ) : (
              <div className={sky.tableWrap}>
                <table className={`${sky.table} ${f.opens} ${f.setup}`}>
                  <thead>
                    <tr>
                      <th scope="col">Course and year</th>
                      <th scope="col" className={sky.num}>Day student</th>
                      <th scope="col" className={sky.num}>Hostel student</th>
                      <th scope="col" className={sky.num}>Students with the bill</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => {
                      const slot = { programmeId: r.course.programmeId, yearNo: r.yearNo, ayId: open.ayId };
                      const name = `${r.course.name}, ${yearLabel(r.yearNo)}`;
                      return (
                        <tr key={`${r.course.programmeId}:${r.yearNo}`}>
                          <td className={f.whoCell}>{r.fee || adds ? <Link href={feeHref(slot)}>{name}</Link> : <b>{name}</b>}</td>
                          {r.fee ? (
                            <>
                              <td className={sky.num} data-label="Day student">{rupees(r.fee.day)}</td>
                              <td className={sky.num} data-label="Hostel student">{rupees(r.fee.hostel)}</td>
                            </>
                          ) : (
                            <td className={sky.num} colSpan={2} data-label="Fee">
                              <span className={`${sky.pill} ${sky.pillAmber}`}>Not set</span>
                            </td>
                          )}
                          <td className={sky.num} data-label="Students with the bill">
                            {r.students}
                            {r.older > 0 ? <small className={f.sub}>{r.older} on older amounts</small> : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </SkyPage>
  );
}
