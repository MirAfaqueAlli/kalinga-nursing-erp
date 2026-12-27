import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import s from "@/components/staff/staff.module.css";
import st from "@/components/students/students.module.css";
import { requirePermission } from "@/lib/auth";
import { changeLines } from "@/lib/contact-change-rules";
import { listToCheck, type ToCheckStudent } from "@/lib/contact-changes";
import { formatIndiaDate } from "@/lib/leave-rules";

import { decideContactChange, decideDocument } from "../contact-actions";

type Decide = typeof decideDocument;

/** The scan in the window, so it is read there. */
function Scan({ url, name }: { url: string; name: string }) {
  if (/\.(png|jpe?g|webp)$/i.test(url)) {
    return (
      <a href={url} target="_blank" rel="noreferrer" className={s.scan}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={name} loading="lazy" />
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost} ${sky.small} ${s.scanLink}`}>
      Open the file
    </a>
  );
}

function Buttons({ id, action, open, accept, title, example, children }: { id: number; action: Decide; open: string; accept: string; title: string; example: string; children: ReactNode }) {
  return (
    <>
      <SkyDialogButton label={open} className={`${sky.button} ${sky.primary} ${sky.small}`} title={title} dialogClassName={a.wide}>
        <KeepForm action={action} submitLabel={accept} pendingLabel="Saving…" cancelLabel="Close" className={r.dialogForm}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="decision" value="accept" />
          {children}
        </KeepForm>
      </SkyDialogButton>
      <SkyDialogButton label="Not good" className={`${sky.button} ${sky.ghost} ${sky.small}`} title={title}>
        <KeepForm action={action} submitLabel="Send back" pendingLabel="Saving…" danger className={r.dialogForm}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="decision" value="refuse" />
          <label className={r.field}>
            <span className={sky.label}>Why (the student sees it)</span>
            <input name="reason" required minLength={5} maxLength={300} placeholder={example} className={sky.input} autoComplete="off" />
          </label>
        </KeepForm>
      </SkyDialogButton>
    </>
  );
}

function Person({ x, sentAt, children, actions }: { x: ToCheckStudent; sentAt: string; children: ReactNode; actions: ReactNode }) {
  return (
    <li className={`${r.row} ${st.leaveRow}`}>
      <div className={r.who}>
        {x.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={x.photoUrl} alt="" className={a.photo} />
        ) : (
          <Avatar name={x.name} seed={x.studentId} size="lg" />
        )}
        <div className={st.cellText}>
          <Link href={`/students/directory/${x.studentId}`} className={`${r.name} ${a.nameLink}`}>
            {x.name}
          </Link>
          <span className={r.sub}>{[x.rollNo ?? x.admissionNo, x.batchName].filter(Boolean).join(" · ")}</span>
        </div>
      </div>
      <div className={`${r.mid} ${a.mid}`}>
        {children}
        <span>{formatIndiaDate(sentAt.slice(0, 10))}</span>
      </div>
      <div className={`${r.actions} ${st.rowActions}`}>{actions}</div>
    </li>
  );
}

/** Documents and new contact details from students, who waits longest first. */
export default async function StudentsToCheckPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  await requirePermission("student.profile.edit");
  const [{ error, notice }, { documents, changes, students, addresses }] = await Promise.all([searchParams, listToCheck()]);
  return (
    <SkyPage>
      <SkyHero back={{ href: "/students" }} badge="Students" title="To Check" />
      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />
      {documents.length + changes.length === 0 ? <SkyEmpty icon={<BadgeCheck size={22} aria-hidden />} title="Nothing to check" /> : null}
      <div className={a.stack}>
        {changes.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={`${a.cardHead} ${st.pad}`}>
              <h2>New phone, email or address</h2>
            </div>
            <ul className={r.list}>
              {changes.map((x) => {
                const who = students.get(x.studentId)!;
                const lines = changeLines(x, { phone: who.phone, email: who.email, address: x.addressId ? (addresses.get(x.addressId) ?? null) : null });
                return (
                  <Person
                    key={x.requestId}
                    x={who}
                    sentAt={x.createdAt}
                    actions={
                      <Buttons id={x.requestId} action={decideContactChange} open="Look" accept="Save it" title={who.name} example="e.g. This number doesn't answer">
                        <dl className={a.facts}>
                          {lines.flatMap((l) => [<Fact key={`${l.label}-was`} label={`${l.label} now`} value={l.from ?? "None"} wide />, <Fact key={l.label} label={`New ${l.label.toLowerCase()}`} value={l.to} wide />])}
                        </dl>
                        {x.email ? <p className={st.leaveGoes}>The student signs in with the new email too.</p> : null}
                      </Buttons>
                    }
                  >
                    {lines.map((l) => (
                      <strong key={l.label}>{l.to}</strong>
                    ))}
                  </Person>
                );
              })}
            </ul>
          </section>
        ) : null}
        {documents.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={`${a.cardHead} ${st.pad}`}>
              <h2>Documents</h2>
            </div>
            <ul className={r.list}>
              {documents.map((x) => {
                const who = students.get(x.studentId)!;
                return (
                  <Person
                    key={x.docId}
                    x={who}
                    sentAt={x.sentAt}
                    actions={
                      <Buttons id={x.docId} action={decideDocument} open="Look" accept="It is good" title={`${x.title} of ${who.name}`} example="e.g. The photo is not readable">
                        {x.number || x.note ? (
                          <dl className={a.facts}>
                            {x.number ? <Fact label="Number" value={x.number} /> : null}
                            {x.note ? <Fact label="Note" value={x.note} wide /> : null}
                          </dl>
                        ) : null}
                        {x.fileUrl ? <Scan url={x.fileUrl} name={x.title} /> : <p>No file: check the paper itself.</p>}
                      </Buttons>
                    }
                  >
                    <strong>{x.title}</strong>
                  </Person>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}
