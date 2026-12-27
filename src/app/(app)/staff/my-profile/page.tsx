import { BadgeCheck, CalendarClock, GraduationCap, Pencil, Plus, UserX } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { ConfirmSubmit } from "@/components/sky/confirm-submit";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Actions, AddButton, Choose, Fact, Rows, Text } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import st from "@/components/students/students.module.css";
import { requirePermission } from "@/lib/auth";
import { formatIndiaDate, getStaffByUserId, todayKolkataIso } from "@/lib/leave";
import { GENDER_OPTIONS } from "@/lib/masters";
import { hasTeachingDetails } from "@/lib/staff-directory-rules";
import { getMyQualificationData } from "@/lib/staff-qualifications";
import { loadStaffService, totalExperience } from "@/lib/staff-service";

import { updateStaffProfile } from "../actions";
import { addMyQualification, removeMyQualification, requestCouncilRegChange, withdrawMyProfileRequest } from "../qualification-actions";

const FILES = "application/pdf,image/png,image/jpeg,image/webp";

const CHECKED: Record<string, { label: string; pill: string }> = {
  verified: { label: "Verified", pill: sky.pillGreen },
  pending: { label: "To be checked", pill: sky.pillAmber },
  rejected: { label: "Rejected", pill: sky.pillRed },
};

/** One's own staff record: contact details to change, council number and degrees for the Principal to check. */
export default async function MyProfilePage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("staff.self.view");
  const { error, notice } = await searchParams;
  const me = await getStaffByUserId(session.userId);
  if (!me) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/staff" }} badge="Staff" title="My Profile" />
        <SkyEmpty icon={<UserX size={22} />} title="This login isn't linked to a staff record" />
      </SkyPage>
    );
  }

  const [service, { profile, qualifications, requests }] = await Promise.all([loadStaffService(me.staffId), getMyQualificationData(me.staffId)]);
  const validTill = service.of.get(me.staffId)?.councilValidTill ?? null;
  const years = profile ? totalExperience({ before: profile.experienceYears, joinDate: me.joinDate, today: todayKolkataIso() }) : 0;
  const ofNumber = requests.filter((x) => x.fieldCode === "council_faculty_reg_no");
  const waiting = ofNumber.find((x) => x.status === "pending");
  const refused = ofNumber[0]?.status === "rejected" ? ofNumber[0] : undefined;
  const number = profile?.councilFacultyRegNo ?? null;
  const teaches = hasTeachingDetails(me.staffType) || number !== null || ofNumber.length > 0;
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={me.employeeCode}
        title="My Profile"
        actions={
          <>
            <Link href="/staff/my-leave" className={`${sky.button} ${sky.ghost}`}>
              <CalendarClock size={15} aria-hidden /> My Leave
            </Link>
            <SkyDialogButton
              label="Edit my details"
              icon={<Pencil size={15} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Edit my details"
              dialogClassName={a.wide}
            >
              <form action={updateStaffProfile} className={r.dialogForm}>
                <input type="hidden" name="staffId" value={me.staffId} />
                <div className={a.grid2}>
                  <Text label="Phone" name="phone" value={me.phone} inputMode="numeric" />
                  <Text label="Date of birth" name="dob" type="date" value={me.dob} />
                  <Choose label="Gender" name="gender" value={me.gender} options={GENDER_OPTIONS.map((g) => ({ value: g, label: g }))} />
                  <label>
                    <span className={sky.label}>New photo</span>
                    <input name="photoFile" type="file" accept="image/png,image/jpeg,image/webp" className={sky.input} />
                  </label>
                  <div className={a.span2}>
                    <Text label="Address" name="address" value={me.address} />
                  </div>
                </div>
                <Actions label="Save" pending="Saving…" />
              </form>
            </SkyDialogButton>
          </>
        }
      />
      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />

      <div className={a.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {me.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={me.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label="Name" value={me.name} />
              <Fact label="Post" value={me.designationTitle} />
              <Fact label="Joined on" value={me.joinDate ? formatIndiaDate(me.joinDate) : null} />
              <Fact label="Phone" value={me.phone} />
              <Fact label="Email" value={me.email} />
              <Fact label="Date of birth" value={me.dob ? formatIndiaDate(me.dob) : null} />
              <Fact label="Gender" value={me.gender} />
              {teaches ? (
                <>
                  <Fact label="Specialisation" value={profile?.specialization} />
                  <Fact label="Experience" value={years ? `${years} ${years === 1 ? "year" : "years"}` : null} />
                </>
              ) : null}
              <Fact label="Address" value={me.address} wide />
            </dl>
          </div>
        </section>

        {teaches ? (
          <Rows
            title="Council registration"
            emptyText="No registration number yet"
            add={
              waiting ? null : (
                <SkyDialogButton
                  label={number ? "Change" : "Add"}
                  icon={number ? <Pencil size={14} aria-hidden /> : <Plus size={15} aria-hidden />}
                  className={ghostSmall}
                  title={number ? "New registration number" : "Registration number"}
                >
                  <form action={requestCouncilRegChange} className={r.dialogForm}>
                    <Text label="Registration no." name="proposedValue" value={null} required maxLength={100} />
                    <label>
                      <span className={sky.label}>Certificate</span>
                      <input name="proofFile" type="file" required accept={FILES} className={sky.input} />
                    </label>
                    <Text label="Note (optional)" name="note" value={null} maxLength={500} />
                    <Actions label="Send" pending="Sending…" />
                  </form>
                </SkyDialogButton>
              )
            }
            items={[
              ...(number
                ? [
                    {
                      key: 0,
                      isActive: true,
                      icon: <BadgeCheck size={18} aria-hidden />,
                      name: number,
                      sub: validTill ? `Valid till ${formatIndiaDate(validTill)}` : "No end date recorded",
                    },
                  ]
                : []),
              ...(waiting
                ? [
                    {
                      key: waiting.requestId,
                      isActive: true,
                      icon: <BadgeCheck size={18} aria-hidden />,
                      name: waiting.proposedValue,
                      sub: `Sent on ${formatIndiaDate(waiting.createdAt.slice(0, 10))}`,
                      mid: <span className={`${sky.pill} ${sky.pillAmber}`}>To be checked</span>,
                      actions: (
                        <form action={withdrawMyProfileRequest}>
                          <input type="hidden" name="requestId" value={waiting.requestId} />
                          <SkySubmit className={ghostSmall} pendingLabel="…">
                            Take back
                          </SkySubmit>
                        </form>
                      ),
                    },
                  ]
                : []),
              ...(refused
                ? [
                    {
                      key: refused.requestId,
                      isActive: true,
                      icon: <BadgeCheck size={18} aria-hidden />,
                      name: refused.proposedValue,
                      sub: refused.decisionNote ?? "—",
                      mid: <span className={`${sky.pill} ${sky.pillRed}`}>Rejected</span>,
                    },
                  ]
                : []),
            ]}
          />
        ) : null}

        <Rows
          title="Qualifications"
          emptyText="No qualifications yet"
          add={
            <AddButton title="Add qualification">
              <form action={addMyQualification} className={r.dialogForm}>
                <Text label="Degree or course" name="degree" value={null} required maxLength={200} />
                <Text label="University or board" name="university" value={null} maxLength={255} />
                <Text label="Year passed" name="yearPassed" value={null} inputMode="numeric" pattern="[0-9]{4}" maxLength={4} />
                <label>
                  <span className={sky.label}>Certificate</span>
                  <input name="certificateFile" type="file" required accept={FILES} className={sky.input} />
                </label>
                <Actions label="Send" pending="Sending…" />
              </form>
            </AddButton>
          }
          items={qualifications.map((q) => {
            const state = CHECKED[q.status] ?? { label: q.status, pill: sky.pillGrey };
            return {
              key: q.qualId,
              isActive: true,
              icon: <GraduationCap size={18} aria-hidden />,
              name: q.degree,
              sub: [q.university, q.yearPassed].filter(Boolean).join(" · ") || "—",
              mid: (
                <>
                  <span className={`${sky.pill} ${state.pill}`}>{state.label}</span>
                  {q.status === "rejected" && q.rejectionReason ? <span>{q.rejectionReason}</span> : null}
                  {q.fileUrl ? (
                    <a href={q.fileUrl} target="_blank" rel="noreferrer" className={st.link}>
                      Certificate
                    </a>
                  ) : null}
                </>
              ),
              // A verified degree is changed only by the Principal or the admin.
              actions:
                q.status === "verified" ? null : (
                  <form action={removeMyQualification}>
                    <input type="hidden" name="qualId" value={q.qualId} />
                    <ConfirmSubmit title="Remove this qualification?" message={q.degree} confirmLabel="Remove" triggerClassName={ghostSmall}>
                      Remove
                    </ConfirmSubmit>
                  </form>
                ),
            };
          })}
        />
      </div>
    </SkyPage>
  );
}
