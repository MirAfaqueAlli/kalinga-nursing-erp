import { Phone } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { addNoteAction } from "@/app/(app)/fees/dues/actions";
import f from "@/components/fees/fees.module.css";
import { SendReminderButton } from "@/components/fees/send-reminder";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { STUDENT_PAGES } from "@/lib/student-access-rules";
import { yearLabel } from "@/lib/counter-rules";
import { DUES_NOTE, DUES_PATH, DUES_VIEW, listFollowups, loadDueItems, loadDues, loadPeople } from "@/lib/dues";
import { paiseToRupees } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { FEES_STUDENTS, FEES_STUDENTS_PATH } from "@/lib/fees-overview";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { whenText } from "@/lib/reminder-rules";
import { listSentReminders, SENT_WORDS } from "@/lib/reminders";

export const dynamic = "force-dynamic";

/** One student who has to pay: what, whom to call, what they said, and the reminders sent. */
export default async function DuesStudentPage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ studentId }, sp, session] = await Promise.all([params, searchParams, requireAnyPermission(DUES_VIEW)]);
  const id = Number(studentId);
  if (!/^\d+$/.test(studentId) || !Number.isSafeInteger(id)) notFound();
  const today = todayCollegeIso();
  const [people, items, dues, notes, sent] = await Promise.all([
    loadPeople([id]),
    loadDueItems([id]),
    loadDues(today),
    listFollowups(id),
    listSentReminders({ studentId: id, limit: 20 }),
  ]);
  const person = people.get(id);
  if (!person) notFound();
  const row = dues.find((x) => x.studentId === id);
  const list = items.get(id) ?? [];
  const opensFees = hasAnyPermission(session, FEES_STUDENTS);
  const contacts = [
    { key: "s", name: person.name, relation: "Student", phone: person.phone, email: person.email },
    ...person.guardians.map((g, i) => ({ key: `g${i}`, name: g.name, relation: g.relation ?? "Guardian", phone: g.phone, email: g.email })),
  ];

  return (
    <SkyPage>
      <SkyHero
        badge="Dues"
        title={person.name}
        text={row ? `${row.programmeName}, ${yearLabel(row.yearNo)} · ${row.numberText}` : person.admissionNo}
        back={{ href: DUES_PATH }}
        actions={
          row ? (
            <>
              {hasPermission(session, "fees.reminder.send") ? <SendReminderButton studentId={id} /> : null}
              {hasPermission(session, "fees.payment.collect") ? (
                <Link href={`/fees/counter?enrollmentId=${row.payEnrollmentId}`} className={`${sky.button} ${sky.primary}`}>
                  Collect fees
                </Link>
              ) : null}
            </>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <div className={f.counter}>
        <div className={f.stack}>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>To pay</h2>
              {opensFees && row ? (
                <Link href={`${FEES_STUDENTS_PATH}/${row.payEnrollmentId}`} className={st.link}>
                  Open the bill
                </Link>
              ) : null}
            </div>
            <ul className={f.lines}>
              {list.map((x, i) => (
                <li key={x.installmentId ?? `x${i}`}>
                  <span>
                    {x.label}
                    {x.dueDate ? (
                      <small className={x.dueDate < today ? f.late : undefined}>
                        {formatIndiaDate(x.dueDate)}, {whenText(x.dueDate, today)}
                      </small>
                    ) : null}
                  </span>
                  <b>{rupees(paiseToRupees(x.amountPaise))}</b>
                </li>
              ))}
              <li className={f.total}>
                <span>{row ? "Together" : "Nothing to pay"}</span>
                <b>{rupees(row?.totalDue ?? 0)}</b>
              </li>
            </ul>
          </section>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Contact</h2>
              {hasAnyPermission(session, STUDENT_PAGES) ? (
                <Link href={`/students/directory/${id}`} className={st.link}>
                  Open the profile
                </Link>
              ) : null}
            </div>
            <ul className={f.lines}>
              {contacts.map((x) => (
                <li key={x.key}>
                  <span>
                    {x.name}
                    <small>
                      {x.relation}
                      {x.email?.trim() ? `, ${x.email.trim()}` : ", no email"}
                    </small>
                  </span>
                  {x.phone?.trim() ? (
                    <a href={`tel:${x.phone.replace(/[^\d+]/g, "")}`} className={f.call}>
                      <Phone size={14} aria-hidden />
                      {x.phone.trim()}
                    </a>
                  ) : (
                    <small>No phone</small>
                  )}
                </li>
              ))}
              {person.guardians.length === 0 ? (
                <li>
                  <span className={f.never}>No guardian in the profile</span>
                </li>
              ) : null}
            </ul>
          </section>
        </div>
        <div className={f.stack}>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Notes</h2>
              {notes !== null && hasAnyPermission(session, DUES_NOTE) ? (
                <SkyDialogButton label="Add a note" title="Add a note" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                  <KeepForm action={addNoteAction} submitLabel="Save" pendingLabel="Saving…">
                    <input type="hidden" name="studentId" value={id} />
                    <div className={f.fields}>
                      <div>
                        <label className={sky.label} htmlFor="note">
                          What did they say?
                        </label>
                        <textarea id="note" name="note" className={sky.textarea} rows={3} maxLength={500} />
                      </div>
                      <div>
                        <label className={sky.label} htmlFor="promisedOn">
                          Promised to pay by <span className={sky.optional}>(optional)</span>
                        </label>
                        <input id="promisedOn" name="promisedOn" type="date" min={today} className={sky.input} />
                      </div>
                    </div>
                  </KeepForm>
                </SkyDialogButton>
              ) : null}
            </div>
            <ul className={f.lines}>
              {notes?.length ? (
                notes.map((x) => (
                  <li key={x.followupId}>
                    <span>
                      {x.note}
                      <small>
                        {formatIndiaDate(x.at.slice(0, 10))}, {x.by}
                      </small>
                    </span>
                    {x.promisedOn ? <b>By {formatIndiaDate(x.promisedOn)}</b> : null}
                  </li>
                ))
              ) : (
                <li>
                  <span className={f.never}>{notes === null ? "Notes start after database change 74 is run." : "No note yet"}</span>
                </li>
              )}
            </ul>
          </section>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Reminders sent</h2>
            </div>
            <ul className={f.lines}>
              {sent.rows.length > 0 ? (
                sent.rows.map((x) => (
                  <li key={x.logId}>
                    <span>
                      {x.to}
                      <small>
                        {formatIndiaDate(x.at.slice(0, 10))}, {x.by}
                      </small>
                    </span>
                    <small className={x.status === "failed" ? f.late : undefined}>{SENT_WORDS[x.status]}</small>
                  </li>
                ))
              ) : (
                <li>
                  <span className={f.never}>None yet</span>
                </li>
              )}
            </ul>
          </section>
        </div>
      </div>
    </SkyPage>
  );
}
