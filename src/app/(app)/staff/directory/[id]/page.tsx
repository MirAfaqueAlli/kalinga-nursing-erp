import { and, asc, desc, eq, ne } from "drizzle-orm";
import { BookOpen, CalendarCheck, CalendarRange, FileText, GraduationCap, Pencil, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { type BandItem, SkyBanner, SkyHero, SkyPage, SkyTabs, sky } from "@/components/sky/kit";
import { Choose, Fact, Rows, Text, Toggle } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import { CreateLoginButton, EditStaffButton } from "@/components/staff/staff-forms";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import {
  department,
  designation,
  facultyProfile,
  facultyProfileRequest,
  facultyQualification,
  leaveType,
  masterValue,
  role,
  staff,
  staffAttendance,
  staffLeave,
  userAccount,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { deptInScope, getDepartmentScope, PROFILE_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { formatIndiaDate, getStaffLeaveBalances, isNoLimitRule, todayKolkataIso } from "@/lib/leave";
import { GENDER_OPTIONS, getMaster } from "@/lib/masters";
import { hasTeachingDetails } from "@/lib/staff-directory-rules";
import { rolesText } from "@/lib/subject-rules";
import { listCoordinatedBatches, listStaffTeaching, staffStillHas } from "@/lib/staff-record";
import {
  councilDue,
  leavingReasonLabel,
  listStaffDocuments,
  loadStaffService,
  missingStaffDocs,
  NO_SERVICE,
  STAFF_DOC_TYPES,
  staffDocLabel,
  totalExperience,
} from "@/lib/staff-service";
import { getCurrentAcademicYear } from "@/lib/structure";
import { STUDENT_ROLE_NAME } from "@/lib/users/account-sync-rules";

import { addStaffDocument, saveQualification, toggleQualificationActive, toggleStaffDocument } from "../../actions";

type TabKey = "qualifications" | "documents" | "teaching" | "leave" | "attendance";

const LEAVE_STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  hod_approved: { label: "Waiting for the Principal", pill: sky.pillAmber },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};
const DAY_STATUS: Record<string, { label: string; pill: string }> = {
  present: { label: "Present", pill: sky.pillGreen },
  absent: { label: "Absent", pill: sky.pillRed },
  leave: { label: "Leave", pill: sky.pillAmber },
  half_day: { label: "Half day", pill: sky.pillSky },
  none: { label: "Not marked", pill: sky.pillGrey },
  on_duty: { label: "On duty", pill: sky.pillSky },
};
const words = (code: string) => {
  const w = code.replace(/_/g, " ");
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export default async function StaffDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("staff.profile.view");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const staffId = Number(id);
  if (!Number.isInteger(staffId) || staffId < 1) notFound();

  const [record] = await db
    .select({
      staffId: staff.staffId,
      userId: staff.userId,
      username: userAccount.username,
      loginStatus: userAccount.status,
      deptId: staff.deptId,
      deptName: department.name,
      deptOn: department.isActive,
      designationId: staff.designationId,
      designationTitle: designation.title,
      name: staff.name,
      employeeCode: staff.employeeCode,
      gender: staff.gender,
      dob: staff.dob,
      phone: staff.phone,
      email: staff.email,
      address: staff.address,
      photoUrl: staff.photoUrl,
      staffType: staff.staffType,
      staffTypeId: staff.staffTypeId,
      staffTypeLabel: masterValue.label,
      joinDate: staff.joinDate,
      status: staff.status,
      councilFacultyRegNo: facultyProfile.councilFacultyRegNo,
      specialization: facultyProfile.specialization,
      experienceBefore: facultyProfile.experienceYears,
    })
    .from(staff)
    .innerJoin(department, eq(staff.deptId, department.deptId))
    .innerJoin(designation, eq(staff.designationId, designation.designationId))
    .leftJoin(masterValue, eq(staff.staffTypeId, masterValue.valueId))
    .leftJoin(userAccount, eq(staff.userId, userAccount.userId))
    .leftJoin(facultyProfile, eq(facultyProfile.staffId, staff.staffId))
    .where(eq(staff.staffId, staffId))
    .limit(1);
  if (!record) notFound();

  const editScope = await getDepartmentScope(session, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  const canWrite = deptInScope(editScope, record.deptId);
  // Creating a login gives roles, so only the admin does it.
  const canProvision = hasPermission(session, "core.user.add");
  const isSelf = record.userId === session.userId;
  const verifyHref = `/staff/verifications?q=${encodeURIComponent(record.employeeCode)}`;
  // Colleagues see name, post, contact, degrees and subjects. The rest is for the office and the person.
  const canPrivate = canWrite || isSelf;
  const canLeave = canPrivate || hasPermission(session, "staff.leave.approve");
  const canAttendance = canPrivate || hasPermission(session, "staff.attendance.edit");

  const today = todayKolkataIso();
  const [serviceInfo, docs] = await Promise.all([
    loadStaffService(staffId),
    canPrivate ? listStaffDocuments(staffId) : Promise.resolve(null),
  ]);
  const service = serviceInfo.of.get(staffId) ?? NO_SERVICE;

  const TABS: Array<{ key: TabKey; label: string; show: boolean }> = [
    { key: "qualifications", label: "Qualifications", show: true },
    { key: "documents", label: "Documents", show: docs !== null },
    { key: "teaching", label: "Teaching", show: true },
    { key: "leave", label: "Leave", show: canLeave },
    { key: "attendance", label: "Attendance", show: canAttendance },
  ];
  const shownTabs = TABS.filter((t) => t.show);
  const activeTab = shownTabs.find((t) => t.key === sp.tab)?.key ?? "qualifications";

  const [ay, teachingParts] = await Promise.all([
    getCurrentAcademicYear(),
    getMaster("offering_faculty_role", { includeInactive: true }),
  ]);
  const [allQuals, teaching, coordinated, leaves, balances, attendance, regRequests, edit] = await Promise.all([
    db
      .select()
      .from(facultyQualification)
      .where(eq(facultyQualification.staffId, staffId))
      .orderBy(desc(facultyQualification.yearPassed), asc(facultyQualification.qualId)),
    ay ? listStaffTeaching(staffId, ay.ayId) : Promise.resolve([]),
    listCoordinatedBatches(staffId),
    canLeave
      ? db
          .select({
            leaveId: staffLeave.leaveId,
            fromDate: staffLeave.fromDate,
            toDate: staffLeave.toDate,
            days: staffLeave.days,
            reason: staffLeave.reason,
            status: staffLeave.status,
            documentUrl: staffLeave.documentUrl,
            typeName: leaveType.name,
          })
          .from(staffLeave)
          .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
          .where(eq(staffLeave.staffId, staffId))
          .orderBy(desc(staffLeave.fromDate), desc(staffLeave.leaveId))
      : Promise.resolve([]),
    canLeave && ay ? getStaffLeaveBalances(staffId, ay.ayId) : Promise.resolve([]),
    canAttendance
      ? db
          .select()
          .from(staffAttendance)
          .where(eq(staffAttendance.staffId, staffId))
          .orderBy(desc(staffAttendance.workDate))
          .limit(31)
      : Promise.resolve([]),
    canPrivate
      ? db
          .select({ proposedValue: facultyProfileRequest.proposedValue })
          .from(facultyProfileRequest)
          .where(
            and(
              eq(facultyProfileRequest.staffId, staffId),
              eq(facultyProfileRequest.fieldCode, "council_faculty_reg_no"),
              eq(facultyProfileRequest.status, "pending"),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
    canWrite ? loadEditLists(session.isSuper) : Promise.resolve(null),
  ]);
  const stillHas =
    canWrite && !isSelf && record.status === "active"
      ? await staffStillHas({ staffId, userId: record.userId, today })
      : [];

  // Colleagues see only checked degrees, without the scans.
  const quals = canPrivate ? allQuals : allQuals.filter((q) => q.isActive === 1 && q.verificationStatus === "verified");

  const tabHref = (tab: TabKey) => `/staff/directory/${staffId}${tab === "qualifications" ? "" : `?tab=${tab}`}`;
  const returnTo = tabHref(activeTab);
  const counts: Record<TabKey, number> = {
    qualifications: quals.filter((q) => q.isActive === 1).length,
    documents: docs?.filter((d) => d.isActive === 1).length ?? 0,
    teaching: teaching.length,
    leave: leaves.length,
    attendance: attendance.length,
  };
  const tabs: BandItem[] = shownTabs.map((t) => ({
    label: t.label,
    value: counts[t.key],
    href: tabHref(t.key),
    active: t.key === activeTab,
  }));

  const hidden = (
    <>
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="returnTo" value={returnTo} />
    </>
  );
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;
  const teaches = hasTeachingDetails(record.staffType);
  const typeLabel = record.staffTypeLabel ?? words(record.staffType);
  const active = record.status === "active";
  const years = totalExperience({
    before: record.experienceBefore,
    joinDate: record.joinDate,
    leftOn: active ? null : service.leftOn,
    today,
  });
  const council = active && record.councilFacultyRegNo ? councilDue(service.councilValidTill, today) : null;
  const missing =
    canWrite && active && docs
      ? missingStaffDocs(
          docs.filter((d) => d.isActive === 1).map((d) => d.docType),
          record.experienceBefore ?? 0,
        )
      : [];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff/directory" }}
        badge="Staff"
        badgeText={record.employeeCode}
        title={record.name}
        actions={
          <>
            {isSelf && hasPermission(session, "staff.self.view") ? (
              <Link href="/staff/my-profile" className={`${sky.button} ${sky.ghost}`}>
                <UserRound size={15} aria-hidden /> My Profile
              </Link>
            ) : null}
            {edit ? (
              <EditStaffButton
                // Starts again from the saved record after each save.
                key={sp.notice ?? ""}
                returnTo={returnTo}
                isSelf={isSelf}
                stillHas={stillHas}
                value={{
                  ...record,
                  ...service,
                  experienceYears: record.experienceBefore ?? 0,
                }}
                lists={{
                  genders: GENDER_OPTIONS,
                  service: serviceInfo.ready,
                  // The saved choice stays on the list even when it has been switched off since.
                  staffTypes: edit.staffTypes.filter((x) => x.on || x.id === record.staffTypeId),
                  designations: edit.designations.filter((x) => x.on || x.id === record.designationId),
                  departments: edit.departments.filter(
                    (x) => x.id === record.deptId || (x.on && deptInScope(editScope, x.id)),
                  ),
                }}
              />
            ) : null}
          </>
        }
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={`${a.statusLine} ${sky.rise}`}>
        <span className={`${sky.pill} ${active ? sky.pillGreen : sky.pillGrey}`}>{active ? "Active" : "Inactive"}</span>
        {canPrivate && !active && service.leftOn ? (
          <span>
            {[
              `Left on ${formatIndiaDate(service.leftOn)}`,
              leavingReasonLabel(service.leftReason),
              service.leftNote,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
        <span>
          {[record.designationTitle, typeLabel, ...coordinated.map((b) => `Coordinator of ${b.name}`)].join(" · ")}
        </span>
        {canWrite && !record.deptOn ? (
          <span className={`${sky.pill} ${sky.pillAmber}`}>In {record.deptName}, which is switched off</span>
        ) : null}
      </div>

      <div className={`${a.stack} ${st.record}`}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {record.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={record.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label="Phone" value={record.phone} />
              <Fact label="Email" value={record.email} wide />
              {teaches ? (
                <>
                  <Fact label="Specialisation" value={record.specialization} />
                  <Fact
                    label="Experience"
                    value={years ? `${years} ${years === 1 ? "year" : "years"}` : null}
                  />
                </>
              ) : null}
              {canPrivate ? (
                <>
                  {teaches ? (
                    <div>
                      <dt>Council reg. no.</dt>
                      <dd>
                        {record.councilFacultyRegNo || "—"}
                        {regRequests[0] ? (
                          <Link
                            href={canWrite && !isSelf ? verifyHref : "/staff/my-profile"}
                            className={`${sky.pill} ${sky.pillAmber}`}
                            style={{ marginLeft: 8 }}
                          >
                            {regRequests[0].proposedValue} to verify
                          </Link>
                        ) : null}
                      </dd>
                    </div>
                  ) : null}
                  {teaches && serviceInfo.ready ? (
                    <div>
                      <dt>Council reg. valid till</dt>
                      <dd style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 8px" }}>
                        {service.councilValidTill ? formatIndiaDate(service.councilValidTill) : "—"}
                        {council ? (
                          <span className={`${sky.pill} ${council === "over" ? sky.pillRed : sky.pillAmber}`}>
                            {council === "over" ? "Ended" : "Renew soon"}
                          </span>
                        ) : null}
                      </dd>
                    </div>
                  ) : null}
                  <Fact label="Joined on" value={record.joinDate ? formatIndiaDate(record.joinDate) : null} />
                  <Fact label="Date of birth" value={record.dob ? formatIndiaDate(record.dob) : null} />
                  <Fact label="Gender" value={record.gender} />
                  <Fact label="Address" value={record.address} wide />
                  <div>
                    <dt>Login</dt>
                    <dd>
                      {record.username ? (
                        <>
                          {record.username}
                          {record.loginStatus !== "active" ? (
                            <span className={`${sky.pill} ${sky.pillAmber}`} style={{ marginLeft: 8 }}>
                              Off
                            </span>
                          ) : null}
                        </>
                      ) : canProvision && active && edit ? (
                        <CreateLoginButton
                          staffId={staffId}
                          staffType={record.staffType}
                          designation={record.designationTitle}
                          email={record.email}
                          roles={edit.roles}
                          returnTo={returnTo}
                        />
                      ) : (
                        "None"
                      )}
                    </dd>
                  </div>
                </>
              ) : null}
            </dl>
          </div>
        </section>

        <div className={st.record}>
          <div className={st.tabs}>
            <SkyTabs items={tabs} label="Record sections" />
          </div>

          {activeTab === "qualifications" ? (
            <Rows
              title="Qualifications"
              emptyText="No qualifications yet."
              add={
                canWrite ? (
                  <SkyDialogButton
                    key={sp.notice ?? ""}
                    label="Add"
                    icon={<Plus size={15} aria-hidden />}
                    className={ghostSmall}
                    title="Add qualification"
                  >
                    <KeepForm
                      action={saveQualification}
                      submitLabel="Add"
                      pendingLabel="Adding…"
                      className={r.dialogForm}
                    >
                      {hidden}
                      <QualificationFields />
                    </KeepForm>
                  </SkyDialogButton>
                ) : null
              }
              items={quals.map((q) => ({
                key: q.qualId,
                isActive: q.isActive === 1,
                icon: <GraduationCap size={18} aria-hidden />,
                name: q.degree,
                sub: [q.university, q.yearPassed].filter(Boolean).join(" · ") || "—",
                mid: canPrivate ? (
                  <>
                    {q.verificationStatus === "verified" ? (
                      <span className={`${sky.pill} ${sky.pillGreen}`}>Verified</span>
                    ) : q.verificationStatus === "pending" ? (
                      <span className={`${sky.pill} ${sky.pillAmber}`}>To verify</span>
                    ) : (
                      <span className={`${sky.pill} ${sky.pillRed}`}>Rejected</span>
                    )}
                    {q.verificationStatus === "rejected" && q.rejectionReason ? <span>{q.rejectionReason}</span> : null}
                    {q.fileUrl ? (
                      <a href={q.fileUrl} target="_blank" rel="noreferrer" className={st.link}>
                        Certificate
                      </a>
                    ) : (
                      <span>No certificate</span>
                    )}
                  </>
                ) : null,
                actions: canWrite ? (
                  <>
                    {q.isActive === 1 && q.verificationStatus === "pending" && !isSelf ? (
                      <Link href={verifyHref} className={ghostSmall}>
                        Check
                      </Link>
                    ) : null}
                    {q.isActive === 1 && q.verificationStatus === "verified" ? (
                      <SkyDialogButton
                        label="Edit"
                        icon={<Pencil size={14} aria-hidden />}
                        className={ghostSmall}
                        title="Edit qualification"
                      >
                        <KeepForm
                          action={saveQualification}
                          submitLabel="Save"
                          pendingLabel="Saving…"
                          className={r.dialogForm}
                        >
                          {hidden}
                          <input type="hidden" name="id" value={q.qualId} />
                          <QualificationFields value={q} />
                        </KeepForm>
                      </SkyDialogButton>
                    ) : null}
                    <Toggle
                      action={toggleQualificationActive}
                      id={q.qualId}
                      isActive={q.isActive === 1}
                      hidden={hidden}
                    />
                  </>
                ) : null,
              }))}
            />
          ) : null}

          {activeTab === "documents" && docs ? (
            <Rows
              title="Documents"
              emptyText="No documents yet."
              note={
                missing.length > 0 ? (
                  <div className={`${a.formNote} ${a.noteAmber}`}>Still to add: {missing.join(", ")}</div>
                ) : null
              }
              add={
                canWrite ? (
                  <SkyDialogButton
                    key={sp.notice ?? ""}
                    label="Add"
                    icon={<Plus size={15} aria-hidden />}
                    className={ghostSmall}
                    title="Add document"
                  >
                    <KeepForm action={addStaffDocument} submitLabel="Add" pendingLabel="Adding…" className={r.dialogForm}>
                      {hidden}
                      <div className={a.grid2}>
                        <Choose label="Document *" name="docType" value={null} options={[...STAFF_DOC_TYPES]} required />
                        <Text label="Note" name="title" value={null} maxLength={150} placeholder="e.g. PAN card" />
                        <div className={a.span2}>
                          <span className={sky.label}>File (PDF or image) *</span>
                          <input
                            name="file"
                            type="file"
                            required
                            accept="application/pdf,image/png,image/jpeg,image/webp"
                            aria-label="File"
                            className={a.fileInput}
                          />
                        </div>
                      </div>
                    </KeepForm>
                  </SkyDialogButton>
                ) : null
              }
              items={docs.map((d) => ({
                key: d.docId,
                isActive: d.isActive === 1,
                icon: <FileText size={18} aria-hidden />,
                name: staffDocLabel(d.docType),
                sub: [d.title, `Added on ${formatIndiaDate(d.createdAt.slice(0, 10))}`].filter(Boolean).join(" · "),
                mid: (
                  <a href={d.fileUrl} target="_blank" rel="noreferrer" className={st.link}>
                    Open
                  </a>
                ),
                actions: canWrite ? (
                  <Toggle action={toggleStaffDocument} id={d.docId} isActive={d.isActive === 1} hidden={hidden} />
                ) : null,
              }))}
            />
          ) : null}

          {activeTab === "teaching" ? (
            <Rows
              title={ay ? `Subjects, ${ay.label}` : "Subjects"}
              emptyText="No subjects given this year."
              items={teaching.map((x) => ({
                key: x.offeringId,
                isActive: true,
                icon: <BookOpen size={18} aria-hidden />,
                name: x.title,
                sub: `${x.code} · ${x.batchName} · Year ${x.yearNo}`,
                mid: x.role ? <span>{rolesText(x.role, teachingParts)}</span> : null,
              }))}
            />
          ) : null}

          {activeTab === "leave" ? (
            <div className={`${a.stack} ${st.record}`}>
              <Rows
                title={ay ? `Days left, ${ay.label}` : "Days left"}
                emptyText="No leave days set for this year."
                items={balances.map((b) => ({
                  key: b.id,
                  isActive: true,
                  icon: <CalendarRange size={18} aria-hidden />,
                  name: b.leaveTypeName,
                  sub: `${b.availedDays} taken`,
                  mid: b.rule && isNoLimitRule(b.rule, b) ? (
                    <span>No limit</span>
                  ) : (
                    <span>
                      <strong className={b.remainingDays <= 0 ? st.short : undefined}>{b.remainingDays}</strong> of{" "}
                      {b.allowedDays} days left
                    </span>
                  ),
                }))}
              />
              <Rows
                title="Requests"
                emptyText="No leave requests."
                items={leaves.map((l) => {
                  const status = LEAVE_STATUS[l.status] ?? { label: words(l.status), pill: sky.pillGrey };
                  const dates =
                    l.fromDate === l.toDate
                      ? formatIndiaDate(l.fromDate)
                      : `${formatIndiaDate(l.fromDate)} to ${formatIndiaDate(l.toDate)}`;
                  return {
                    key: l.leaveId,
                    isActive: true,
                    icon: <CalendarCheck size={18} aria-hidden />,
                    name: `${l.typeName} · ${days(Number(l.days))}`,
                    sub: [dates, l.reason].filter(Boolean).join(" · "),
                    mid: (
                      <>
                        <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
                        {l.documentUrl ? (
                          <a href={l.documentUrl} target="_blank" rel="noreferrer" className={st.link}>
                            Document
                          </a>
                        ) : null}
                      </>
                    ),
                  };
                })}
              />
            </div>
          ) : null}

          {activeTab === "attendance" ? (
            <Rows
              title="Latest days"
              add={
                hasPermission(session, "staff.attendance.edit") ? (
                  <Link href={`/staff/attendance/${staffId}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    By month
                  </Link>
                ) : null
              }
              emptyText="No attendance yet."
              items={attendance.map((d) => {
                const status = DAY_STATUS[d.status] ?? { label: words(d.status), pill: sky.pillGrey };
                const time = (v: string | null) => v?.slice(0, 5) ?? "—";
                return {
                  key: d.id,
                  isActive: true,
                  icon: <CalendarCheck size={18} aria-hidden />,
                  name: formatIndiaDate(d.workDate),
                  sub: d.inTime || d.outTime ? `In ${time(d.inTime)} · Out ${time(d.outTime)}` : "No times",
                  mid: <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>,
                };
              })}
            />
          ) : null}
        </div>
      </div>
    </SkyPage>
  );
}

/** Choices for the Edit details and Create login windows. */
async function loadEditLists(isSuper: boolean) {
  const [staffTypes, designations, departments, roles] = await Promise.all([
    getMaster("staff_type", { includeInactive: true }),
    db
      .select({ id: designation.designationId, name: designation.title, on: designation.isActive })
      .from(designation)
      .orderBy(asc(designation.designationId)),
    db
      .select({ id: department.deptId, name: department.name, on: department.isActive })
      .from(department)
      .orderBy(asc(department.name)),
    db
      .select({ id: role.roleId, name: role.name })
      .from(role)
      // Only a Super Admin gives a super role; Student is for students.
      .where(and(eq(role.isActive, 1), ne(role.name, STUDENT_ROLE_NAME), isSuper ? undefined : eq(role.isSuper, 0)))
      .orderBy(asc(role.name)),
  ]);
  return {
    staffTypes: staffTypes.map((x) => ({ id: x.valueId, name: x.label, code: x.code, on: x.isActive })),
    designations,
    departments,
    roles,
  };
}

function QualificationFields({
  value,
}: {
  value?: { degree: string; university: string | null; yearPassed: number | null; fileUrl: string | null };
}) {
  return (
    <div className={a.grid2}>
      <div className={a.span2}>
        <Text
          label="Degree or course *"
          name="degree"
          value={value?.degree}
          required
          maxLength={200}
          placeholder="e.g. M.Sc Nursing"
        />
      </div>
      <Text label="University or board" name="university" value={value?.university} maxLength={255} />
      <Text label="Year passed" name="yearPassed" value={value?.yearPassed?.toString()} inputMode="numeric" maxLength={4} />
      <div className={a.span2}>
        <span className={sky.label}>
          {value?.fileUrl ? "New certificate (leave empty to keep the current one)" : "Certificate (PDF or image)"}
        </span>
        <input
          name="certificateFile"
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp"
          aria-label="Certificate"
          className={a.fileInput}
        />
      </div>
    </div>
  );
}
