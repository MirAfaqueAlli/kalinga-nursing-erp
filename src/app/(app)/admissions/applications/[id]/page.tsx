import { and, asc, desc, eq, inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FileText, Pencil, Plus, RefreshCw, UserCheck } from "lucide-react";

import a from "@/components/admissions/admissions.module.css";
import r from "@/components/sky/rows.module.css";
import { BatchSectionRoll } from "@/components/admissions/batch-section-roll";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkySubmit } from "@/components/sky/submit";
import { StateDistrictFields } from "@/components/students/state-district-fields";
import { db } from "@/db";
import {
  academicYear,
  admissionApplication,
  applicationDocument,
  batch,
  programme,
  section,
  student,
  userAccount,
} from "@/db/schema";
import { getBatchStates } from "@/lib/batch-states";
import { canAdmitFromStatus } from "@/lib/admission-rules";
import { parseDraft, type DraftKind } from "@/lib/application-draft";
import {
  countFreshAdmissions,
  getApplicationDocReadiness,
  hasYear1FeeSetup,
} from "@/lib/admissions";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIndiaDate } from "@/lib/leave-rules";
import { GENDER_OPTIONS, getBloodGroupOptions, getMaster } from "@/lib/masters";
import {
  generateNextAdmissionNumber,
  generateNextRollNumber,
} from "@/lib/students";

import {
  addApplicationDraftItem,
  removeApplicationDraftItem,
  replaceApplicationDocument,
  requestDocumentReupload,
  setApplicationDocumentVerified,
  updateApplicationDetails,
} from "../../application-edit-actions";
import { addApplicationDocument, admitStudent, setApplicationStatus } from "../../actions";

export default async function ApplicationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("student.application.view");
  const { id } = await params;
  const { error, notice } = await searchParams;
  const applicationId = Number(id);
  if (!Number.isFinite(applicationId)) notFound();

  const canEdit = hasPermission(session, "student.application.edit");
  const canAdmit = hasPermission(session, "student.admit");

  const rows = await db
    .select({
      applicationId: admissionApplication.applicationId,
      applicantName: admissionApplication.applicantName,
      fatherName: admissionApplication.fatherName,
      motherName: admissionApplication.motherName,
      dob: admissionApplication.dob,
      gender: admissionApplication.gender,
      genderId: admissionApplication.genderId,
      bloodGroup: admissionApplication.bloodGroup,
      phone: admissionApplication.phone,
      email: admissionApplication.email,
      categoryId: admissionApplication.categoryId,
      religionId: admissionApplication.religionId,
      qualification: admissionApplication.qualification,
      entranceScore: admissionApplication.entranceScore,
      photoUrl: admissionApplication.photoUrl,
      isHosteller: admissionApplication.isHosteller,
      status: admissionApplication.status,
      appliedOn: admissionApplication.appliedOn,
      remarks: admissionApplication.remarks,
      draftData: admissionApplication.draftData,
      programmeId: admissionApplication.programmeId,
      ayId: admissionApplication.ayId,
      programmeName: programme.name,
      ayLabel: academicYear.label,
    })
    .from(admissionApplication)
    .innerJoin(programme, eq(admissionApplication.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(admissionApplication.ayId, academicYear.ayId))
    .where(eq(admissionApplication.applicationId, applicationId))
    .limit(1);

  if (rows.length === 0) notFound();
  const app = rows[0];
  const draft = parseDraft(app.draftData);

  const [
    documents,
    alreadyAdmitted,
    batches,
    categories,
    religions,
    addressTypes,
    relations,
    levels,
    docTypes,
    appStatuses,
    checkupTypes,
    bloodGroups,
  ] = await Promise.all([
    db
      .select({
        docId: applicationDocument.docId,
        docType: applicationDocument.docType,
        docTypeId: applicationDocument.docTypeId,
        fileUrl: applicationDocument.fileUrl,
        documentNumberMasked: applicationDocument.documentNumberMasked,
        verified: applicationDocument.verified,
        reviewStatus: applicationDocument.reviewStatus,
        replacesDocId: applicationDocument.replacesDocId,
        isActive: applicationDocument.isActive,
        createdAt: applicationDocument.createdAt,
        verifiedBy: applicationDocument.verifiedBy,
        verifiedOn: applicationDocument.verifiedOn,
        remark: applicationDocument.remark,
        verifierName: userAccount.username,
      })
      .from(applicationDocument)
      .leftJoin(userAccount, eq(applicationDocument.verifiedBy, userAccount.userId))
      .where(eq(applicationDocument.applicationId, applicationId))
      .orderBy(desc(applicationDocument.docId)),
    db
      .select({ studentId: student.studentId, admissionNo: student.admissionNo })
      .from(student)
      .where(eq(student.applicationId, applicationId))
      .limit(1),
    db
      .select()
      .from(batch)
      .where(and(eq(batch.programmeId, app.programmeId), eq(batch.isActive, 1)))
      .orderBy(desc(batch.startYear))
      // Nobody joins a batch whose course is over.
      .then(async (rows) => {
        const states = await getBatchStates();
        return rows.filter((b) => states.get(b.batchId)?.state === "current");
      }),
    getMaster("category"),
    getMaster("religion"),
    getMaster("address_type"),
    getMaster("relation"),
    getMaster("level"),
    getMaster("document_type"),
    getMaster("application_status"),
    getMaster("checkup_type"),
    getBloodGroupOptions(),
  ]);

  // Replaced files stay as history behind the current one.
  const allDocs = documents;
  const docById = new Map(allDocs.map((d) => [d.docId, d]));
  const currentDocs = allDocs.filter((d) => d.isActive === 1);
  const historyOf = (docId: number) => {
    const out: typeof allDocs = [];
    let prev = docById.get(docId)?.replacesDocId ?? null;
    while (prev && out.length < 20) {
      const d = docById.get(prev);
      if (!d) break;
      out.push(d);
      prev = d.replacesDocId;
    }
    return out;
  };

  const batchIds = batches.map((b) => b.batchId);
  const sections =
    batchIds.length > 0
      ? await db
          .select({
            sectionId: section.sectionId,
            batchId: section.batchId,
            name: section.name,
            capacity: section.capacity,
            batchName: batch.name,
          })
          .from(section)
          .innerJoin(batch, eq(section.batchId, batch.batchId))
          .where(and(inArray(section.batchId, batchIds), eq(section.isActive, 1)))
          .orderBy(asc(batch.name), asc(section.name))
      : [];

  // Fresh Year 1 admissions for (programme, applied year), shown for reference.
  const [admittedCount, readiness, feeReady] = await Promise.all([
    countFreshAdmissions(app.programmeId, app.ayId),
    getApplicationDocReadiness(app.applicationId, app.programmeId),
    hasYear1FeeSetup(app.programmeId, app.ayId),
  ]);

  const defaultBatch = batches[0] ?? null;
  const defaultSection = defaultBatch
    ? sections.find((s) => s.batchId === defaultBatch.batchId) ?? null
    : null;

  const [suggestedAdmissionNo, suggestedRollNo] = await Promise.all([
    generateNextAdmissionNumber(app.programmeId),
    defaultBatch
      ? generateNextRollNumber({
          batchId: defaultBatch.batchId,
          sectionId: defaultSection?.sectionId ?? null,
        })
      : Promise.resolve(""),
  ]);

  const masterLabel = (
    list: Array<{ valueId: number; label: string }>,
    idVal: number | string | null | undefined,
  ) => {
    if (!idVal) return "—";
    return list.find((m) => m.valueId === Number(idVal))?.label ?? "—";
  };

  const primaryDraftGuardian =
    draft.guardians?.find((g) => g.isPrimary) ?? draft.guardians?.[0] ?? null;

  const returnTo = `/admissions/applications/${app.applicationId}`;
  // Admission freezes the application; later changes go on the student record.
  const isOpen = canEdit && app.status !== "admitted" && alreadyAdmitted.length === 0;
  const admitted = alreadyAdmitted[0] ?? null;
  const statusLabel = appStatuses.find((s) => s.code === app.status)?.label ?? app.status;
  const showChange = canEdit && !admitted && app.status !== "admitted";
  const showAdmit = canAdmit && !admitted && canAdmitFromStatus(app.status);
  const statusOptions =
    appStatuses.length > 0
      ? appStatuses
          .filter((s) => s.code !== "admitted")
          .map((s) => ({ code: s.code, label: s.label }))
      : [
          { code: "applied", label: "Applied" },
          { code: "shortlisted", label: "Shortlisted" },
          { code: "waitlisted", label: "Waitlisted" },
          { code: "approved", label: "Approved" },
          { code: "rejected", label: "Rejected" },
        ];
  const docLabel = (d: (typeof currentDocs)[number]) =>
    (d.docTypeId ? docTypes.find((x) => x.valueId === d.docTypeId)?.label : null) ?? d.docType;
  const hasPeople =
    isOpen ||
    !!draft.addresses?.length ||
    !!draft.previousEducation?.length ||
    !!draft.guardians?.length;
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/admissions/applications" }}
        badge="Application"
        badgeText={`${app.programmeName} ${app.ayLabel} · Applied ${formatIndiaDate(app.appliedOn)}`}
        title={app.applicantName}
        actions={
          <>
            {admitted ? (
              <Link
                href={`/students/directory/${admitted.studentId}`}
                className={`${sky.button} ${sky.primary}`}
              >
                Open student record
              </Link>
            ) : null}
            {isOpen ? (
              <SkyDialogButton
                label="Edit details"
                icon={<Pencil size={15} aria-hidden />}
                className={`${sky.button} ${sky.ghost}`}
                title="Edit details"
                dialogClassName={a.wide}
              >
                <form action={updateApplicationDetails} className={r.dialogForm}>
                  <input type="hidden" name="applicationId" value={app.applicationId} />
                  <div className={a.grid3}>
                    <Text label="Name" name="applicantName" value={app.applicantName} required />
                    <Text label="Father's name" name="fatherName" value={app.fatherName} />
                    <Text label="Mother's name" name="motherName" value={app.motherName} />
                    <Text label="Date of birth" name="dob" type="date" value={app.dob} />
                    <Choose
                      label="Gender"
                      name="gender"
                      value={app.gender}
                      options={GENDER_OPTIONS.map((g) => ({ value: g, label: g }))}
                    />
                    <Choose
                      label="Blood group"
                      name="bloodGroup"
                      value={app.bloodGroup}
                      options={bloodGroups.map((b) => ({ value: b, label: b }))}
                    />
                    <Text label="Phone" name="phone" type="tel" value={app.phone} />
                    <Text label="Email" name="email" type="email" value={app.email} />
                    <Text label="Qualification" name="qualification" value={app.qualification} />
                    <Choose
                      label="Category"
                      name="categoryId"
                      value={app.categoryId}
                      options={categories.map((c) => ({ value: String(c.valueId), label: c.label }))}
                    />
                    <Choose
                      label="Religion"
                      name="religionId"
                      value={app.religionId}
                      options={religions.map((x) => ({ value: String(x.valueId), label: x.label }))}
                    />
                    <Text
                      label="Entrance score"
                      name="entranceScore"
                      value={app.entranceScore}
                      inputMode="decimal"
                      pattern="[0-9]{1,3}(\.[0-9]{1,2})?"
                    />
                    <Hostel value={app.isHosteller} />
                    <div className={a.span2}>
                      <Text label="Remarks" name="remarks" value={app.remarks} maxLength={500} />
                    </div>
                  </div>
                  <Actions label="Save" pending="Saving…" />
                </form>
              </SkyDialogButton>
            ) : null}
            {showChange ? (
              <SkyDialogButton
                label="Change status"
                icon={<RefreshCw size={15} aria-hidden />}
                className={`${sky.button} ${sky.ghost}`}
                title="Change status"
              >
                <form action={setApplicationStatus} className={r.dialogForm}>
                  <input type="hidden" name="id" value={app.applicationId} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <label className={sky.label} htmlFor="app-status">
                    Status
                  </label>
                  <select id="app-status" name="status" defaultValue={app.status} className={sky.select}>
                    {statusOptions.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <Actions label="Save" pending="Saving…" />
                </form>
              </SkyDialogButton>
            ) : null}
            {showAdmit ? (
              <SkyDialogButton
                label="Admit"
                icon={<UserCheck size={15} aria-hidden />}
                className={`${sky.button} ${sky.primary}`}
                title={`Admit ${app.applicantName}`}
                dialogClassName={a.wide}
              >
                <div className={r.dialogForm}>
                  {!readiness.ready ? (
                    <div className={`${a.formNote} ${a.noteRed}`}>
                      <strong>Documents aren&apos;t ready yet.</strong>
                      <ul>
                        {readiness.missing.map((g) => (
                          <li key={`m-${g.join("|")}`}>Missing: {g.map(readiness.labelOf).join(" or ")}</li>
                        ))}
                        {readiness.unverifiedRequired.map((g) => (
                          <li key={`u-${g.join("|")}`}>
                            Not verified: {g.map(readiness.labelOf).join(" or ")}
                          </li>
                        ))}
                        {readiness.pendingCount > 0 ? (
                          <li>{readiness.pendingCount} uploaded document(s) waiting to be verified</li>
                        ) : null}
                      </ul>
                    </div>
                  ) : null}
                  {!feeReady ? (
                    <div className={`${a.formNote} ${a.noteAmber}`}>
                      No Year 1 fees set for {app.programmeName} {app.ayLabel}, so no first invoice
                      will be made. <Link href="/fees/setup">Set up fees →</Link>
                    </div>
                  ) : null}
                  {batches.length === 0 ? (
                    <>
                      <div className={`${a.formNote} ${a.noteAmber}`}>
                        No running batch for {app.programmeName}.{" "}
                        <Link href="/admissions/batches">Add a batch first →</Link>
                      </div>
                      <div className={sky.dialogActions}>
                        <SkyCancel label="Close" />
                      </div>
                    </>
                  ) : (
                    <form action={admitStudent}>
                      <input type="hidden" name="applicationId" value={app.applicationId} />
                      <div className={a.grid3}>
                        <Text
                          label="Admission no."
                          name="admissionNo"
                          value={suggestedAdmissionNo}
                          required
                        />
                        <BatchSectionRoll
                          batches={batches.map((b) => ({ batchId: b.batchId, name: b.name }))}
                          sections={sections}
                          defaultBatchId={defaultBatch?.batchId ?? null}
                          defaultSectionId={defaultSection?.sectionId ?? null}
                          suggestedRollNo={suggestedRollNo}
                          inputClass={sky.input}
                          selectClass={sky.select}
                          labelClass={sky.label}
                        />
                        <Text label="Registration no." name="councilEnrollmentNo" value="" />
                        <Hostel value={app.isHosteller} />
                        <Text label="Email (for login)" name="email" type="email" value={app.email} />
                      </div>
                      <details className={a.more}>
                        <summary>Personal details and guardian</summary>
                        <div className={a.grid3}>
                          <Text label="Full name" name="name" value={app.applicantName} required />
                          <Text label="Father's name" name="fatherName" value={app.fatherName} />
                          <Text label="Mother's name" name="motherName" value={app.motherName} />
                          <Text label="Date of birth" name="dob" type="date" value={app.dob} />
                          <Choose
                            label="Gender"
                            name="gender"
                            value={app.gender}
                            options={GENDER_OPTIONS.map((g) => ({ value: g, label: g }))}
                          />
                          <Choose
                            label="Blood group"
                            name="bloodGroup"
                            value={app.bloodGroup}
                            options={bloodGroups.map((b) => ({ value: b, label: b }))}
                          />
                          <Choose
                            label="Category"
                            name="categoryId"
                            value={app.categoryId}
                            options={categories.map((c) => ({ value: String(c.valueId), label: c.label }))}
                          />
                          <Choose
                            label="Religion"
                            name="religionId"
                            value={app.religionId}
                            options={religions.map((x) => ({ value: String(x.valueId), label: x.label }))}
                          />
                          <Text label="Phone" name="phone" value={app.phone} />
                        </div>
                        <p className={a.subHead}>
                          {draft.guardians?.length
                            ? `Another guardian (optional, ${draft.guardians.length} already added)`
                            : "Guardian"}
                        </p>
                        <div className={a.grid3}>
                          <Text
                            label="Name"
                            name="guardianName"
                            value={draft.guardians?.length ? "" : primaryDraftGuardian?.name ?? ""}
                          />
                          <Choose
                            label="Relation"
                            name="guardianRelationId"
                            value=""
                            options={relations.map((x) => ({ value: String(x.valueId), label: x.label }))}
                          />
                          <Text label="Phone" name="guardianPhone" value="" />
                          <Text label="Email" name="guardianEmail" type="email" value="" />
                          <div className={a.span2}>
                            <Text label="Address" name="guardianAddress" value="" />
                          </div>
                        </div>
                      </details>
                      <label className={`${a.check} ${a.checkTop}`}>
                        <input type="checkbox" name="createLogin" value="1" defaultChecked />
                        Make a student login and email it
                      </label>
                      <div className={sky.dialogActions}>
                        <SkyCancel />
                        {readiness.ready ? (
                          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Admitting…">
                            Admit
                          </SkySubmit>
                        ) : (
                          <button type="button" className={`${sky.button} ${sky.primary}`} disabled>
                            Admit
                          </button>
                        )}
                      </div>
                    </form>
                  )}
                </div>
              </SkyDialogButton>
            ) : null}
          </>
        }
      />

      <SkyBanner tone="error" message={error} />
      <SkyBanner tone="ok" message={notice} />

      {admitted ? (
        <div className={`${a.statusLine} ${a.admittedLine} ${sky.rise}`}>
          <UserCheck size={17} aria-hidden />
          <span>
            Admitted · <strong>{admitted.admissionNo}</strong>
          </span>
        </div>
      ) : (
        <div className={`${a.statusLine} ${sky.rise}`}>
          <span className={`${sky.pill} ${PILL[app.status] ?? sky.pillGrey}`}>{statusLabel}</span>
          {app.status !== "rejected" ? (
            <span className={`${sky.pill} ${readiness.ready ? sky.pillGreen : sky.pillAmber}`}>
              {readiness.ready ? "Documents ready" : "Documents not ready"}
            </span>
          ) : null}
          {showAdmit ? (
            <span>
              {admittedCount} admitted in {app.ayLabel}
            </span>
          ) : null}
        </div>
      )}

      <div className={a.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.profile}>
            {app.photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={app.photoUrl} alt="" className={a.bigPhoto} />
            ) : (
              <div className={a.noPhoto}>No photo</div>
            )}
            <dl className={a.facts}>
              <Fact label="Date of birth" value={app.dob ? formatIndiaDate(app.dob) : null} />
              <Fact label="Gender" value={app.gender} />
              <Fact label="Blood group" value={app.bloodGroup} />
              <Fact label="Father" value={app.fatherName} />
              <Fact label="Mother" value={app.motherName} />
              <Fact label="Phone" value={app.phone} />
              <Fact label="Email" value={app.email} wide />
              <Fact label="Category" value={masterLabel(categories, app.categoryId)} />
              <Fact label="Religion" value={masterLabel(religions, app.religionId)} />
              <Fact label="Qualification" value={app.qualification} />
              <Fact label="Entrance score" value={app.entranceScore} />
              <Fact label="Hostel" value={app.isHosteller === 1 ? "Hosteller" : "Day scholar"} />
            </dl>
          </div>
          {app.remarks ? <p className={a.remarks}>{app.remarks}</p> : null}
        </section>

        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <div className={a.cardHead}>
            <h2>Documents</h2>
            {isOpen ? (
              <SkyDialogButton
                label="Add document"
                icon={<Plus size={15} aria-hidden />}
                className={ghostSmall}
                title="Add document"
              >
                <form action={addApplicationDocument} className={r.dialogForm}>
                  <input type="hidden" name="applicationId" value={app.applicationId} />
                  <input type="hidden" name="returnTo" value={returnTo} />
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
                      <label className={sky.label}>File (PDF or image, up to 5 MB)</label>
                      <input
                        name="docFile"
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        className={a.fileInput}
                      />
                    </div>
                    <Text label="Or a link" name="fileUrl" value="" />
                    <Text label="Note" name="remark" value="" />
                  </div>
                  <Actions label="Add" pending="Adding…" />
                </form>
              </SkyDialogButton>
            ) : null}
          </div>

          {!admitted && readiness.requirements.length > 0 ? (
            <ul className={a.chips}>
              {readiness.requirements.map((req) => {
                const codes = Array.isArray(req) ? req : [req];
                const key = codes.join("|");
                const missing = readiness.missing.some((m) => m.join("|") === key);
                const unverified = readiness.unverifiedRequired.some((m) => m.join("|") === key);
                const tone = missing ? sky.pillRed : unverified ? sky.pillAmber : sky.pillGreen;
                const mark = missing ? "✕" : unverified ? "…" : "✓";
                return (
                  <li key={key} className={`${sky.pill} ${tone}`}>
                    {mark} {codes.map(readiness.labelOf).join(" or ")}
                  </li>
                );
              })}
            </ul>
          ) : null}

          {currentDocs.length === 0 ? (
            <p className={a.none}>No documents yet.</p>
          ) : (
            <div>
              {currentDocs.map((d) => {
                const review = REVIEW[d.reviewStatus] ?? REVIEW.pending;
                const history = historyOf(d.docId);
                return (
                  <div key={d.docId} className={a.docRow}>
                    <div>
                      <div className={a.docTitle}>
                        <span>{docLabel(d)}</span>
                        <span className={`${sky.pill} ${review.pill}`}>{review.label}</span>
                        {d.documentNumberMasked ? (
                          <span className={a.masked}>{d.documentNumberMasked}</span>
                        ) : null}
                        {d.fileUrl ? (
                          <a href={d.fileUrl} target="_blank" rel="noreferrer">
                            <FileText size={14} aria-hidden /> View
                          </a>
                        ) : null}
                      </div>
                      {d.verified ? (
                        <div className={`${a.docMeta} ${a.greenNote}`}>
                          Verified by {d.verifierName ?? "staff"}
                          {d.verifiedOn ? ` on ${formatIndiaDate(String(d.verifiedOn).slice(0, 10))}` : ""}
                        </div>
                      ) : null}
                      {d.remark ? (
                        <div
                          className={`${a.docMeta} ${d.reviewStatus === "reupload_requested" ? a.redNote : ""}`}
                        >
                          {d.reviewStatus === "reupload_requested" ? "Re-upload: " : ""}
                          {d.remark}
                        </div>
                      ) : null}
                      {history.length > 0 ? (
                        <div className={a.docMeta}>
                          Earlier:{" "}
                          {history.map((h, i) => {
                            const when = formatIndiaDate(String(h.createdAt).slice(0, 10));
                            return (
                              <span key={h.docId}>
                                {i > 0 ? " · " : ""}
                                {h.fileUrl ? (
                                  <a href={h.fileUrl} target="_blank" rel="noreferrer">
                                    {when}
                                  </a>
                                ) : (
                                  when
                                )}
                              </span>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                    {isOpen ? (
                      <div className={a.docActions}>
                        <form action={setApplicationDocumentVerified}>
                          <input type="hidden" name="id" value={d.docId} />
                          <input type="hidden" name="applicationId" value={app.applicationId} />
                          <input type="hidden" name="verified" value={d.verified ? "0" : "1"} />
                          <SkySubmit
                            className={d.verified ? ghostSmall : `${sky.button} ${sky.primary} ${sky.small}`}
                            pendingLabel="Saving…"
                          >
                            {d.verified ? "Undo verify" : "Verify"}
                          </SkySubmit>
                        </form>
                        <SkyDialogButton
                          label="Re-upload"
                          className={ghostSmall}
                          title={`${docLabel(d)}: new file`}
                        >
                          <form action={replaceApplicationDocument} className={r.dialogForm}>
                            <input type="hidden" name="id" value={d.docId} />
                            <input type="hidden" name="applicationId" value={app.applicationId} />
                            <label className={sky.label}>New file (the old one is kept)</label>
                            <input
                              name="docFile"
                              type="file"
                              required
                              accept=".pdf,image/png,image/jpeg,image/webp"
                              className={a.fileInput}
                            />
                            <div className={a.gap}>
                              <Text label="New number (optional)" name="documentNumber" value="" />
                            </div>
                            <Actions label="Upload" pending="Uploading…" />
                          </form>
                          <form action={requestDocumentReupload} className={r.dangerZone}>
                            <input type="hidden" name="id" value={d.docId} />
                            <input type="hidden" name="applicationId" value={app.applicationId} />
                            <label className={sky.label}>Or ask the applicant for a new one</label>
                            <textarea
                              name="reason"
                              required
                              maxLength={500}
                              rows={2}
                              placeholder="e.g. Scan is blurred"
                              className={sky.input}
                            />
                            <div className={sky.dialogActions}>
                              <SkySubmit className={`${sky.button} ${sky.danger}`} pendingLabel="Sending…">
                                {app.email ? "Ask and email" : "Ask for re-upload"}
                              </SkySubmit>
                            </div>
                          </form>
                        </SkyDialogButton>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {hasPeople ? (
          <div className={a.three}>
            <ItemCard
              title="Addresses"
              open={isOpen}
              applicationId={app.applicationId}
              kind="addresses"
              addTitle="Add address"
              items={(draft.addresses ?? []).map((x) => ({
                raw: x,
                head: masterLabel(addressTypes, x.addressTypeId),
                text:
                  [x.line1, x.village, x.postOffice, x.district, x.state, x.pin]
                    .filter(Boolean)
                    .join(", ") || "—",
              }))}
              fields={
                <div className={a.grid2}>
                  <Choose
                    label="Type"
                    name="addressTypeId"
                    value=""
                    options={addressTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
                  />
                  <Text label="House / street" name="line1" value="" />
                  <Text label="Village / town" name="village" value="" />
                  <Text label="Post office" name="postOffice" value="" />
                  <StateDistrictFields />
                  <Text label="PIN" name="pin" value="" pattern="[0-9]{6}" inputMode="numeric" />
                </div>
              }
            />
            <ItemCard
              title="Guardians"
              open={isOpen}
              applicationId={app.applicationId}
              kind="guardians"
              addTitle="Add guardian"
              items={(draft.guardians ?? []).map((g) => ({
                raw: g,
                head: `${g.name} · ${masterLabel(relations, g.relationId)}${g.isPrimary ? " · Main" : ""}`,
                text: [g.phone, g.email].filter(Boolean).join(" · ") || "—",
              }))}
              fields={
                <div className={a.grid2}>
                  <Text label="Name" name="name" value="" required />
                  <Choose
                    label="Relation"
                    name="relationId"
                    value=""
                    options={relations.map((x) => ({ value: String(x.valueId), label: x.label }))}
                  />
                  <Text label="Phone" name="phone" value="" />
                  <Text label="Email" name="email" type="email" value="" />
                  <div className={a.span3}>
                    <Text label="Address" name="address" value="" />
                  </div>
                  <label className={a.check}>
                    <input type="checkbox" name="isPrimary" value="1" /> Main guardian
                  </label>
                </div>
              }
            />
            <ItemCard
              title="Previous studies"
              open={isOpen}
              applicationId={app.applicationId}
              kind="previousEducation"
              addTitle="Add previous study"
              items={(draft.previousEducation ?? []).map((e) => ({
                raw: e,
                head: `${masterLabel(levels, e.levelId)} · ${e.boardName ?? "—"}`,
                text: `${e.schoolName ?? "—"} (${e.yearOfPassing ?? "—"}) · ${
                  e.percentage
                    ? `${e.percentage}%`
                    : e.marksObtained && e.marksTotal
                      ? `${e.marksObtained}/${e.marksTotal}`
                      : "—"
                }`,
              }))}
              fields={
                <div className={a.grid2}>
                  <Choose
                    label="Level"
                    name="levelId"
                    value=""
                    options={levels.map((l) => ({ value: String(l.valueId), label: l.label }))}
                  />
                  <Text label="Board / university" name="boardName" value="" />
                  <Text label="School / college" name="schoolName" value="" required />
                  <Text
                    label="Year passed"
                    name="yearOfPassing"
                    value=""
                    pattern="[0-9]{4}"
                    inputMode="numeric"
                  />
                  <Text label="Marks" name="marksObtained" value="" inputMode="decimal" />
                  <Text label="Out of" name="marksTotal" value="" inputMode="decimal" />
                  <Text label="Percentage" name="percentage" value="" inputMode="decimal" />
                </div>
              }
            />
          </div>
        ) : null}

        {isOpen || draft.health?.length ? (
          <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
            <div className={a.cardHead}>
              <h2>Health checks</h2>
              {isOpen && checkupTypes.length > 0 ? (
                <SkyDialogButton
                  label="Add checkup"
                  icon={<Plus size={15} aria-hidden />}
                  className={ghostSmall}
                  title="Add checkup"
                >
                  <form action={addApplicationDraftItem} className={r.dialogForm}>
                    <input type="hidden" name="applicationId" value={app.applicationId} />
                    <input type="hidden" name="kind" value="health" />
                    <div className={a.grid2}>
                      <Choose
                        label="Checkup"
                        name="checkupTypeId"
                        value=""
                        required
                        options={checkupTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
                      />
                      <Text label="Date" name="checkupDate" type="date" value="" />
                      <Text label="Result" name="result" value="" placeholder="e.g. Fit" />
                      <Text label="Remarks" name="remarks" value="" />
                      <div className={a.span3}>
                        <label className={sky.label}>Report (optional)</label>
                        <input
                          name="reportFile"
                          type="file"
                          accept=".pdf,image/png,image/jpeg,image/webp"
                          className={a.fileInput}
                        />
                      </div>
                    </div>
                    <Actions label="Add" pending="Adding…" />
                  </form>
                </SkyDialogButton>
              ) : null}
            </div>
            {isOpen && checkupTypes.length === 0 ? (
              <div className={`${a.formNote} ${a.noteAmber}`}>
                No checkup types yet. <Link href="/core/masters">Add them in Masters →</Link>
              </div>
            ) : null}
            {draft.health?.length ? (
              <ul className={a.items}>
                {draft.health.map((h, idx) => (
                  <li key={idx}>
                    <div>
                      <strong>
                        {masterLabel(checkupTypes, h.checkupTypeId)}
                        {h.checkupDate ? ` · ${formatIndiaDate(h.checkupDate)}` : ""}
                      </strong>
                      {[h.result, h.remarks].filter(Boolean).join(" · ") || "—"}
                      {h.fileUrl ? (
                        <>
                          {" · "}
                          <a href={h.fileUrl} target="_blank" rel="noreferrer">
                            Report
                          </a>
                        </>
                      ) : null}
                    </div>
                    {isOpen ? (
                      <RemoveItem applicationId={app.applicationId} kind="health" index={idx} item={h} />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={a.none}>None yet.</p>
            )}
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}

const PILL: Record<string, string> = {
  applied: sky.pillSky,
  shortlisted: sky.pillSky,
  waitlisted: sky.pillAmber,
  approved: sky.pillGreen,
  admitted: sky.pillGreen,
  rejected: sky.pillRed,
};

const REVIEW: Record<string, { label: string; pill: string }> = {
  pending: { label: "Not checked", pill: sky.pillAmber },
  verified: { label: "Verified", pill: sky.pillGreen },
  reupload_requested: { label: "Re-upload asked", pill: sky.pillRed },
};

function Fact({
  label,
  value,
  wide,
}: {
  label: string;
  value: string | null | undefined;
  wide?: boolean;
}) {
  return (
    <div className={wide ? a.factWide : undefined}>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

function Text({
  label,
  name,
  value,
  type = "text",
  required,
  maxLength,
  pattern,
  inputMode,
  placeholder,
}: {
  label: string;
  name: string;
  value: string | null | undefined;
  type?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  inputMode?: "numeric" | "decimal";
  placeholder?: string;
}) {
  return (
    <label>
      <span className={sky.label}>{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        maxLength={maxLength}
        pattern={pattern}
        inputMode={inputMode}
        placeholder={placeholder}
        defaultValue={value ?? ""}
        className={sky.input}
      />
    </label>
  );
}

function Choose({
  label,
  name,
  value,
  options,
  required,
}: {
  label: string;
  name: string;
  value: string | number | null | undefined;
  options: Array<{ value: string; label: string }>;
  required?: boolean;
}) {
  return (
    <label>
      <span className={sky.label}>{label}</span>
      <select
        name={name}
        required={required}
        defaultValue={value == null ? "" : String(value)}
        className={sky.select}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Hostel({ value }: { value: number }) {
  return (
    <label>
      <span className={sky.label}>Hostel</span>
      <select name="isHosteller" defaultValue={String(value)} className={sky.select}>
        <option value="0">Day scholar</option>
        <option value="1">Hosteller</option>
      </select>
    </label>
  );
}

function Actions({ label, pending }: { label: string; pending: string }) {
  return (
    <div className={sky.dialogActions}>
      <SkyCancel />
      <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel={pending}>
        {label}
      </SkySubmit>
    </div>
  );
}

function RemoveItem({
  applicationId,
  kind,
  index,
  item,
}: {
  applicationId: number;
  kind: DraftKind;
  index: number;
  item: unknown;
}) {
  return (
    <form action={removeApplicationDraftItem}>
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="index" value={index} />
      <input type="hidden" name="fingerprint" value={JSON.stringify(item)} />
      <button className={a.removeBtn}>Remove</button>
    </form>
  );
}

function ItemCard({
  title,
  open,
  applicationId,
  kind,
  addTitle,
  items,
  fields,
}: {
  title: string;
  open: boolean;
  applicationId: number;
  kind: DraftKind;
  addTitle: string;
  items: Array<{ raw: unknown; head: string; text: string }>;
  fields: React.ReactNode;
}) {
  return (
    <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
      <div className={a.cardHead}>
        <h2>{title}</h2>
        {open ? (
          <SkyDialogButton
            label="Add"
            icon={<Plus size={15} aria-hidden />}
            className={`${sky.button} ${sky.ghost} ${sky.small}`}
            title={addTitle}
          >
            <form action={addApplicationDraftItem} className={r.dialogForm}>
              <input type="hidden" name="applicationId" value={applicationId} />
              <input type="hidden" name="kind" value={kind} />
              {fields}
              <Actions label="Add" pending="Adding…" />
            </form>
          </SkyDialogButton>
        ) : null}
      </div>
      {items.length > 0 ? (
        <ul className={a.items}>
          {items.map((x, idx) => (
            <li key={idx}>
              <div>
                <strong>{x.head}</strong>
                {x.text}
              </div>
              {open ? (
                <RemoveItem applicationId={applicationId} kind={kind} index={idx} item={x.raw} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={a.none}>None yet.</p>
      )}
    </section>
  );
}
