import { FileText } from "lucide-react";

import { AccountFigures, BillCard, InstalmentsCard, PaymentsCard } from "@/components/fees/account-cards";
import f from "@/components/fees/fees.module.css";
import { YearChips } from "@/components/fees/year-chips";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { getActiveStudentEnrollmentForUser, getStudentFeeAccount } from "@/lib/billing";
import { listCounterYears } from "@/lib/counter";
import { yearLabel } from "@/lib/counter-rules";
import { todayCollegeIso } from "@/lib/fees";

export const dynamic = "force-dynamic";

/** A student's own bill, last dates and receipts, year by year. */
export default async function MyFeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requirePermission("student.self.view")]);
  const mine = await getActiveStudentEnrollmentForUser(session.userId);
  const current = mine ? await getStudentFeeAccount(mine.enrollmentId) : null;
  // Only their own years can be opened.
  const years = current ? await listCounterYears(current.enrollment.studentId) : [];
  const other = years.find((y) => String(y.enrollmentId) === sp.year && y.enrollmentId !== mine?.enrollmentId);
  const account = other ? await getStudentFeeAccount(other.enrollmentId) : current;
  const en = account?.enrollment;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="My Fees"
        text={en ? `${en.programmeName}, ${yearLabel(en.yearNo)}, ${en.ayLabel}. Fees are paid at the college office.` : undefined}
      />
      {en ? (
        <div className={f.years}>
          <YearChips years={years} open={en.enrollmentId} href={(id) => `/fees/my?year=${id}`} label="My years" />
        </div>
      ) : null}
      {!account?.invoice ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<FileText size={22} aria-hidden />} title="No fees yet" text="The college office has not given the fees of this year yet." />
        </section>
      ) : (
        <>
          <AccountFigures account={account} />
          <div className={f.counter}>
            <InstalmentsCard account={account} today={todayCollegeIso()} />
            <div className={f.stack}>
              <PaymentsCard account={account} />
              <BillCard account={account} />
            </div>
          </div>
        </>
      )}
    </SkyPage>
  );
}
