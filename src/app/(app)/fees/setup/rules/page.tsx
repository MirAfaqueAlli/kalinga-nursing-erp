import f from "@/components/fees/fees.module.css";
import { DefaultPlanButton, DueButton, FineButton, PlanButton, StopFineButton, SwitchButton } from "@/components/fees/setup/setup-dialogs";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getLastLateFeeRun } from "@/lib/billing";
import { getDefaultPlan, getLateFineRule } from "@/lib/fee-set";
import { listPlans, listSessions, loadDueSettings, setupTabs } from "@/lib/fee-setup";
import { fineText, firstDueText, showInstalments } from "@/lib/fee-setup-rules";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** In how many parts the year is paid, the last dates, and the late fine. */
export default async function PaymentRulesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session, plans, usual, due, fine, run, sessions] = await Promise.all([
    searchParams,
    requireAnyPermission(["fees.plan.view", "fees.late_rule.view"]),
    listPlans(),
    getDefaultPlan(),
    loadDueSettings(),
    getLateFineRule(),
    getLastLateFeeRun(),
    listSessions(),
  ]);
  const can = (code: string) => hasPermission(session, code);
  const [editsPlans, editsRules] = [can("fees.plan.edit"), can("fees.late_rule.edit")];
  const today = todayCollegeIso();
  const year = sessions.find((s) => s.startDate && s.endDate && s.startDate <= today && today <= s.endDate) ?? sessions.find((s) => s.isCurrent) ?? null;
  const example =
    usual && year
      ? showInstalments({ lines: [{ headId: 1, amount: 12000, first: false }], types: [{ headId: 1, name: "", appliesTo: "all" }], hostel: false, plan: usual, due, year, today })
      : [];

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Fee Setup" back={{ href: "/fees" }} tabs={setupTabs(session, "rules")} tabsLabel="Fee Setup" />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <div className={f.stack}>
        {can("fees.plan.view") ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Ways to pay</h2>
              {editsPlans ? (
                <div className={f.rowButtons}>
                  {usual ? <DefaultPlanButton key={usual.planId} plans={plans.filter((p) => p.isActive)} now={usual.planId} /> : null}
                  <PlanButton />
                </div>
              ) : null}
            </div>
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${f.middle}`}>
                <thead>
                  <tr>
                    <th scope="col">Name</th>
                    <th scope="col">Instalments</th>
                    <th scope="col">Students</th>
                    {editsPlans ? <th scope="col"><span className={f.quietHead}>Actions</span></th> : null}
                  </tr>
                </thead>
                <tbody>
                  {plans.map((p) => (
                    <tr key={p.planId}>
                      <td>
                        <b>{p.name}</b>{" "}
                        {p.planId === usual?.planId ? <span className={`${sky.pill} ${sky.pillGreen}`}>New students get this</span> : null}
                        {p.isActive ? null : <span className={`${sky.pill} ${sky.pillGrey}`}>Switched off</span>}
                      </td>
                      <td data-label="Instalments">{p.count === 1 ? "All at once" : `${p.count}, ${p.months === 1 ? "every month" : `every ${p.months} months`}`}</td>
                      <td data-label="Students">{p.students}</td>
                      {editsPlans ? (
                        <td>
                          <div className={f.rowButtons}>
                            <PlanButton key={`${p.name}${p.count}${p.months}${p.students}`} plan={p} />
                            {p.planId === usual?.planId ? null : <SwitchButton kind="plan" id={p.planId} name={p.name} on={p.isActive} />}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
        {can("fees.late_rule.view") ? (
          <div className={f.counter}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Last dates</h2>
                {editsRules ? <DueButton key={`${due.rule.mode}${due.rule.offsetDays}${due.day}`} due={due} plan={usual} year={year} today={today} /> : null}
              </div>
              <div className={f.pad}>
                <dl className={`${f.facts} ${f.left}`}>
                  <dt>First instalment</dt>
                  <dd>{firstDueText(due.rule)}</dd>
                  <dt>The next ones</dt>
                  <dd>Day {due.day} of the month</dd>
                  {example.length > 0 ? (
                    <>
                      <dt>A bill given today</dt>
                      <dd>
                        {example.map((x) => (
                          <span key={x.due}>{formatIndiaDate(x.due)}</span>
                        ))}
                      </dd>
                    </>
                  ) : null}
                </dl>
              </div>
            </section>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>
                  Late fine <span className={`${sky.pill} ${fine ? sky.pillGreen : sky.pillGrey}`}>{fine ? "On" : "Off"}</span>
                </h2>
                {editsRules ? (
                  <div className={f.rowButtons}>
                    <FineButton key={fine?.ruleId ?? "off"} rule={fine} />
                    {fine ? <StopFineButton /> : null}
                  </div>
                ) : null}
              </div>
              <div className={f.pad}>
                {fine ? (
                  <dl className={`${f.facts} ${f.left}`}>
                    <dt>Rule</dt>
                    <dd>{fineText(fine)}</dd>
                    <dt>Counts from</dt>
                    <dd>{formatIndiaDate(fine.from)}</dd>
                    <dt>Last added</dt>
                    <dd>
                      {run?.summary.asOfDate
                        ? `${formatIndiaDate(run.summary.asOfDate)}: ${run.summary.invoicesFined ? `${run.summary.invoicesFined} ${run.summary.invoicesFined === 1 ? "bill" : "bills"}, ${rupees(run.summary.totalFineAdded ?? 0)}` : "nobody"}`
                        : "Not yet. It runs every morning."}
                    </dd>
                  </dl>
                ) : (
                  <p className={f.quiet}>Nobody is fined. Enter the college&rsquo;s own rule to begin.</p>
                )}
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </SkyPage>
  );
}
