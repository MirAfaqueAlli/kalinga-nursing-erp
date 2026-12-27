import { CheckCircle2, FileSpreadsheet } from "lucide-react";
import { redirect } from "next/navigation";

import { DuesList } from "@/components/fees/dues-list";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { DUES_HELD, DUES_HELD_PATH, DUES_PATH, DUES_VIEW, loadDues } from "@/lib/dues";
import { DUES_SHOW, DUES_SHOW_LABEL, duesQuery, filterDues, readDuesFilter } from "@/lib/dues-rules";
import { duesTabs } from "@/lib/dues-tabs";
import { listFeeHolds } from "@/lib/exams";
import { todayCollegeIso } from "@/lib/fees";

export const dynamic = "force-dynamic";

/** Every student with fees to pay, the longest overdue first. */
export default async function DuesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission([...DUES_VIEW, ...DUES_HELD])]);
  if (!hasAnyPermission(session, DUES_VIEW)) redirect(DUES_HELD_PATH);
  const today = todayCollegeIso();
  const [all, holds] = await Promise.all([loadDues(today), hasAnyPermission(session, DUES_HELD) ? listFeeHolds() : []]);
  const filter = readDuesFilter(sp, all);
  const rows = filterDues(all, filter, today);
  const query = duesQuery(filter);

  const options = <T extends number>(label: string, items: Array<[T, string]>) => [
    { value: "", label },
    ...[...new Map(items)].sort((a, b) => a[1].localeCompare(b[1])).map(([value, text]) => ({ value: String(value), label: text })),
  ];
  const inCourse = all.filter((x) => !filter.programmeId || x.programmeId === filter.programmeId);

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Dues"
        back={{ href: "/fees" }}
        tabsLabel="Dues"
        tabs={duesTabs(session, "list", { list: all.length, held: holds.length })}
        actions={
          rows.length > 0 ? (
            // A file, not a page: a plain link.
            <a href={`${DUES_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
              <FileSpreadsheet size={16} aria-hidden />
              Excel
            </a>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <LeaveFilter
        key={`filter:${query}`}
        action={DUES_PATH}
        hidden={{}}
        q={filter.q}
        searchPlaceholder="Find a student: name or number"
        selects={[
          {
            name: "show",
            label: "Which students",
            value: filter.show ?? "",
            options: [{ value: "", label: "All who have to pay" }, ...DUES_SHOW.map((x) => ({ value: x, label: DUES_SHOW_LABEL[x] }))],
          },
          {
            name: "programmeId",
            label: "Course",
            value: String(filter.programmeId ?? ""),
            options: options("All courses", all.map((x) => [x.programmeId, x.programmeName])),
          },
          { name: "yearNo", label: "Year", value: String(filter.yearNo ?? ""), options: options("All years", inCourse.map((x) => [x.yearNo, yearLabel(x.yearNo)])) },
          { name: "batchId", label: "Batch", value: String(filter.batchId ?? ""), options: options("All batches", inCourse.map((x) => [x.batchId, x.batchName])) },
        ]}
        clearHref={query ? DUES_PATH : null}
      />
      {rows.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<CheckCircle2 size={22} aria-hidden />} title={all.length === 0 ? "Nobody has fees to pay" : "No student here"} />
        </section>
      ) : (
        <DuesList key={`list:${query}`} rows={rows} today={today} canSend={hasPermission(session, "fees.reminder.send")} query={query} />
      )}
    </SkyPage>
  );
}
