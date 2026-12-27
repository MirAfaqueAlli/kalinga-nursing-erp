import Link from "next/link";

import { inputCls, labelCls, primaryBtn } from "@/components/clinical/training-ui";
import { ShiftHoursFields } from "@/components/clinical/shift-hours-fields";
import { CourseSupervisorFields } from "@/components/clinical/supervisor-fields";
import { ErrorBanner, PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getShiftOptions,
  getStaffIdForUser,
  listBatchOptions,
  listCourseOptionsForBatch,
  listSectionOptions,
  listSupervisorOptions,
} from "@/lib/clinical";
import { isMouUsableForPostings } from "@/lib/clinical-rules";
import { getActiveClinicalAreas } from "@/lib/clinical-setup";
import { clinicalEmailsOn } from "@/lib/clinical-notify";
import { canPlanForBatch, POSTING_DEPARTMENT, POSTING_MANAGE } from "@/lib/clinical-training-rules";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { listClinicalTeachers } from "@/lib/subjects";

import { createRotationAction } from "../../training-actions";

export const dynamic = "force-dynamic";

export default async function NewRotationPage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; error?: string }>;
}) {
  const session = await requireAnyPermission(["clinical.posting.coordinate", POSTING_MANAGE, POSTING_DEPARTMENT]);
  const sp = await searchParams;
  const hasOwn = hasPermission(session, "clinical.posting.coordinate");
  const [allBatches, staffId, manageScope] = await Promise.all([
    listBatchOptions(),
    getStaffIdForUser(session.userId),
    getDepartmentScope(session, { any: POSTING_MANAGE, own: POSTING_DEPARTMENT }),
  ]);
  const batches = allBatches.filter((b) =>
    !b.passedOut &&
    canPlanForBatch({
      hasAny: deptInScope(manageScope, b.deptId),
      hasOwn,
      staffId,
      coordinatorStaffId: b.coordinatorStaffId,
    }),
  );
  const batch = batches.find((b) => b.batchId === Number(sp.batchId)) ?? null;

  if (!batch) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader
          title="New Clinical Rotation"
          description="Step 1 of 2: choose the class to post."
          backHref="/clinical/rotations"
        />
        <ErrorBanner message={sp.error} />
        {batches.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            {manageScope.all
              ? "There is no active batch to post."
              : manageScope.deptIds.size > 0
                ? "There is no active batch you coordinate or in a department you head."
                : "You are not the coordinator of any active batch. The office sets a batch's coordinator under Admissions → Batches & Sections."}
          </div>
        ) : (
          <form method="GET" className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <label htmlFor="batchId" className={labelCls}>
                Batch
              </label>
              <select id="batchId" name="batchId" required className={inputCls} defaultValue="">
                <option value="" disabled>
                  Choose a batch…
                </option>
                {batches.map((b) => (
                  <option key={b.batchId} value={b.batchId}>
                    {b.name} ({b.programmeName})
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={primaryBtn}>
              Continue
            </button>
          </form>
        )}
      </div>
    );
  }

  const [areas, sections, courses, supervisors, clinicalTeachers, shifts, emailsOn] = await Promise.all([
    getActiveClinicalAreas(),
    listSectionOptions(batch.batchId),
    listCourseOptionsForBatch(batch.batchId),
    listSupervisorOptions(),
    listClinicalTeachers(batch.batchId),
    getShiftOptions(),
    clinicalEmailsOn(),
  ]);
  const usable = areas.filter((a) => isMouUsableForPostings(a.mou.status));
  const blocked = areas.length - usable.length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New Clinical Rotation"
        description={`Step 2 of 2: post ${batch.name} to a ward.`}
        backHref="/clinical/rotations/new"
      />
      <ErrorBanner message={sp.error} />

      {usable.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          No clinical area is available: every area needs an active hospital with a current MoU.{" "}
          <Link href="/clinical/hospitals" className="font-medium underline">
            Set up hospitals and areas
          </Link>
          .
        </div>
      ) : (
        <form action={createRotationAction} className="space-y-5 rounded-xl border border-slate-200 bg-white p-5">
          <input type="hidden" name="batchId" value={batch.batchId} />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="areaId" className={labelCls}>
                Clinical area / ward
              </label>
              <select id="areaId" name="areaId" required className={inputCls} defaultValue="">
                <option value="" disabled>
                  Choose a ward…
                </option>
                {usable.map((a) => (
                  <option key={a.areaId} value={a.areaId}>
                    {a.hospitalName} — {a.name}
                    {a.specialty ? ` (${a.specialty})` : ""} · {a.studentCapacity} seats
                  </option>
                ))}
              </select>
              {blocked > 0 ? (
                <p className="mt-1 text-xs text-slate-500">
                  {blocked} area{blocked === 1 ? " is" : "s are"} hidden because the hospital&apos;s MoU is
                  expired, missing or not yet started. The MoU must also cover the whole rotation.
                </p>
              ) : (
                <p className="mt-1 text-xs text-slate-500">The hospital&apos;s MoU must cover the whole rotation.</p>
              )}
            </div>

            <div>
              <label htmlFor="startDate" className={labelCls}>
                Start date
              </label>
              <input id="startDate" name="startDate" type="date" required className={inputCls} />
            </div>
            <div>
              <label htmlFor="endDate" className={labelCls}>
                End date
              </label>
              <input id="endDate" name="endDate" type="date" required className={inputCls} />
            </div>

            <div>
              <label htmlFor="sectionId" className={labelCls}>
                Section
              </label>
              <select id="sectionId" name="sectionId" className={inputCls} defaultValue="">
                <option value="">Whole batch</option>
                {sections.map((s) => (
                  <option key={s.sectionId} value={s.sectionId}>
                    Section {s.name}
                  </option>
                ))}
              </select>
            </div>

            <CourseSupervisorFields
              courses={courses}
              supervisors={supervisors}
              clinicalTeachers={clinicalTeachers}
              hint={`The supervisor marks duty attendance and verifies log entries.${emailsOn ? " They are emailed the rotation's details." : ""}`}
            />

            <ShiftHoursFields shifts={shifts} defaultHours={6} required />
            <div>
              <label htmlFor="hoursRequired" className={labelCls}>
                Hours required per student
              </label>
              <input
                id="hoursRequired"
                name="hoursRequired"
                type="number"
                min="0"
                max="5000"
                step="1"
                placeholder="Auto: duty days × hours per day"
                className={inputCls}
              />
              <p className="mt-1 text-xs text-slate-500">Leave blank to count Monday–Saturday duty days.</p>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="remarks" className={labelCls}>
                Remarks
              </label>
              <input id="remarks" name="remarks" maxLength={500} className={inputCls} />
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              name="postWholeClass"
              defaultChecked
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
            />
            <span>
              Post every active student of this class now. Students who already have a posting on these dates,
              or who would exceed the ward&apos;s capacity, are skipped and listed.
              {emailsOn ? " The students posted and the supervisor are emailed." : ""}
            </span>
          </label>

          <button type="submit" className={primaryBtn}>
            Create rotation
          </button>
        </form>
      )}
    </div>
  );
}
