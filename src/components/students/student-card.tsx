import { CalendarCheck, Clock, Wallet } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact } from "@/components/sky/record";
import { formatIndiaDate } from "@/lib/leave-rules";
import type { getStudent } from "@/lib/students";

type Profile = NonNullable<Awaited<ReturnType<typeof getStudent>>>;

/** Part of a student's record: who it is and whom to call; for the Accountant also the family and the address. */
export function StudentCard({
  profile,
  studied,
  attendanceHref,
  hoursHref,
  feesHref,
  withFamily,
  withExam,
}: {
  profile: Profile;
  studied: Profile["currentEnrollment"];
  attendanceHref: string | null;
  hoursHref: string | null;
  feesHref: string | null;
  withFamily: boolean;
  /** What an exam needs of a student. */
  withExam: boolean;
}) {
  const guardians = profile.guardians.filter((g) => g.isActive);
  const guardian = guardians.find((g) => g.isPrimary) ?? guardians[0];
  // The main guardian first; a teacher sees only that one.
  const shown = withFamily ? [...guardians].sort((x, y) => Number(y.isPrimary) - Number(x.isPrimary)) : guardian ? [guardian] : [];
  const addresses = withFamily ? profile.addresses.filter((x) => x.isActive) : [];
  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students/directory" }}
        badge="Students"
        badgeText={profile.admissionNo}
        title={profile.name}
        actions={
          <>
            {attendanceHref ? (
              <Link href={attendanceHref} className={`${sky.button} ${sky.ghost}`}>
                <CalendarCheck size={15} aria-hidden /> Attendance
              </Link>
            ) : null}
            {hoursHref ? (
              <Link href={hoursHref} className={`${sky.button} ${sky.ghost}`}>
                <Clock size={15} aria-hidden /> Hours
              </Link>
            ) : null}
            {feesHref ? (
              <Link href={feesHref} className={`${sky.button} ${sky.primary}`}>
                <Wallet size={15} aria-hidden /> Fees
              </Link>
            ) : null}
          </>
        }
      />
      <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
        <div className={a.profile}>
          {profile.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.photoUrl} alt="" className={a.bigPhoto} />
          ) : (
            <div className={a.noPhoto}>No photo</div>
          )}
          <dl className={a.facts}>
            <Fact label="Roll no." value={studied?.rollNo} />
            <Fact label="Batch" value={studied?.batchName} />
            <Fact label="Year" value={studied ? String(studied.yearNo) : null} />
            {studied?.sectionName ? <Fact label="Section" value={studied.sectionName} /> : null}
            {withExam ? (
              <>
                <Fact label="Registration no." value={profile.councilEnrollmentNo} />
                <Fact label="Date of birth" value={profile.dob ? formatIndiaDate(profile.dob) : null} />
                <Fact label="Category" value={profile.category} />
              </>
            ) : null}
            <Fact label="Phone" value={profile.phone} />
            {withFamily ? (
              <>
                <Fact label="Hostel" value={studied ? (studied.isHosteller ? "Hosteller" : "Day scholar") : null} />
                <Fact label="Email" value={profile.email} />
                <Fact label="Father" value={profile.fatherName} />
                <Fact label="Mother" value={profile.motherName} />
              </>
            ) : null}
            {shown.length === 0 ? <Fact label="Guardian" value={null} /> : null}
            {shown.map((g) => (
              <Fact
                key={g.guardianId}
                label={g.relationLabel ? `Guardian (${g.relationLabel})` : "Guardian"}
                value={[g.name, g.phone ?? "no phone"].join(", ")}
              />
            ))}
            {addresses.map((x) => (
              <Fact
                key={x.addressId}
                label={x.addressTypeLabel ?? "Address"}
                value={[x.line1, x.village, x.postOffice, x.district, x.state, x.pin].filter(Boolean).join(", ")}
                wide
              />
            ))}
          </dl>
        </div>
      </section>
    </SkyPage>
  );
}
