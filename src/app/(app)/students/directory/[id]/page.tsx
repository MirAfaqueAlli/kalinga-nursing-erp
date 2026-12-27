import Link from "next/link";
import { notFound } from "next/navigation";

import {
  Award,
  CalendarCheck,
  CalendarRange,
  Clock,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  HeartPulse,
  Home,
  KeyRound,
  Pencil,
  Printer,
  ShieldAlert,
  UserRound,
} from "lucide-react";

import a from "@/components/admissions/admissions.module.css";
import r from "@/components/sky/rows.module.css";
import { SkyBanner, SkyHero, SkyPage, SkyTabs, sky, type BandItem } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { Actions, AddButton, Choose, Fact, Rows, Text, Toggle } from "@/components/sky/record";
import { ReportButton } from "@/components/discipline/case-dialogs";
import { CaseStatusPill } from "@/components/discipline/case-parts";
import { DocbookDetailsForm } from "@/components/docbook/details-form";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkySubmit } from "@/components/sky/submit";
import { PhotoCropper } from "@/components/students/photo-cropper";
import { StudentCard } from "@/components/students/student-card";
import { StateDistrictFields } from "@/components/students/state-district-fields";
import { ATTENDANCE_REPORT, studentPath } from "@/lib/attendance-day";
import { HOURS_REPORT, studentHoursPath } from "@/lib/hours-sheet";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import {
  HEALTH_OUTCOME_LABELS,
  HEALTH_OUTCOME_SHORT,
  HEALTH_OUTCOMES,
  isHealthOutcome,
  requirementFromMaster,
} from "@/lib/clinical-health-rules";
import { getReportScope } from "@/lib/low-attendance";
import { DISCIPLINE_DESK, DISCIPLINE_REPORT, getDisciplineLists, listStudentCases } from "@/lib/discipline";
import { formatRupees } from "@/lib/library-rules";
import { getApaarId } from "@/lib/apaar";
import { formatApaarId } from "@/lib/apaar-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { GENDER_OPTIONS, getBloodGroupOptions, getMaster } from "@/lib/masters";
import { getStudentAccess, levelInBatch, STUDENT_PAGES } from "@/lib/student-access";
import { readStudentHandoffCreds } from "@/lib/student-handoff";
import { getLeaveLedger } from "@/lib/student-leave";
import { docbookYears, getDocbookDetails } from "@/lib/student-record";
import { getStudent, revealSensitiveDocumentNumber } from "@/lib/students";

import {
  addGuardian,
  addHealthRecord,
  addPreviousEducation,
  addStudentAddress,
  addStudentDocument,
  changeHostel,
  changeStudentStatus,
  convertToAlumni,
  dismissStudentCredsBanner,
  provisionStudentLogin,
  setPrimaryGuardian,
  toggleGuardianActive,
  toggleHealthRecordActive,
  togglePreviousEducationActive,
  toggleStudentAddressActive,
  toggleStudentDocument,
  toggleStudentDocumentActive,
  updateGuardian,
  updateHealthRecord,
  updatePreviousEducation,
  updateStudentAddress,
  updateStudentBasics,
} from "../../actions";
import { adjustStudentLeaveBalance } from "../../leave-actions";

type TabKey = "address" | "guardians" | "education" | "documents" | "health" | "leave" | "enrollments" | "docbook";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "address", label: "Addresses" },
  { key: "guardians", label: "Guardians" },
  { key: "education", label: "Studies" },
  { key: "documents", label: "Documents" },
  { key: "health", label: "Health" },
  { key: "leave", label: "Leave" },
  { key: "enrollments", label: "Enrollments" },
  { key: "docbook", label: "Docbook" },
];

const LEAVE_STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  coordinator_approved: { label: "With the Principal", pill: sky.pillSky },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

const STATUS_PILL: Record<string, string> = {
  active: sky.pillGreen,
  promoted: sky.pillSky,
  detained: sky.pillAmber,
  dropped: sky.pillRed,
  passed_out: sky.pillSky,
  alumni: sky.pillSky,
};

const CERT_PILL: Record<string, string> = {
  pending: sky.pillAmber,
  approved: sky.pillSky,
  issued: sky.pillGreen,
  rejected: sky.pillRed,
  cancelled: sky.pillGrey,
};

/** "passed_out" → "Passed out", "bonafide" → "Bonafide". */
function humanize(code: string): string {
  const t = code.replace(/_/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : code;
}

export default async function StudentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    error?: string;
    notice?: string;
    tab?: string;
    revealDocId?: string;
  }>;
}) {
  const session = await requireAnyPermission([...STUDENT_PAGES]);
  const { id } = await params;
  const sp = await searchParams;
  const studentId = Number(id);
  if (!Number.isFinite(studentId)) notFound();

  const canLeave = hasPermission(session, "student.leave.view");
  const shownTabs = TABS.filter((t) => t.key !== "leave" || canLeave);
  const activeTab: TabKey = shownTabs.some((t) => t.key === sp.tab) ? (sp.tab as TabKey) : "address";

  const canEdit = hasPermission(session, "student.profile.edit");
  const canReveal = hasPermission(session, "student.sensitive.view");
  const canSetLeaveDays = hasPermission(session, "student.leave.balance.manage");
  const canAlumni = hasPermission(session, "student.alumni.edit");
  const canCerts = hasPermission(session, "student.certificate.view");
  const canDiscipline = hasAnyPermission(session, DISCIPLINE_DESK);

  // Switched-off rows are loaded too: they show greyed in their own group.
  const [profile, access] = await Promise.all([getStudent(studentId, { includeInactive: true }), getStudentAccess(session)]);
  if (!profile) notFound();

  const cur = profile.currentEnrollment;
  const studied = cur ?? profile.enrollments[0] ?? null;
  const level = levelInBatch(access, studied?.batchId);
  // Another batch's student is refused like one who doesn't exist.
  if (level === null) notFound();
  const seesBatch = studied !== null && (await getReportScope(session)).sees(studied.batchId);
  const attendanceHref = seesBatch && hasAnyPermission(session, [...ATTENDANCE_REPORT]) ? studentPath(studied.enrollmentId) : null;
  const hoursHref = seesBatch && hasAnyPermission(session, [HOURS_REPORT]) ? studentHoursPath(studentId) : null;
  if (level !== "full") {
    return (
      <StudentCard
        profile={profile}
        studied={studied}
        attendanceHref={attendanceHref}
        hoursHref={hoursHref}
        feesHref={studied && hasPermission(session, "fees.billing.view") ? `/fees/students/${studied.enrollmentId}` : null}
        withFamily={level === "contact"}
        withExam={level === "contact" && hasPermission(session, "exams.exam.manage")}
      />
    );
  }

  const revealDocIdNum =
    activeTab === "documents" && sp.revealDocId ? Number(sp.revealDocId) : null;
  let revealedDocId: number | null = null;
  let revealedPlaintext: string | null = null;
  if (
    canReveal &&
    revealDocIdNum &&
    Number.isFinite(revealDocIdNum) &&
    profile.documents.some((d) => d.docId === revealDocIdNum && d.hasSensitiveNumber)
  ) {
    revealedPlaintext = await revealSensitiveDocumentNumber({
      docId: revealDocIdNum,
      studentId,
      actorUserId: session.userId,
    });
    revealedDocId = revealDocIdNum;
  }

  const [
    apaar,
    handoffCreds,
    categories,
    religions,
    addressTypes,
    relations,
    levels,
    docTypes,
    checkupTypes,
    enrollmentStatuses,
    bloodGroups,
    disciplineRecord,
    leave,
  ] = await Promise.all([
    getApaarId(studentId),
    readStudentHandoffCreds(studentId),
    getMaster("category"),
    getMaster("religion"),
    getMaster("address_type"),
    getMaster("relation"),
    getMaster("level"),
    getMaster("document_type"),
    getMaster("checkup_type"),
    getMaster("enrollment_status"),
    getBloodGroupOptions(),
    canDiscipline && activeTab === "enrollments"
      ? listStudentCases(studentId)
      : Promise.resolve(null),
    canLeave && profile.currentEnrollment
      ? getLeaveLedger(profile.currentEnrollment.enrollmentId, { includeAllStatuses: true })
      : Promise.resolve(null),
  ]);
  const docbook = activeTab === "docbook" ? await getDocbookDetails(studentId) : null;
  const leaveRequests = (leave?.types ?? [])
    .flatMap((t) => t.entries.map((e) => ({ ...e, typeName: t.leaveTypeName })))
    .sort((x, y) => y.fromDate.localeCompare(x.fromDate) || y.leaveId - x.leaveId);
  const clearanceTypes = checkupTypes.filter((ct) => requirementFromMaster(ct) !== null);
  const clearanceTypeIds = new Set(clearanceTypes.map((ct) => ct.valueId));

  const tabHref = (tab: TabKey, extra?: Record<string, string>) => {
    const p = new URLSearchParams({ tab, ...extra });
    return `/students/directory/${studentId}?${p.toString()}`;
  };
  const returnTo = tabHref(activeTab);

  const reportKinds = canDiscipline && cur !== null && hasAnyPermission(session, DISCIPLINE_REPORT) ? (await getDisciplineLists()).kinds : null;

  const statusOptions = [
    ...(enrollmentStatuses.length > 0
      ? enrollmentStatuses.map((s) => ({ code: s.code, label: s.label }))
      : [
          { code: "active", label: "Active" },
          { code: "detained", label: "Detained" },
          { code: "dropped", label: "Dropped" },
          { code: "passed_out", label: "Passed Out" },
        ]),
    // Alumni comes from "Convert to alumnus"; it is offered here only to keep it.
    ...(profile.status === "alumni" ? [{ code: "alumni", label: "Alumni" }] : []),
  ];
  const statusLabel = (code: string) =>
    statusOptions.find((s) => s.code === code)?.label ?? (code === "alumni" ? "Alumni" : humanize(code));

  const live = <T extends { isActive: boolean }>(xs: T[]) => xs.filter((x) => x.isActive);

  const counts: Record<TabKey, number | null> = {
    address: live(profile.addresses).length,
    guardians: live(profile.guardians).length,
    education: live(profile.previousEducation).length,
    documents: live(profile.documents).length,
    health: live(profile.healthRecords).length,
    leave: leaveRequests.length,
    enrollments: profile.enrollments.length,
    docbook: null,
  };
  const tabs: BandItem[] = shownTabs.map((t) => ({
    label: t.label,
    value: counts[t.key],
    href: tabHref(t.key),
    active: t.key === activeTab,
  }));

  const hidden = (
    <>
      <input type="hidden" name="studentId" value={studentId} />
      <input type="hidden" name="returnTo" value={returnTo} />
    </>
  );
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;
  const showAlumni =
    profile.alumni !== null ||
    profile.status === "alumni" ||
    profile.status === "passed_out" ||
    cur?.status === "passed_out";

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
            <Link href={`/students/${studentId}/docbook`} className={`${sky.button} ${sky.ghost}`}>
              <Printer size={15} aria-hidden /> Print docbook
            </Link>
            {canEdit ? (
              <SkyDialogButton
                label="Edit details"
                icon={<Pencil size={15} aria-hidden />}
                className={`${sky.button} ${sky.primary}`}
                title="Edit details"
                dialogClassName={a.wide}
              >
                <form action={updateStudentBasics} className={r.dialogForm}>
                  {hidden}
                  <PhotoCropper
                    name="photoUrl"
                    initialUrl={profile.photoUrl}
                    subdir="student-photos"
                    look="sky"
                  />
                  <div className={`${a.grid3} ${a.gap}`}>
                    <Text label="Full name" name="name" value={profile.name} required />
                    <Text label="Father's name" name="fatherName" value={profile.fatherName} />
                    <Text label="Mother's name" name="motherName" value={profile.motherName} />
                    <Choose
                      label="Gender"
                      name="gender"
                      value={profile.gender}
                      options={GENDER_OPTIONS.map((g) => ({ value: g, label: g }))}
                    />
                    <Text label="Date of birth" name="dob" type="date" value={profile.dob} />
                    <Choose
                      label="Blood group"
                      name="bloodGroup"
                      value={profile.bloodGroup}
                      options={bloodGroups.map((b) => ({ value: b, label: b }))}
                    />
                    <Choose
                      label="Category"
                      name="categoryId"
                      value={profile.categoryId}
                      options={categories.map((c) => ({ value: String(c.valueId), label: c.label }))}
                    />
                    <Choose
                      label="Religion"
                      name="religionId"
                      value={profile.religionId}
                      options={religions.map((x) => ({ value: String(x.valueId), label: x.label }))}
                    />
                    <Text label="Phone" name="phone" value={profile.phone} />
                    <Text label="Email" name="email" type="email" value={profile.email} />
                    <Text label="Registration no." name="councilEnrollmentNo" value={profile.councilEnrollmentNo} />
                    {apaar.ready ? (
                      <Text
                        label="APAAR ID (optional)"
                        name="apaarId"
                        value={formatApaarId(apaar.apaarId)}
                        inputMode="numeric"
                        maxLength={14}
                        placeholder="12 digits"
                      />
                    ) : null}
                    <Text label="Admission date" name="admissionDate" type="date" value={profile.admissionDate} />
                  </div>
                  <Actions label="Save" pending="Saving…" />
                </form>
              </SkyDialogButton>
            ) : null}
          </>
        }
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {handoffCreds ? (
        <div className={`${a.formNote} ${a.noteAmber} ${sky.rise}`}>
          <strong>Login details: copy them now, they are shown once.</strong>
          <div className={st.creds}>
            <span>
              Username <code>{handoffCreds.username}</code>
            </span>
            <span>
              Password <code>{handoffCreds.tempPassword}</code>
            </span>
            <form action={dismissStudentCredsBanner}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <button className={ghostSmall}>Done</button>
            </form>
          </div>
        </div>
      ) : null}

      <div className={`${a.statusLine} ${sky.rise}`}>
        <span className={`${sky.pill} ${STATUS_PILL[profile.status] ?? sky.pillGrey}`}>
          {statusLabel(profile.status)}
        </span>
        {canEdit && profile.status !== "alumni" ? (
          <SkyDialogButton label="Change status" className={ghostSmall} title="Change status">
            <KeepForm action={changeStudentStatus} submitLabel="Change" pendingLabel="Changing…" className={r.dialogForm}>
              {hidden}
              <label>
                <span className={sky.label}>New status</span>
                <select name="status" required defaultValue="" className={sky.select}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {statusOptions
                    .filter((x) => x.code !== profile.status && x.code !== "alumni")
                    .map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.label}
                      </option>
                    ))}
                </select>
              </label>
              <div className={a.gap}>
                <Text label="Reason" name="reason" value={null} required maxLength={300} />
              </div>
              <p className={a.gap}>The Principal is told. With Dropped the login is switched off too.</p>
            </KeepForm>
          </SkyDialogButton>
        ) : null}
        {cur ? (
          <span className={`${sky.pill} ${cur.isHosteller ? sky.pillAmber : sky.pillGrey}`}>
            {cur.isHosteller ? "Hosteller" : "Day scholar"}
          </span>
        ) : null}
        {cur ? (
          <span>
            {cur.programmeName} · {cur.batchName} · Year {cur.yearNo}
            {cur.sectionName ? ` · Section ${cur.sectionName}` : ""}
            {cur.rollNo ? ` · Roll ${cur.rollNo}` : ""}
          </span>
        ) : (
          <span>No enrollment</span>
        )}
      </div>

      <div className={`${a.stack} ${st.record}`}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {profile.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label="Date of birth" value={profile.dob ? formatIndiaDate(profile.dob) : null} />
              <Fact label="Gender" value={profile.gender} />
              <Fact label="Blood group" value={profile.bloodGroup} />
              <Fact label="Father" value={profile.fatherName} />
              <Fact label="Mother" value={profile.motherName} />
              <Fact label="Phone" value={profile.phone} />
              <Fact label="Email" value={profile.email} wide />
              <Fact label="Category" value={profile.category} />
              <Fact label="Religion" value={profile.religionLabel} />
              <Fact
                label="Admitted on"
                value={profile.admissionDate ? formatIndiaDate(profile.admissionDate) : null}
              />
              <Fact label="Reg. No." value={profile.councilEnrollmentNo} />
              {apaar.ready ? <Fact label="APAAR ID" value={formatApaarId(apaar.apaarId)} /> : null}
              <div>
                <dt>Portal login</dt>
                <dd>
                  {profile.username ? (
                    profile.username
                  ) : canEdit ? (
                    <SkyDialogButton
                      label="Create login"
                      icon={<KeyRound size={14} aria-hidden />}
                      className={ghostSmall}
                      title="Create portal login"
                    >
                      <form action={provisionStudentLogin} className={r.dialogForm}>
                        {hidden}
                        <Text
                          label="Email (optional, the login details are sent here)"
                          name="email"
                          type="email"
                          value={profile.email}
                        />
                        <Actions label="Create" pending="Creating…" />
                      </form>
                    </SkyDialogButton>
                  ) : (
                    "None"
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <div className={st.record}>
          <div className={st.tabs}>
            <SkyTabs items={tabs} label="Record sections" />
          </div>

          {activeTab === "address" ? (
            <Rows
              title="Addresses"
              add={
                canEdit ? (
                  <AddButton title="Add address">
                    <form action={addStudentAddress} className={r.dialogForm}>
                      {hidden}
                      <AddressFields addressTypes={addressTypes} />
                      <Actions label="Add" pending="Adding…" />
                    </form>
                  </AddButton>
                ) : null
              }
              emptyText="No addresses yet."
              items={profile.addresses.map((x) => ({
                key: x.addressId,
                isActive: x.isActive,
                icon: <Home size={18} aria-hidden />,
                name: x.addressTypeLabel ?? x.addressType ?? "Address",
                sub:
                  [x.line1, x.village, x.postOffice, x.district, x.state, x.pin]
                    .filter(Boolean)
                    .join(", ") || "—",
                actions: canEdit ? (
                  <>
                    {x.isActive ? (
                      <SkyDialogButton label="Edit" className={ghostSmall} title="Edit address">
                        <form action={updateStudentAddress} className={r.dialogForm}>
                          {hidden}
                          <input type="hidden" name="id" value={x.addressId} />
                          <AddressFields addressTypes={addressTypes} value={x} />
                          <Actions label="Save" pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null}
                    <Toggle
                      action={toggleStudentAddressActive}
                      id={x.addressId}
                      isActive={x.isActive}
                      hidden={hidden}
                    />
                  </>
                ) : null,
              }))}
            />
          ) : null}

          {activeTab === "guardians" ? (
            <Rows
              title="Guardians"
              add={
                canEdit ? (
                  <AddButton title="Add guardian">
                    <form action={addGuardian} className={r.dialogForm}>
                      {hidden}
                      <GuardianFields relations={relations} />
                      <label className={`${a.check} ${a.checkTop}`}>
                        <input type="checkbox" name="isPrimary" value="1" /> Main guardian
                      </label>
                      <Actions label="Add" pending="Adding…" />
                    </form>
                  </AddButton>
                ) : null
              }
              emptyText="No guardians yet."
              items={profile.guardians.map((g) => ({
                key: g.guardianId,
                isActive: g.isActive,
                icon: <UserRound size={18} aria-hidden />,
                name: g.name,
                sub: [g.relationLabel ?? g.relation, g.phone, g.email].filter(Boolean).join(" · ") || "—",
                mid: (
                  <>
                    {g.isPrimary ? <span className={`${sky.pill} ${sky.pillSky}`}>Main guardian</span> : null}
                    {g.address ? <span>{g.address}</span> : null}
                  </>
                ),
                actions: canEdit ? (
                  <>
                    {g.isActive && !g.isPrimary ? (
                      <form action={setPrimaryGuardian}>
                        {hidden}
                        <input type="hidden" name="id" value={g.guardianId} />
                        <SkySubmit className={ghostSmall} pendingLabel="Saving…">
                          Make main
                        </SkySubmit>
                      </form>
                    ) : null}
                    {g.isActive ? (
                      <SkyDialogButton label="Edit" className={ghostSmall} title="Edit guardian">
                        <form action={updateGuardian} className={r.dialogForm}>
                          {hidden}
                          <input type="hidden" name="id" value={g.guardianId} />
                          <GuardianFields relations={relations} value={g} />
                          <Actions label="Save" pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null}
                    <Toggle action={toggleGuardianActive} id={g.guardianId} isActive={g.isActive} hidden={hidden} />
                  </>
                ) : null,
              }))}
            />
          ) : null}

          {activeTab === "education" ? (
            <Rows
              title="Previous studies"
              add={
                canEdit ? (
                  <AddButton title="Add previous study">
                    <form action={addPreviousEducation} className={r.dialogForm}>
                      {hidden}
                      <StudyFields levels={levels} />
                      <Actions label="Add" pending="Adding…" />
                    </form>
                  </AddButton>
                ) : null
              }
              emptyText="No previous studies yet."
              items={profile.previousEducation.map((e) => ({
                key: e.id,
                isActive: e.isActive,
                icon: <GraduationCap size={18} aria-hidden />,
                name: [e.levelLabel, e.boardName].filter(Boolean).join(" · ") || "Study",
                sub: `${e.schoolName}${e.yearOfPassing ? ` · ${e.yearOfPassing}` : ""}`,
                mid:
                  e.percentage != null || (e.marksObtained != null && e.marksTotal != null) ? (
                    <>
                      {e.percentage != null ? <strong>{e.percentage}%</strong> : null}
                      {e.marksObtained != null && e.marksTotal != null ? (
                        <span>
                          {e.marksObtained} / {e.marksTotal}
                        </span>
                      ) : null}
                    </>
                  ) : null,
                actions: canEdit ? (
                  <>
                    {e.isActive ? (
                      <SkyDialogButton label="Edit" className={ghostSmall} title="Edit previous study">
                        <form action={updatePreviousEducation} className={r.dialogForm}>
                          {hidden}
                          <input type="hidden" name="id" value={e.id} />
                          <StudyFields levels={levels} value={e} />
                          <Actions label="Save" pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null}
                    <Toggle action={togglePreviousEducationActive} id={e.id} isActive={e.isActive} hidden={hidden} />
                  </>
                ) : null,
              }))}
            />
          ) : null}

          {activeTab === "documents" ? (
            <Rows
              title="Documents"
              add={
                canEdit ? (
                  <AddButton title="Add document">
                    <form action={addStudentDocument} className={r.dialogForm}>
                      {hidden}
                      <div className={a.grid2}>
                        <Choose
                          label="Type"
                          name="docTypeId"
                          value=""
                          required
                          options={docTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
                        />
                        <Text label="Number (shown masked)" name="documentNumber" value="" />
                        <div className={a.span3}>
                          <span className={sky.label}>File (PDF or image)</span>
                          <input
                            name="docFile"
                            type="file"
                            accept=".pdf,image/png,image/jpeg,image/webp"
                            className={a.fileInput}
                          />
                        </div>
                        <Text label="Or a link" name="fileUrl" value="" />
                        <Text label="Note" name="remarks" value="" />
                      </div>
                      <Actions label="Add" pending="Adding…" />
                    </form>
                  </AddButton>
                ) : null
              }
              emptyText="No documents yet."
              items={profile.documents.map((d) => {
                const isRevealed = revealedDocId === d.docId && revealedPlaintext !== null;
                return {
                  key: d.docId,
                  isActive: d.isActive,
                  icon: <FileText size={18} aria-hidden />,
                  name: d.docTypeLabel ?? "Document",
                  sub: (
                    <>
                      {d.maskedNumber ? (
                        <span className={a.masked}>{isRevealed ? revealedPlaintext : d.maskedNumber}</span>
                      ) : null}
                      {d.maskedNumber && d.remarks ? " · " : ""}
                      {d.remarks}
                      {!d.maskedNumber && !d.remarks ? "—" : null}
                    </>
                  ),
                  mid: (
                    <>
                      <span className={`${sky.pill} ${d.verified ? sky.pillGreen : sky.pillAmber}`}>
                        {d.verified ? "Verified" : "Not checked"}
                      </span>
                      {d.fileUrl ? (
                        <a href={d.fileUrl} target="_blank" rel="noreferrer" className={a.nameLink}>
                          View file
                        </a>
                      ) : null}
                    </>
                  ),
                  actions: (
                    <>
                      {d.hasSensitiveNumber && canReveal && d.isActive ? (
                        <Link
                          href={isRevealed ? tabHref("documents") : tabHref("documents", { revealDocId: String(d.docId) })}
                          className={ghostSmall}
                          title={isRevealed ? "Hide the number" : "Show the full number (recorded in the audit log)"}
                        >
                          {isRevealed ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                          {isRevealed ? "Hide" : "Show number"}
                        </Link>
                      ) : null}
                      {canEdit && d.isActive ? (
                        <form action={toggleStudentDocument}>
                          {hidden}
                          <input type="hidden" name="id" value={d.docId} />
                          <input type="hidden" name="verified" value={d.verified ? "0" : "1"} />
                          <SkySubmit
                            className={d.verified ? ghostSmall : `${sky.button} ${sky.primary} ${sky.small}`}
                            pendingLabel="Saving…"
                          >
                            {d.verified ? "Undo verify" : "Verify"}
                          </SkySubmit>
                        </form>
                      ) : null}
                      {canEdit ? (
                        <Toggle
                          action={toggleStudentDocumentActive}
                          id={d.docId}
                          isActive={d.isActive}
                          hidden={hidden}
                        />
                      ) : null}
                    </>
                  ),
                };
              })}
            />
          ) : null}

          {activeTab === "health" ? (
            <Rows
              title="Health checks"
              add={
                canEdit && checkupTypes.length > 0 ? (
                  <AddButton title="Add health check">
                    <form action={addHealthRecord} className={r.dialogForm}>
                      {hidden}
                      <HealthFields checkupTypes={checkupTypes} clearanceTypes={clearanceTypes} />
                      <Actions label="Add" pending="Adding…" />
                    </form>
                  </AddButton>
                ) : null
              }
              note={
                canEdit && checkupTypes.length === 0 ? (
                  <div className={`${a.formNote} ${a.noteAmber}`}>
                    No checkup types yet. <Link href="/core/masters">Add them in Masters →</Link>
                  </div>
                ) : null
              }
              emptyText="No health checks yet."
              items={profile.healthRecords.map((h) => ({
                key: h.healthId,
                isActive: h.isActive,
                icon: <HeartPulse size={18} aria-hidden />,
                name: `${h.checkupTypeLabel ?? "Checkup"}${h.checkupDate ? ` · ${formatIndiaDate(h.checkupDate)}` : ""}`,
                sub:
                  [h.result, h.remarks, h.validUntil ? `Valid until ${formatIndiaDate(h.validUntil)}` : null]
                    .filter(Boolean)
                    .join(" · ") || "—",
                mid: (
                  <>
                    {isHealthOutcome(h.outcome) ? (
                      <span
                        className={`${sky.pill} ${h.outcome === "satisfactory" ? sky.pillGreen : sky.pillAmber}`}
                      >
                        {h.outcome === "satisfactory" ? "Satisfactory" : HEALTH_OUTCOME_SHORT[h.outcome]}
                      </span>
                    ) : null}
                    {h.checkupTypeId && clearanceTypeIds.has(h.checkupTypeId) ? (
                      <span className={`${sky.pill} ${sky.pillSky}`}>Clinical clearance</span>
                    ) : null}
                    {h.fileUrl ? (
                      <a href={h.fileUrl} target="_blank" rel="noreferrer" className={a.nameLink}>
                        Report
                      </a>
                    ) : null}
                  </>
                ),
                actions: canEdit ? (
                  <>
                    {h.isActive ? (
                      <SkyDialogButton label="Edit" className={ghostSmall} title="Edit health check">
                        <form action={updateHealthRecord} className={r.dialogForm}>
                          {hidden}
                          <input type="hidden" name="id" value={h.healthId} />
                          <HealthFields
                            checkupTypes={checkupTypes}
                            clearanceTypes={clearanceTypes}
                            value={h}
                          />
                          <Actions label="Save" pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null}
                    <Toggle action={toggleHealthRecordActive} id={h.healthId} isActive={h.isActive} hidden={hidden} />
                  </>
                ) : null,
              }))}
            />
          ) : null}

          {docbook ? (
            docbook.programme ? (
              <DocbookDetailsForm
                today={todayKolkataIso()}
                canEdit={canEdit}
                d={{
                  studentId,
                  registrationNo: profile.councilEnrollmentNo ?? "",
                  registeredOn: docbook.registeredOn ?? "",
                  completedOn: docbook.completedOn ?? "",
                  monetaryHelp: docbook.monetaryHelp,
                  activities: docbook.activities,
                  awards: docbook.awards,
                  years: docbookYears(docbook),
                }}
              />
            ) : (
              <p className={a.none}>No enrollment yet.</p>
            )
          ) : null}

          {activeTab === "leave" ? (
            <div className={`${a.stack} ${st.record}`}>
              <Rows
                title={leave ? `Days left, ${leave.ayLabel}` : "Days left"}
                emptyText="No leave rules for this year."
                items={(leave?.types ?? []).map((t, i) => ({
                  key: t.leaveTypeId || -1 - i,
                  isActive: true,
                  icon: <CalendarRange size={18} aria-hidden />,
                  name: t.leaveTypeName,
                  sub: `${t.availedDays} taken`,
                  mid: (
                    <span>
                      <strong className={t.remainingDays <= 0 ? st.short : undefined}>{t.remainingDays}</strong> of{" "}
                      {t.allowedDays} days left
                    </span>
                  ),
                  actions:
                    canSetLeaveDays && leave && t.leaveTypeId > 0 ? (
                      <SkyDialogButton
                        label="Change days"
                        className={ghostSmall}
                        title={`${t.leaveTypeName} for ${profile.name}`}
                      >
                        <form action={adjustStudentLeaveBalance} className={r.dialogForm}>
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input type="hidden" name="enrollmentId" value={leave.enrollmentId} />
                          <input type="hidden" name="leaveTypeId" value={t.leaveTypeId} />
                          <label>
                            <span className={sky.label}>Days allowed this year</span>
                            <input
                              name="allowedDays"
                              type="number"
                              step="0.5"
                              min={0}
                              max={365}
                              required
                              defaultValue={t.allowedDays}
                              className={sky.input}
                            />
                          </label>
                          <Actions label="Save" pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null,
                }))}
              />
              <Rows
                title="Requests"
                emptyText="No leave requests."
                items={leaveRequests.map((e) => {
                  const status = LEAVE_STATUS[e.status] ?? { label: humanize(e.status), pill: sky.pillGrey };
                  return {
                    key: e.leaveId,
                    isActive: true,
                    icon: <CalendarCheck size={18} aria-hidden />,
                    name: `${e.typeName} · ${e.days} ${e.days === 1 ? "day" : "days"}`,
                    sub: [e.dateRangeLabel, e.reason].filter(Boolean).join(" · "),
                    mid: <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>,
                  };
                })}
              />
            </div>
          ) : null}

          {activeTab === "enrollments" ? (
            <div className={`${a.stack} ${st.record}`}>
              <Rows
                title="Years"
                emptyText="No enrollments."
                items={profile.enrollments.map((e) => ({
                  key: e.enrollmentId,
                  isActive: true,
                  icon: <CalendarRange size={18} aria-hidden />,
                  name: `Year ${e.yearNo} · ${e.ayLabel}`,
                  sub: [
                    `${e.programmeName} · ${e.batchName}`,
                    e.sectionName ? `Section ${e.sectionName}` : null,
                    e.rollNo ? `Roll ${e.rollNo}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                  mid: (
                    <>
                      <span className={`${sky.pill} ${STATUS_PILL[e.status] ?? sky.pillGrey}`}>
                        {statusLabel(e.status)}
                      </span>
                      <span className={`${sky.pill} ${e.isHosteller ? sky.pillAmber : sky.pillGrey}`}>
                        {e.isHosteller ? "Hosteller" : "Day scholar"}
                      </span>
                    </>
                  ),
                  actions: canEdit ? (
                    <SkyDialogButton
                      label={e.isHosteller ? "Make day scholar" : "Make hosteller"}
                      className={ghostSmall}
                      title={e.isHosteller ? "Make day scholar?" : "Make hosteller?"}
                    >
                      <KeepForm action={changeHostel} submitLabel="Change" pendingLabel="Changing…" className={r.dialogForm}>
                        {hidden}
                        <input type="hidden" name="enrollmentId" value={e.enrollmentId} />
                        <input type="hidden" name="isHosteller" value={e.isHosteller ? "0" : "1"} />
                        <p>
                          The hostel fee of Year {e.yearNo} ({e.ayLabel}) {e.isHosteller ? "comes off the bill" : "goes on the bill"}. The Principal and the
                          Accountant are told.
                        </p>
                        <div className={a.gap}>
                          <Text label="Reason" name="reason" value={null} required maxLength={300} />
                        </div>
                      </KeepForm>
                    </SkyDialogButton>
                  ) : null,
                }))}
              />

              {canCerts ? (
                <Rows
                  title="Certificates"
                  add={
                    <Link href="/students/certificates" className={ghostSmall}>
                      Certificates →
                    </Link>
                  }
                  emptyText="No certificate requests."
                  items={profile.certificates.map((c) => ({
                    key: c.requestId,
                    isActive: true,
                    icon: <Award size={18} aria-hidden />,
                    name: c.label,
                    sub: c.issuedOn
                      ? `Issued ${formatIndiaDate(c.issuedOn)}`
                      : c.requestedOn
                        ? `Asked ${formatIndiaDate(String(c.requestedOn).slice(0, 10))}`
                        : "—",
                    mid: (
                      <span className={`${sky.pill} ${CERT_PILL[c.status] ?? sky.pillGrey}`}>
                        {humanize(c.status)}
                      </span>
                    ),
                    actions:
                      c.status === "issued" ? (
                        <a
                          href={`/students/certificates/${c.requestId}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className={ghostSmall}
                        >
                          Open
                        </a>
                      ) : null,
                  }))}
                />
              ) : null}

              {disciplineRecord ? (
                <Rows
                  title="Discipline"
                  add={
                    reportKinds ? <ReportButton kinds={reportKinds} student={{ name: profile.name, admissionNo: profile.admissionNo }} today={todayKolkataIso()} className={ghostSmall} label="Report" /> : null
                  }
                  emptyText="No discipline cases."
                  items={disciplineRecord.map((d) => ({
                    key: d.caseId,
                    isActive: !["cancelled", "dismissed"].includes(d.status),
                    icon: <ShieldAlert size={18} aria-hidden />,
                    name: (
                      <Link href={`/discipline/${d.caseId}`} className={a.nameLink}>
                        {d.title}
                      </Link>
                    ),
                    sub: [d.punishment ?? d.kind, Number(d.fine ?? 0) > 0 ? formatRupees(Number(d.fine)) : null, formatIndiaDate(d.reportedOn)].filter(Boolean).join(" · "),
                    mid: <CaseStatusPill status={d.status} />,
                  }))}
                  offLabel="No punishment"
                />
              ) : null}

              {showAlumni ? (
                <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
                  <div className={a.cardHead}>
                    <h2>Alumni</h2>
                    {canAlumni ? (
                      <SkyDialogButton
                        label={profile.alumni ? "Edit" : "Convert to alumnus"}
                        icon={profile.alumni ? <Pencil size={14} aria-hidden /> : <GraduationCap size={15} aria-hidden />}
                        className={profile.alumni ? ghostSmall : `${sky.button} ${sky.primary} ${sky.small}`}
                        title={profile.alumni ? "Edit alumni details" : "Convert to alumnus"}
                      >
                        <form action={convertToAlumni} className={r.dialogForm}>
                          {hidden}
                          <div className={a.grid2}>
                            <Text
                              label="Year passed"
                              name="graduationYear"
                              value={profile.alumni?.graduationYear?.toString() ?? ""}
                              inputMode="numeric"
                              pattern="[0-9]{4}"
                            />
                            <Text label="Working at" name="currentEmployer" value={profile.alumni?.currentEmployer} />
                            <Text label="Designation" name="designation" value={profile.alumni?.designation} />
                            <Text label="Contact" name="contact" value={profile.alumni?.contact} />
                          </div>
                          <Actions label={profile.alumni ? "Save" : "Convert"} pending="Saving…" />
                        </form>
                      </SkyDialogButton>
                    ) : null}
                  </div>
                  {profile.alumni ? (
                    <dl className={a.facts}>
                      <Fact label="Year passed" value={profile.alumni.graduationYear?.toString()} />
                      <Fact label="Working at" value={profile.alumni.currentEmployer} />
                      <Fact label="Designation" value={profile.alumni.designation} />
                      <Fact label="Contact" value={profile.alumni.contact} />
                    </dl>
                  ) : (
                    <p className={a.none}>Not an alumnus yet.</p>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </SkyPage>
  );
}

// ---- Form field groups ------------------------------------------------------

type Opt = { valueId: number; label: string };

function AddressFields({
  addressTypes,
  value,
}: {
  addressTypes: Opt[];
  value?: {
    addressTypeId: number | null;
    line1: string | null;
    village: string | null;
    postOffice: string | null;
    district: string | null;
    state: string | null;
    pin: string | null;
  };
}) {
  return (
    <div className={a.grid2}>
      <Choose
        label="Type"
        name="addressTypeId"
        value={value?.addressTypeId}
        required
        options={addressTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
      />
      <Text label="House / street" name="line1" value={value?.line1} />
      <Text label="Village / town" name="village" value={value?.village} />
      <Text label="Post office" name="postOffice" value={value?.postOffice} />
      <StateDistrictFields state={value?.state} district={value?.district} />
      <Text label="PIN" name="pin" value={value?.pin} pattern="[0-9]{6}" inputMode="numeric" />
    </div>
  );
}

function GuardianFields({
  relations,
  value,
}: {
  relations: Opt[];
  value?: {
    name: string;
    relationId: number | null;
    phone: string | null;
    email: string | null;
    address: string | null;
  };
}) {
  return (
    <div className={a.grid2}>
      <Text label="Name" name="name" value={value?.name} required />
      <Choose
        label="Relation"
        name="relationId"
        value={value?.relationId}
        required
        options={relations.map((x) => ({ value: String(x.valueId), label: x.label }))}
      />
      <Text label="Phone" name="phone" value={value?.phone} />
      <Text label="Email" name="email" type="email" value={value?.email} />
      <div className={a.span3}>
        <Text label="Address" name="address" value={value?.address} />
      </div>
    </div>
  );
}

function StudyFields({
  levels,
  value,
}: {
  levels: Opt[];
  value?: {
    levelId: number | null;
    boardName: string | null;
    schoolName: string;
    yearOfPassing: number | null;
    marksObtained: number | null;
    marksTotal: number | null;
    percentage: number | null;
  };
}) {
  const n = (x: number | null | undefined) => (x == null ? "" : String(x));
  return (
    <div className={a.grid2}>
      <Choose
        label="Level"
        name="levelId"
        value={value?.levelId}
        required
        options={levels.map((l) => ({ value: String(l.valueId), label: l.label }))}
      />
      <Text label="Board / university" name="boardName" value={value?.boardName} required />
      <Text label="School / college" name="schoolName" value={value?.schoolName} required />
      <Text
        label="Year passed"
        name="yearOfPassing"
        value={n(value?.yearOfPassing)}
        pattern="[0-9]{4}"
        inputMode="numeric"
      />
      <Text label="Marks" name="marksObtained" value={n(value?.marksObtained)} inputMode="decimal" />
      <Text label="Out of" name="marksTotal" value={n(value?.marksTotal)} inputMode="decimal" />
      <Text
        label="Percentage (worked out if left blank)"
        name="percentage"
        value={n(value?.percentage)}
        inputMode="decimal"
      />
    </div>
  );
}

function HealthFields({
  checkupTypes,
  clearanceTypes,
  value,
}: {
  checkupTypes: Opt[];
  clearanceTypes: Opt[];
  value?: {
    checkupTypeId: number | null;
    checkupDate: string | null;
    result: string | null;
    outcome: string;
    validUntil: string | null;
    remarks: string | null;
    fileUrl: string | null;
  };
}) {
  return (
    <>
      <div className={a.grid2}>
        <Choose
          label="Checkup"
          name="checkupTypeId"
          value={value?.checkupTypeId}
          required
          options={checkupTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
        />
        <Text label="Date" name="checkupDate" type="date" value={value?.checkupDate} />
        <Text label="Result" name="result" value={value?.result} placeholder="e.g. Fit / Vaccinated" />
        <label>
          <span className={sky.label}>Outcome</span>
          <select name="outcome" defaultValue={value?.outcome ?? "satisfactory"} className={sky.select}>
            {HEALTH_OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {HEALTH_OUTCOME_LABELS[o]}
              </option>
            ))}
          </select>
        </label>
        <Text label="Valid until (if stated)" name="validUntil" type="date" value={value?.validUntil} />
        <Text label="Remarks" name="remarks" value={value?.remarks} />
        <div className={a.span3}>
          <span className={sky.label}>
            {value?.fileUrl ? "New report (leave empty to keep the current one)" : "Report (optional)"}
          </span>
          <input name="reportFile" type="file" accept=".pdf,image/png,image/jpeg,image/webp" className={a.fileInput} />
        </div>
      </div>
      {clearanceTypes.length > 0 ? (
        <p className={a.subHead}>
          Needs a date: {clearanceTypes.map((t) => t.label).join(", ")}. Add each dose separately.
        </p>
      ) : null}
    </>
  );
}

