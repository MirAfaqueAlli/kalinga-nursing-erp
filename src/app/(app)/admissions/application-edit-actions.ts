"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  admissionApplication,
  applicationDocument,
  institution,
  programme,
  student,
} from "@/db/schema";
import {
  addDraftItem,
  cleanDraftItem,
  diffFields,
  DRAFT_KINDS,
  parseDraft,
  removeDraftItem,
  type DraftKind,
} from "@/lib/application-draft";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { env } from "@/lib/env";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster, GENDER_OPTIONS, resolveBloodGroup } from "@/lib/masters";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";
import { encryptSensitiveValue, maskSensitiveNumber } from "@/lib/students";

// ---- helpers ----------------------------------------------------------------

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}

function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}

function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function str(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function orNull(value: FormDataEntryValue | null): string | null {
  const s = str(value);
  return s ? s : null;
}

function appPath(applicationId: number): string {
  return `/admissions/applications/${applicationId}`;
}

const LOCKED_MESSAGE =
  "This applicant has been admitted. Make further changes on the student's record.";

/**
 * Lock the application row and refuse if it has become a student. Everything
 * after admission lives on the student record, so the application is frozen.
 */
async function lockOpenApplication(tx: Tx, applicationId: number) {
  const rows = await tx
    .select()
    .from(admissionApplication)
    .where(eq(admissionApplication.applicationId, applicationId))
    .limit(1)
    .for("update");
  if (rows.length === 0) throw new Error("APP_NOT_FOUND");
  const app = rows[0];
  if (app.status === "admitted") throw new Error("APP_LOCKED");
  const admitted = await tx
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.applicationId, applicationId))
    .limit(1);
  if (admitted.length > 0) throw new Error("APP_LOCKED");
  return app;
}

/** Map the sentinel errors thrown inside transactions to redirects. */
function handleKnown(error: unknown, path: string): void {
  if (!(error instanceof Error)) return;
  if (error.message === "APP_NOT_FOUND") err(path, "Application not found.");
  if (error.message === "APP_LOCKED") err(path, LOCKED_MESSAGE);
  if (error.message === "DOC_NOT_FOUND") err(path, "Document not found on this application.");
  if (error.message.startsWith("USER:")) err(path, error.message.slice(5));
}

// ---- document review: verify / request re-upload / replace ------------------

export async function setApplicationDocumentVerified(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const docId = Number(formData.get("id"));
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  const verified = formData.get("verified") === "1" ? 1 : 0;
  if (!docId || !applicationId) err(path, "Missing document id.");

  try {
    await withTransaction(async (tx) => {
      await lockOpenApplication(tx, applicationId);
      const docs = await tx
        .select({
          verified: applicationDocument.verified,
          reviewStatus: applicationDocument.reviewStatus,
          isActive: applicationDocument.isActive,
        })
        .from(applicationDocument)
        .where(
          and(
            eq(applicationDocument.docId, docId),
            eq(applicationDocument.applicationId, applicationId),
          ),
        )
        .limit(1);
      if (docs.length === 0 || docs[0].isActive !== 1) throw new Error("DOC_NOT_FOUND");

      const reviewStatus = verified ? "verified" : "pending";
      await tx
        .update(applicationDocument)
        .set({
          verified,
          reviewStatus,
          verifiedBy: verified ? session.userId : null,
          verifiedOn: verified ? new Date().toISOString().slice(0, 19).replace("T", " ") : null,
        })
        .where(eq(applicationDocument.docId, docId));

      await recordAudit(
        {
          userId: session.userId,
          action: "application_document.verify",
          entityName: "application_document",
          entityId: docId,
          oldValue: { verified: docs[0].verified === 1, reviewStatus: docs[0].reviewStatus },
          newValue: { verified: verified === 1, reviewStatus },
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    throw error;
  }

  revalidatePath(path);
  ok(path, verified ? "Document verified." : "Verification undone.");
}

export async function requestDocumentReupload(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const docId = Number(formData.get("id"));
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  const reason = str(formData.get("reason")).slice(0, 500);
  if (!docId || !applicationId) err(path, "Missing document id.");
  if (!reason) err(path, "Say why the document must be submitted again.");

  let outboxId: number | null = null;
  let emailed = false;
  try {
    await withTransaction(async (tx) => {
      const app = await lockOpenApplication(tx, applicationId);
      const docs = await tx
        .select()
        .from(applicationDocument)
        .where(
          and(
            eq(applicationDocument.docId, docId),
            eq(applicationDocument.applicationId, applicationId),
          ),
        )
        .limit(1);
      if (docs.length === 0 || docs[0].isActive !== 1) throw new Error("DOC_NOT_FOUND");
      const doc = docs[0];

      await tx
        .update(applicationDocument)
        .set({
          verified: 0,
          reviewStatus: "reupload_requested",
          verifiedBy: null,
          verifiedOn: null,
          remark: reason,
        })
        .where(eq(applicationDocument.docId, docId));

      if (app.email) {
        const [progRows, ayRows, instRows] = await Promise.all([
          tx
            .select({ name: programme.name })
            .from(programme)
            .where(eq(programme.programmeId, app.programmeId))
            .limit(1),
          tx
            .select({ label: academicYear.label })
            .from(academicYear)
            .where(eq(academicYear.ayId, app.ayId))
            .limit(1),
          tx.select({ name: institution.name }).from(institution).limit(1),
        ]);
        outboxId = await queueMessage(
          {
            channel: "email",
            toAddress: app.email,
            templateCode: "application_document_reupload",
            variables: {
              institution_name: instRows[0]?.name ?? env.APP_NAME,
              applicant_name: app.applicantName,
              programme_name: progRows[0]?.name ?? "the programme",
              academic_year: ayRows[0]?.label ?? "",
              application_id: String(applicationId),
              doc_type: doc.docType,
              reason,
            },
            relatedEntity: "application_document",
            relatedId: docId,
          },
          tx,
        );
        emailed = true;
      }

      await recordAudit(
        {
          userId: session.userId,
          action: "application_document.reupload_requested",
          entityName: "application_document",
          entityId: docId,
          oldValue: { verified: doc.verified === 1, reviewStatus: doc.reviewStatus, remark: doc.remark },
          newValue: { verified: false, reviewStatus: "reupload_requested", remark: reason, emailed },
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    if (error instanceof Error && error.message.includes("template")) {
      err(path, "The re-upload email template is missing — run db:seed, then try again.");
    }
    throw error;
  }

  if (outboxId) await dispatchOutboxIds([outboxId]);
  revalidatePath(path);
  ok(
    path,
    emailed
      ? "Re-upload requested and the applicant has been emailed."
      : "Re-upload requested. The applicant has no email address, so tell them directly.",
  );
}

export async function replaceApplicationDocument(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const docId = Number(formData.get("id"));
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  if (!docId || !applicationId) err(path, "Missing document id.");

  const file = formData.get("docFile");
  if (!isUploadFile(file)) err(path, "Choose the new file to upload.");

  // Check before storing the file, then re-check under the lock below.
  const pre = await db
    .select({ status: admissionApplication.status })
    .from(admissionApplication)
    .where(eq(admissionApplication.applicationId, applicationId))
    .limit(1);
  if (pre.length === 0) err(path, "Application not found.");
  if (pre[0].status === "admitted") err(path, LOCKED_MESSAGE);

  let fileUrl: string;
  try {
    fileUrl = await saveUploadedFile({
      file,
      subdir: "applications",
      allowedMimeTypes: DOCUMENT_MIME_TYPES,
    });
  } catch (e) {
    err(path, e instanceof Error ? e.message : "Document upload failed.");
  }

  const rawNum = orNull(formData.get("documentNumber"));
  let docType = "";
  try {
    await withTransaction(async (tx) => {
      await lockOpenApplication(tx, applicationId);
      const docs = await tx
        .select()
        .from(applicationDocument)
        .where(
          and(
            eq(applicationDocument.docId, docId),
            eq(applicationDocument.applicationId, applicationId),
          ),
        )
        .limit(1)
        .for("update");
      if (docs.length === 0 || docs[0].isActive !== 1) throw new Error("DOC_NOT_FOUND");
      const old = docs[0];
      docType = old.docType;

      // The old file stays as history: retired, never deleted.
      await tx
        .update(applicationDocument)
        .set({ isActive: 0 })
        .where(eq(applicationDocument.docId, docId));

      const [res] = await tx.insert(applicationDocument).values({
        applicationId,
        docType: old.docType,
        docTypeId: old.docTypeId,
        fileUrl,
        documentNumberEnc: rawNum
          ? encryptSensitiveValue(rawNum, env.AUTH_SECRET)
          : old.documentNumberEnc,
        documentNumberMasked: rawNum ? maskSensitiveNumber(rawNum) : old.documentNumberMasked,
        verified: 0,
        reviewStatus: "pending",
        replacesDocId: docId,
        remark: null,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "application_document.replace",
          entityName: "application_document",
          entityId: Number(res.insertId),
          oldValue: { docId, fileUrl: old.fileUrl, reviewStatus: old.reviewStatus },
          newValue: { docId: Number(res.insertId), fileUrl, replacesDocId: docId },
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    throw error;
  }

  revalidatePath(path);
  ok(path, `New ${docType} uploaded. It needs verifying.`);
}

// ---- applicant details --------------------------------------------------------

const detailsSchema = z.object({
  applicantName: z.string().trim().min(1, "Applicant name is required.").max(255),
  fatherName: z.string().trim().max(255),
  motherName: z.string().trim().max(255),
  dob: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date of birth is not valid.")]),
  gender: z.union([z.literal(""), z.enum(GENDER_OPTIONS)]),
  bloodGroup: z.string().trim().max(5),
  phone: z.union([
    z.literal(""),
    z.string().regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Phone number is not valid."),
  ]),
  email: z.union([z.literal(""), z.email("Email address is not valid.")]),
  categoryId: z.string(),
  religionId: z.string(),
  qualification: z.string().trim().max(255),
  entranceScore: z.union([
    z.literal(""),
    z
      .string()
      .regex(/^\d{1,3}(\.\d{1,2})?$/, "Entrance score must be a number with up to 2 decimals."),
  ]),
  isHosteller: z.boolean(),
  remarks: z.string().trim().max(500),
});

export async function updateApplicationDetails(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  if (!applicationId) err(path, "Missing application id.");

  const parsed = detailsSchema.safeParse({
    applicantName: str(formData.get("applicantName")),
    fatherName: str(formData.get("fatherName")),
    motherName: str(formData.get("motherName")),
    dob: str(formData.get("dob")),
    gender: str(formData.get("gender")),
    bloodGroup: str(formData.get("bloodGroup")),
    phone: str(formData.get("phone")),
    email: str(formData.get("email")),
    categoryId: str(formData.get("categoryId")),
    religionId: str(formData.get("religionId")),
    qualification: str(formData.get("qualification")),
    entranceScore: str(formData.get("entranceScore")),
    isHosteller: formData.get("isHosteller") === "1" || formData.get("isHosteller") === "on",
    remarks: str(formData.get("remarks")),
  });
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Please check the details.");
  const d = parsed.data;

  if (d.dob && d.dob > todayKolkataIso()) err(path, "Date of birth cannot be in the future.");
  const score = d.entranceScore ? Number(d.entranceScore) : null;
  if (score !== null && score > 999.99) err(path, "Entrance score is too large.");

  const [categories, religions] = await Promise.all([
    getMaster("category"),
    getMaster("religion"),
  ]);
  const categoryId = d.categoryId ? Number(d.categoryId) : null;
  const religionId = d.religionId ? Number(d.religionId) : null;
  if (categoryId && !categories.some((c) => c.valueId === categoryId)) {
    err(path, "Choose a valid category.");
  }
  if (religionId && !religions.some((r) => r.valueId === religionId)) {
    err(path, "Choose a valid religion.");
  }
  const blood = await resolveBloodGroup(d.bloodGroup);
  if (!blood.ok) err(path, blood.error);

  const next = {
    applicantName: d.applicantName,
    fatherName: d.fatherName || null,
    motherName: d.motherName || null,
    dob: d.dob || null,
    gender: d.gender || null,
    bloodGroup: blood.bloodGroup,
    phone: d.phone || null,
    email: d.email || null,
    categoryId,
    religionId,
    qualification: d.qualification || null,
    entranceScore: score !== null ? score.toFixed(2) : null,
    isHosteller: d.isHosteller ? 1 : 0,
    remarks: d.remarks || null,
  };

  let changed = 0;
  try {
    await withTransaction(async (tx) => {
      const app = await lockOpenApplication(tx, applicationId);
      const { oldValue, newValue } = diffFields(app as unknown as Record<string, unknown>, next);
      changed = Object.keys(newValue).length;
      if (changed === 0) return;

      await tx
        .update(admissionApplication)
        .set(next)
        .where(eq(admissionApplication.applicationId, applicationId));
      await recordAudit(
        {
          userId: session.userId,
          action: "application.update",
          entityName: "admission_application",
          entityId: applicationId,
          oldValue,
          newValue,
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    throw error;
  }

  revalidatePath(path);
  revalidatePath("/admissions/applications");
  ok(path, changed ? "Applicant details saved." : "Nothing changed.");
}

// ---- addresses, guardians, education, pre-admission health -------------------

const KIND_LABEL: Record<DraftKind, string> = {
  addresses: "Address",
  guardians: "Guardian",
  previousEducation: "Education record",
  health: "Health record",
};

function readKind(formData: FormData): DraftKind | null {
  const k = str(formData.get("kind"));
  return (DRAFT_KINDS as readonly string[]).includes(k) ? (k as DraftKind) : null;
}

export async function addApplicationDraftItem(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  const kind = readKind(formData);
  if (!applicationId || !kind) err(path, "Missing application or section.");

  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") input[key] = value;
  }

  if (kind === "health") {
    const types = await getMaster("checkup_type");
    if (!types.some((t) => String(t.valueId) === str(formData.get("checkupTypeId")))) {
      err(path, "Choose the checkup type.");
    }
    const date = str(formData.get("checkupDate"));
    if (date && date > todayKolkataIso()) err(path, "Checkup date cannot be in the future.");
  }

  const cleaned = cleanDraftItem(kind, input);
  if ("error" in cleaned) err(path, cleaned.error);

  let item = cleaned.item;
  if (kind === "health") {
    const report = formData.get("reportFile");
    let fileUrl: string | undefined;
    if (isUploadFile(report)) {
      try {
        fileUrl = await saveUploadedFile({
          file: report,
          subdir: "health-reports",
          allowedMimeTypes: DOCUMENT_MIME_TYPES,
        });
      } catch (e) {
        err(path, e instanceof Error ? e.message : "Report upload failed.");
      }
    }
    item = {
      ...item,
      fileUrl,
      recordedBy: session.userId,
      recordedAt: new Date().toISOString(),
    };
  }

  try {
    await withTransaction(async (tx) => {
      const app = await lockOpenApplication(tx, applicationId);
      const draft = addDraftItem(parseDraft(app.draftData), kind, item);
      await tx
        .update(admissionApplication)
        .set({ draftData: draft })
        .where(eq(admissionApplication.applicationId, applicationId));
      await recordAudit(
        {
          userId: session.userId,
          action: `application.${kind}.add`,
          entityName: "admission_application",
          entityId: applicationId,
          newValue: item,
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    throw error;
  }

  revalidatePath(path);
  ok(path, `${KIND_LABEL[kind]} added.`);
}

export async function removeApplicationDraftItem(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const applicationId = Number(formData.get("applicationId"));
  const path = appPath(applicationId);
  const kind = readKind(formData);
  const index = Number(formData.get("index"));
  const fingerprint = str(formData.get("fingerprint"));
  if (!applicationId || !kind) err(path, "Missing application or section.");

  try {
    await withTransaction(async (tx) => {
      const app = await lockOpenApplication(tx, applicationId);
      const draft = parseDraft(app.draftData);
      const removed = (draft[kind] ?? [])[index];
      const next = removeDraftItem(draft, kind, index);
      // The page sends the entry it showed; if someone else edited the list
      // meanwhile, the index may point at a different entry.
      if (!next || !removed || JSON.stringify(removed) !== fingerprint) {
        throw new Error("USER:That entry has already changed. Refresh and try again.");
      }
      await tx
        .update(admissionApplication)
        .set({ draftData: next })
        .where(eq(admissionApplication.applicationId, applicationId));
      await recordAudit(
        {
          userId: session.userId,
          action: `application.${kind}.remove`,
          entityName: "admission_application",
          entityId: applicationId,
          oldValue: removed,
        },
        tx,
      );
    });
  } catch (error) {
    handleKnown(error, path);
    throw error;
  }

  revalidatePath(path);
  ok(path, `${KIND_LABEL[kind]} removed.`);
}
