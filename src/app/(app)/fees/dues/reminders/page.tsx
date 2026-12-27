import { Mail } from "lucide-react";
import Link from "next/link";

import { switchRuleAction } from "@/app/(app)/fees/dues/actions";
import f from "@/components/fees/fees.module.css";
import { ReminderRuleButton } from "@/components/fees/reminder-rule";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { DUES_HELD, DUES_PATH, DUES_REMINDERS, DUES_REMINDERS_PATH, DUES_VIEW, loadDues, NEEDS_74 } from "@/lib/dues";
import { duesTabs } from "@/lib/dues-tabs";
import { listFeeHolds } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isSmsProviderConfigured } from "@/lib/messaging/providers";
import { ruleWords, whoWords } from "@/lib/reminder-rules";
import { lastReminderRun, listReminderRules, listSentReminders, SENT_WORDS } from "@/lib/reminders";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;
const PILL = { sent: sky.pillGreen, queued: sky.pillAmber, failed: sky.pillRed, cancelled: sky.pillGrey };

/** The reminders the ERP sends by itself, and everything that was sent. */
export default async function DuesRemindersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(DUES_REMINDERS)]);
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const how = sp.how === "auto" || sp.how === "manual" ? sp.how : null;
  const asked = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const load = (page: number) => listSentReminders({ q, how, limit: PER_PAGE, offset: (page - 1) * PER_PAGE });
  const [rules, last, first, dues, holds] = await Promise.all([
    listReminderRules(),
    lastReminderRun(),
    load(asked),
    hasAnyPermission(session, DUES_VIEW) ? loadDues() : [],
    hasAnyPermission(session, DUES_HELD) ? listFeeHolds() : [],
  ]);
  const pages = Math.max(1, Math.ceil(first.total / PER_PAGE));
  const page = Math.min(asked, pages);
  const { rows, total } = page === asked ? first : await load(page);
  const manages = hasPermission(session, "fees.reminder.manage");
  const sms = isSmsProviderConfigured();
  const pageHref = (n: number) => `${DUES_REMINDERS_PATH}?${new URLSearchParams({ ...(q ? { q } : {}), ...(how ? { how } : {}), page: String(n) })}`;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Dues"
        back={{ href: "/fees" }}
        tabsLabel="Dues"
        tabs={duesTabs(session, "reminders", { list: dues.length, held: holds.length })}
        actions={manages ? <ReminderRuleButton sms={sms} /> : null}
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <SkyBanner tone="error" message={last === "needs74" ? NEEDS_74 : undefined} />
      <div className={f.stack}>
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={st.head}>
            <div>
              <h2>Automatic reminders</h2>
              <small>
                Sent every morning at 9.
                {last && last !== "needs74"
                  ? ` Last: ${formatIndiaDate(last.day)}, ${last.students === 0 ? "nobody to remind" : `${last.students} ${last.students === 1 ? "student" : "students"}`}.`
                  : ""}
              </small>
            </div>
          </div>
          {rules.length === 0 ? (
            <SkyEmpty icon={<Mail size={22} aria-hidden />} title="No automatic reminder yet" />
          ) : (
            <ul className={f.lines}>
              {rules.map((r) => (
                <li key={r.ruleId} className={r.isActive ? undefined : f.offLine}>
                  <span>
                    {ruleWords(r.daysOffset)}
                    <small>
                      {whoWords(r.recipientTypes)}
                      {sms && r.channels.includes("sms") ? ", also by SMS" : ""}
                    </small>
                  </span>
                  <span className={`${sky.pill} ${r.isActive ? sky.pillGreen : sky.pillGrey}`}>{r.isActive ? "On" : "Off"}</span>
                  {manages ? (
                    <div className={f.actions}>
                      <ReminderRuleButton key={`${r.daysOffset}:${r.recipientTypes.join()}`} rule={r} sms={sms} />
                      <form action={switchRuleAction}>
                        <input type="hidden" name="ruleId" value={r.ruleId} />
                        <input type="hidden" name="on" value={r.isActive ? "0" : "1"} />
                        <button type="submit" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                          Switch {r.isActive ? "off" : "on"}
                        </button>
                      </form>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`${sky.card} ${sky.rise}`}>
          <div className={st.head}>
            <h2>Sent</h2>
          </div>
          <div className={f.filterRow}>
            <LeaveFilter
              key={`${q}:${how}`}
              action={DUES_REMINDERS_PATH}
              hidden={{}}
              q={q}
              searchPlaceholder="Find a student"
              selects={[
                {
                  name: "how",
                  label: "How it was sent",
                  value: how ?? "",
                  options: [
                    { value: "", label: "All" },
                    { value: "auto", label: "Automatic" },
                    { value: "manual", label: "By hand" },
                  ],
                },
              ]}
              clearHref={q || how ? DUES_REMINDERS_PATH : null}
              scroll={false}
            />
          </div>
          {rows.length === 0 ? (
            <SkyEmpty icon={<Mail size={22} aria-hidden />} title={q || how ? "None here" : "No reminder sent yet"} />
          ) : (
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${f.sent}`}>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Sent to</th>
                    <th scope="col">Reminder</th>
                    <th scope="col">When</th>
                    <th scope="col" aria-label="How it went" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => (
                    <tr key={x.logId}>
                      <td>
                        <Link href={`${DUES_PATH}/${x.studentId}`}>{x.studentName}</Link>
                        <small className={f.sub}>{x.numberText}</small>
                      </td>
                      <td>
                        {x.to}
                        <small className={f.sub}>{x.address}</small>
                      </td>
                      <td>{x.by}</td>
                      <td>
                        {formatIndiaDate(x.at.slice(0, 10))}, {x.at.slice(11, 16)}
                      </td>
                      <td>
                        <span className={`${sky.pill} ${PILL[x.status]}`}>{SENT_WORDS[x.status]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pages > 1 ? (
            <nav className={f.pages} aria-label="Pages">
              {page > 1 ? (
                <Link href={pageHref(page - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                  Back
                </Link>
              ) : (
                <span />
              )}
              <span>
                {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {total}
              </span>
              {page < pages ? (
                <Link href={pageHref(page + 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      </div>
    </SkyPage>
  );
}
