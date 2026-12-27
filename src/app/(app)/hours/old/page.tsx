import { Clock, Download, Upload, Users } from "lucide-react";
import Link from "next/link";

import t from "@/components/attendance/attendance.module.css";
import { NotMarkedNotice } from "@/components/hours/batch-bar";
import h from "@/components/hours/hours.module.css";
import { OldHoursForm } from "@/components/hours/old-hours-form";
import { OldSubjectsTable } from "@/components/hours/old-subjects-table";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { HOURS_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { BATCH_HOURS_PATH, HOURS_PATH, OLD_HOURS_PATH, openOldHours, yearTitle } from "@/lib/hours-sheet";
import { enteredFor, sinceText } from "@/lib/old-hours-rules";
import { ATTENDANCE_EDIT_LOCKED } from "@/lib/teaching-access";

import { saveOldHoursAction } from "../actions";

/**
 * Hours a batch did before the college used the ERP; added to what is counted from attendance.
 * First the subjects of a year, then one subject with a box per student.
 */
export default async function OldHoursPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; year?: string; ccId?: string }>;
}) {
  const session = await requireAnyPermission(["hours.record.edit", HOURS_EDIT_DEPARTMENT, ATTENDANCE_EDIT_LOCKED]);
  const { batches, open } = await openOldHours(session, await searchParams);
  if (!open) {
    return (
      <SkyPage>
        <SkyHero back={{ href: HOURS_PATH }} badge="Hours" title="Old Hours" />
        <SkyEmpty icon={<Users size={22} aria-hidden />} title="Only the batch coordinator, the Principal, the Vice-Principal and the admin can add old hours" />
      </SkyPage>
    );
  }
  const { batch, yearNos, yearNo, subjects, subject, students } = open;
  const query = { batchId: String(batch.batchId), year: String(yearNo) };
  const list = `${OLD_HOURS_PATH}?${new URLSearchParams(query)}`;
  const place = `${batch.batchId}:${yearNo}:${subject?.ccId}`;
  const entered = subjects.filter((x) => x.parts.some((p) => enteredFor(students, x.ccId, p.componentId) > 0)).length;
  return (
    <SkyPage>
      <SkyHero
        back={{ href: subject ? list : `${BATCH_HOURS_PATH}?batchId=${batch.batchId}` }}
        badge="Hours"
        badgeText={batch.name}
        title="Old Hours"
        text="Hours done before the ERP. They are added to the hours counted from attendance."
      />
      <LeaveFilter
        key={place}
        action={OLD_HOURS_PATH}
        hidden={{}}
        selects={[
          { name: "batchId", label: "Batch", value: String(batch.batchId), options: batches.map((b) => ({ value: String(b.batchId), label: b.name })) },
          { name: "year", label: "Year of study", value: String(yearNo), options: yearNos.map((n) => ({ value: String(n), label: yearTitle(n) })) },
          {
            name: "ccId",
            label: "Subject",
            value: subject ? String(subject.ccId) : "",
            options: [{ value: "", label: "All subjects" }, ...subjects.map((x) => ({ value: String(x.ccId), label: x.title }))],
          },
        ]}
        clearHref={null}
      />
      {subjects.length === 0 || students.length === 0 ? (
        <SkyEmpty
          icon={<Clock size={22} aria-hidden />}
          title={students.length === 0 ? "No students yet" : "No hours in the Curriculum for this year yet"}
        />
      ) : subject ? (
        <>
          <NotMarkedNotice text={sinceText(subject.parts)} href={null} link="" />
          <section className={`${sky.card} ${sky.rise} ${h.card}`}>
            <OldHoursForm
              key={place}
              place={{ batchId: batch.batchId, yearNo }}
              subject={subject}
              students={students}
              save={saveOldHoursAction}
            />
          </section>
        </>
      ) : (
        <>
          <div className={t.bar}>
            <h2>
              {subjects.length} {subjects.length === 1 ? "subject" : "subjects"}, {entered} with old hours
            </h2>
            <span className={t.push} />
            <a href={`${OLD_HOURS_PATH}/sheet?${new URLSearchParams(query)}`} className={`${sky.button} ${sky.ghost} ${sky.small}`} download>
              <Download size={15} aria-hidden /> Download Excel sheet
            </a>
            <Link href={`${OLD_HOURS_PATH}/upload?${new URLSearchParams(query)}`} className={`${sky.button} ${sky.primary} ${sky.small}`}>
              <Upload size={15} aria-hidden /> Upload Excel
            </Link>
          </div>
          <section className={`${sky.card} ${sky.rise} ${h.card} ${h.first}`}>
            <OldSubjectsTable subjects={subjects} students={students} href={(ccId) => `${list}&ccId=${ccId}`} />
          </section>
        </>
      )}
    </SkyPage>
  );
}
