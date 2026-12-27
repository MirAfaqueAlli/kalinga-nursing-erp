import { BookText, Home, Pencil, Phone, Plus, UserX } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact, Rows, Text, type RowItem } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { MyDocuments } from "@/components/students/my-documents";
import { StateDistrictFields } from "@/components/students/state-district-fields";
import { requirePermission } from "@/lib/auth";
import { addressText, type Address } from "@/lib/contact-change-rules";
import { listMyChanges, type ContactChange } from "@/lib/contact-changes";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { getProfileCheckForUser } from "@/lib/student-profile-check";
import { getStudentByUserId } from "@/lib/students";

import { askAddressChange, askContactChange, takeBackChange } from "../contact-actions";

const PATH = "/students/my-profile";
const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

/** The student's own record: short facts, contact details they can ask to change, and their documents. */
export default async function StudentMyProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("student.self.view");
  const { error, notice } = await searchParams;
  const [profile, check, docTypes] = await Promise.all([getStudentByUserId(session.userId), getProfileCheckForUser(session.userId), getMaster("document_type")]);
  if (!profile || !check) {
    return (
      <SkyPage>
        <SkyHero badge="Students" title="My Profile" />
        <SkyEmpty icon={<UserX size={22} aria-hidden />} title="This login isn't linked to a student yet" />
      </SkyPage>
    );
  }
  const changes = await listMyChanges(profile.studentId);
  const cur = profile.currentEnrollment;
  const guardian = profile.guardians.find((g) => g.isPrimary) ?? profile.guardians[0];

  /** The last thing asked for one detail, while it says something: with the office, or not accepted. */
  const lastOf = (kind: ContactChange["kind"], addressId: number | null) => {
    const last = changes?.find((x) => x.kind === kind && x.addressId === addressId);
    return last?.status === "accepted" ? undefined : last;
  };
  const detail = (p: { key: number; icon: ReactNode; name: string; now: string; last: ContactChange | undefined; asked: string; form: ReactNode; isNew?: boolean }): RowItem => {
    const waiting = p.last?.status === "waiting";
    return {
      key: p.key,
      isActive: true,
      icon: p.icon,
      name: p.name,
      sub: p.now,
      mid: p.last ? (
        <>
          <span className={`${sky.pill} ${waiting ? sky.pillAmber : sky.pillRed}`}>{waiting ? "With the office" : "Not accepted"}</span>
          <span>{waiting ? p.asked : p.last.decisionNote}</span>
        </>
      ) : null,
      actions:
        changes === null ? null : waiting ? (
          <form action={takeBackChange}>
            <input type="hidden" name="requestId" value={p.last!.requestId} />
            <SkySubmit className={ghostSmall} pendingLabel="…">
              Take back
            </SkySubmit>
          </form>
        ) : (
          <SkyDialogButton
            label={p.isNew ? "Add" : "Change"}
            icon={p.isNew ? <Plus size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
            className={ghostSmall}
            title={p.name}
            dialogClassName={a.wide}
          >
            {p.form}
          </SkyDialogButton>
        ),
    };
  };
  const addressForm = (addressId: number | null, now: Address | null) => (
    <KeepForm action={askAddressChange} submitLabel="Send to the office" pendingLabel="Sending…" className={r.dialogForm}>
      <input type="hidden" name="addressId" value={addressId ?? ""} />
      <div className={a.grid2}>
        <Text label="House / street" name="line1" value={now?.line1} maxLength={255} />
        <Text label="Village / town" name="village" value={now?.village} maxLength={150} />
        <Text label="Post office" name="postOffice" value={now?.postOffice} maxLength={150} />
        <Text label="PIN" name="pin" value={now?.pin} inputMode="numeric" maxLength={6} />
        <StateDistrictFields state={now?.state} district={now?.district} />
      </div>
    </KeepForm>
  );

  const contact = lastOf("contact", null);
  const newAddress = lastOf("address", null);
  const rows: RowItem[] = [
    detail({
      key: 0,
      icon: <Phone size={18} aria-hidden />,
      name: "Phone and email",
      now: [profile.phone ?? "No phone", profile.email ?? "No email"].join(" · "),
      last: contact,
      asked: contact ? [contact.phone, contact.email].filter(Boolean).join(" · ") : "",
      form: (
        <KeepForm action={askContactChange} submitLabel="Send to the office" pendingLabel="Sending…" className={r.dialogForm}>
          <div className={a.grid2}>
            <Text label="Phone" name="phone" value={profile.phone} inputMode="numeric" maxLength={20} />
            <Text label="Email" name="email" type="email" value={profile.email} maxLength={255} />
          </div>
        </KeepForm>
      ),
    }),
    ...profile.addresses.map((x) => {
      const last = lastOf("address", x.addressId);
      return detail({
        key: x.addressId,
        icon: <Home size={18} aria-hidden />,
        name: x.addressTypeLabel ?? "Address",
        now: addressText(x) || "—",
        last,
        asked: last ? addressText(last) : "",
        form: addressForm(x.addressId, x),
      });
    }),
    ...(profile.addresses.length === 0
      ? [
          detail({
            key: -1,
            icon: <Home size={18} aria-hidden />,
            name: "Address",
            now: "No address yet",
            last: newAddress,
            asked: newAddress ? addressText(newAddress) : "",
            form: addressForm(null, null),
            isNew: true,
          }),
        ]
      : []),
  ];

  return (
    <SkyPage>
      <SkyHero
        badge="Students"
        badgeText={profile.admissionNo}
        title="My Profile"
        actions={
          <Link href={`/students/${profile.studentId}/docbook`} className={`${sky.button} ${sky.ghost}`}>
            <BookText size={16} aria-hidden /> Docbook
          </Link>
        }
      />
      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />

      <div className={a.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {profile.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label="Name" value={profile.name} />
              <Fact label="Roll no." value={cur?.rollNo} />
              <Fact label="Batch" value={cur ? `${cur.batchName}${cur.sectionName ? `, section ${cur.sectionName}` : ""}` : null} />
              <Fact label="Year" value={cur ? String(cur.yearNo) : null} />
              <Fact label="Registration no." value={profile.councilEnrollmentNo} />
              <Fact label="Date of birth" value={profile.dob ? formatIndiaDate(profile.dob) : null} />
              <Fact label="Blood group" value={profile.bloodGroup} />
              <Fact label="Hostel" value={cur ? (cur.isHosteller ? "Hosteller" : "Day scholar") : null} />
              <Fact label="Father" value={profile.fatherName} />
              <Fact label="Mother" value={profile.motherName} />
              <Fact label="Guardian" value={guardian ? [guardian.name, guardian.phone ?? "no phone"].join(", ") : null} />
            </dl>
          </div>
        </section>
        <Rows title="How to reach me" emptyText="—" items={rows} />
        <MyDocuments
          items={check.check.items}
          documents={profile.documents.map((d) => ({ docId: d.docId, code: check.codeOf[d.docTypeId ?? 0] ?? null, title: d.docTypeLabel, fileUrl: d.fileUrl, verified: d.verified }))}
          types={docTypes.map((t) => ({ valueId: t.valueId, code: t.code, label: t.label }))}
          returnTo={PATH}
        />
      </div>
    </SkyPage>
  );
}
