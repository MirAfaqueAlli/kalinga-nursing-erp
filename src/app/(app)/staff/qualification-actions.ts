"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db, withTransaction } from "@/db";
import {
  facultyProfile,
  facultyProfileRequest,
  facultyQualification,
  staff,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { deptInScope, getDepartmentScope, NOT_YOUR_DEPARTMENT, PROFILE_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { getStaffByUserId } from "@/lib/leave";
import {
  canOwnerRemoveQualification,
  checkDecision,
  validateCouncilRegNo,
  validateQualificationInput,
  validateRejectionReason,
  verificationsReturnTo,
} from "@/lib/staff-qualification-rules";
import { councilNumberTaken } from "@/lib/staff-qualifications";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";
import { sendUpdate } from "@/lib/user-updates";

const MY_PROFILE = "/staff/my-profile";
const QUEUE = "/staff/verifications";

function back(path: string, kind: "error" | "notice", message: string): never {
  redirect(`${path}?${kind}=${encodeURIComponent(message)}`);
}

function text(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v : "";
}

function revalidateQualificationPaths(staffId: number) {
  revalidatePath("/staff");
  revalidatePath(MY_PROFILE);
  revalidatePath(QUEUE);
  revalidatePath(`/staff/directory/${staffId}`);
}

function currentYearKolkata(): number {
  return Number(
    new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", year: "numeric" }).format(new Date()),
  );
}

async function requireMyStaff(userId: number) {
  const me = await getStaffByUserId(userId);
  if (!me) back(MY_PROFILE, "error", "Your login is not linked to a staff record.");
  return me;
}

async function saveCertificate(file: FormDataEntryValue | null, label: string): Promise<string> {
  if (!isUploadFile(file)) back(MY_PROFILE, "error", `Attach the ${label} (PDF or image).`);
  try {
    return await saveUploadedFile({
      file,
      subdir: "qualifications",
      allowedMimeTypes: DOCUMENT_MIME_TYPES,
    });
  } catch (e) {
    back(MY_PROFILE, "error", e instanceof Error ? e.message : "Upload failed.");
  }
}

// ---- Staff: own qualifications ------------------------------------------------

export async function addMyQualification(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.self.view");
  const me = await requireMyStaff(session.userId);

  const parsed = validateQualificationInput(
    {
      degree: text(formData, "degree"),
      university: text(formData, "university"),
      yearPassed: text(formData, "yearPassed"),
    },
    currentYearKolkata(),
  );
  if (!parsed.ok) back(MY_PROFILE, "error", parsed.error);
  const fileUrl = await saveCertificate(formData.get("certificateFile"), "certificate");

  const [res] = await db.insert(facultyQualification).values({
    staffId: me.staffId,
    ...parsed.value,
    fileUrl,
    verificationStatus: "pending",
    isActive: 1,
    createdBy: session.userId,
  });
  await recordAudit({
    userId: session.userId,
    action: "faculty_qualification.self_add",
    entityName: "faculty_qualification",
    entityId: Number(res.insertId),
    newValue: { staffId: me.staffId, ...parsed.value, fileUrl, verificationStatus: "pending" },
  });

  revalidateQualificationPaths(me.staffId);
  back(MY_PROFILE, "notice", `Added '${parsed.value.degree}'. The Principal will check it.`);
}

export async function removeMyQualification(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.self.view");
  const me = await requireMyStaff(session.userId);
  const qualId = Number(text(formData, "qualId"));

  const rows = await db
    .select()
    .from(facultyQualification)
    .where(
      and(
        eq(facultyQualification.qualId, qualId),
        eq(facultyQualification.staffId, me.staffId),
        eq(facultyQualification.isActive, 1),
      ),
    )
    .limit(1);
  const q = rows[0];
  if (!q) back(MY_PROFILE, "error", "Qualification not found.");
  if (!canOwnerRemoveQualification(q.verificationStatus)) {
    back(MY_PROFILE, "error", "A verified qualification can only be changed by the Principal or the admin.");
  }

  // The office may verify it in the meantime: then it stays.
  const [removed] = await db
    .update(facultyQualification)
    .set({ isActive: 0 })
    .where(and(eq(facultyQualification.qualId, qualId), ne(facultyQualification.verificationStatus, "verified")));
  if (removed.affectedRows === 0) back(MY_PROFILE, "error", "It has just been verified.");
  await recordAudit({
    userId: session.userId,
    action: "faculty_qualification.self_remove",
    entityName: "faculty_qualification",
    entityId: qualId,
    oldValue: { isActive: 1, verificationStatus: q.verificationStatus },
    newValue: { isActive: 0 },
  });

  revalidateQualificationPaths(me.staffId);
  back(MY_PROFILE, "notice", `Removed '${q.degree}'.`);
}

// ---- Staff: council registration number change requests ---------------------

export async function requestCouncilRegChange(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.self.view");
  const me = await requireMyStaff(session.userId);

  const [profileRows, pendingRows] = await Promise.all([
    db.select().from(facultyProfile).where(eq(facultyProfile.staffId, me.staffId)).limit(1),
    db
      .select({ requestId: facultyProfileRequest.requestId })
      .from(facultyProfileRequest)
      .where(
        and(
          eq(facultyProfileRequest.staffId, me.staffId),
          eq(facultyProfileRequest.fieldCode, "council_faculty_reg_no"),
          eq(facultyProfileRequest.status, "pending"),
        ),
      )
      .limit(1),
  ]);
  if (pendingRows[0]) {
    back(MY_PROFILE, "error", "You already have a change waiting to be checked. Take it back first to send a new one.");
  }

  const current = profileRows[0]?.councilFacultyRegNo ?? null;
  const parsed = validateCouncilRegNo(text(formData, "proposedValue"), current);
  if (!parsed.ok) back(MY_PROFILE, "error", parsed.error);
  const note = text(formData, "note").trim().slice(0, 500) || null;
  const proofFileUrl = await saveCertificate(formData.get("proofFile"), "registration certificate");

  const [res] = await db.insert(facultyProfileRequest).values({
    staffId: me.staffId,
    fieldCode: "council_faculty_reg_no",
    currentValue: current,
    proposedValue: parsed.value,
    proofFileUrl,
    note,
    status: "pending",
    requestedBy: session.userId,
    createdBy: session.userId,
  });
  await recordAudit({
    userId: session.userId,
    action: "faculty_profile_request.create",
    entityName: "faculty_profile_request",
    entityId: Number(res.insertId),
    newValue: { field: "council_faculty_reg_no", from: current, to: parsed.value, proofFileUrl },
  });

  revalidateQualificationPaths(me.staffId);
  back(MY_PROFILE, "notice", "Registration number sent. The Principal will check it.");
}

export async function withdrawMyProfileRequest(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.self.view");
  const me = await requireMyStaff(session.userId);
  const requestId = Number(text(formData, "requestId"));

  const result = await db
    .update(facultyProfileRequest)
    .set({ status: "withdrawn" })
    .where(
      and(
        eq(facultyProfileRequest.requestId, requestId),
        eq(facultyProfileRequest.staffId, me.staffId),
        eq(facultyProfileRequest.status, "pending"),
      ),
    );
  if (result[0].affectedRows === 0) back(MY_PROFILE, "error", "Nothing to withdraw.");
  await recordAudit({
    userId: session.userId,
    action: "faculty_profile_request.withdraw",
    entityName: "faculty_profile_request",
    entityId: requestId,
    newValue: { status: "withdrawn" },
  });

  revalidateQualificationPaths(me.staffId);
  back(MY_PROFILE, "notice", "Taken back.");
}

// ---- Office: verify ------------------------------------------------------------

/** Verifiers: every department with `staff.profile.edit`, or the departments one heads. */
async function requireVerifier() {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const scope = await getDepartmentScope(session, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  return { session, scope };
}

type FormState = { error: string } | null;

/** The window stays open on a refusal (KeepForm); a decision goes back to the list as it was. */
function decided(formData: FormData, staffId: number, message: string): never {
  revalidateQualificationPaths(staffId);
  const [path, query] = verificationsReturnTo(formData.get("returnTo")).split("?");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.set("notice", message);
  redirect(`${path}?${params}`);
}

const ALREADY_DECIDED = "This has already been decided.";

export async function decideQualification(_prev: FormState, formData: FormData): Promise<FormState> {
  const { session, scope } = await requireVerifier();
  const qualId = Number(text(formData, "id"));
  const decision = text(formData, "decision");
  if (decision !== "verified" && decision !== "rejected") return { error: "Choose verify or reject." };

  const [row] = await db
    .select({ q: facultyQualification, staffName: staff.name, ownerUserId: staff.userId, deptId: staff.deptId })
    .from(facultyQualification)
    .innerJoin(staff, eq(facultyQualification.staffId, staff.staffId))
    .where(and(eq(facultyQualification.qualId, qualId), eq(facultyQualification.isActive, 1)))
    .limit(1);
  if (!row) return { error: "Not found: the staff member may have removed it." };
  if (!deptInScope(scope, row.deptId)) return { error: NOT_YOUR_DEPARTMENT };
  const blocked = checkDecision({
    status: row.q.verificationStatus,
    ownerUserId: row.ownerUserId,
    deciderUserId: session.userId,
  });
  if (blocked) return { error: blocked };

  let reason: string | null = null;
  if (decision === "rejected") {
    const r = validateRejectionReason(text(formData, "reason"));
    if (!r.ok) return { error: r.error };
    reason = r.value;
  }

  const done = await withTransaction(async (tx) => {
    // The guard in the WHERE makes a double click, or the owner removing it meanwhile, a no-op.
    const [result] = await tx
      .update(facultyQualification)
      .set({
        verificationStatus: decision,
        verifiedBy: session.userId,
        verifiedAt: sql`CURRENT_TIMESTAMP`,
        rejectionReason: reason,
      })
      .where(
        and(
          eq(facultyQualification.qualId, qualId),
          eq(facultyQualification.verificationStatus, "pending"),
          eq(facultyQualification.isActive, 1),
        ),
      );
    if (result.affectedRows === 0) return false;
    await recordAudit(
      {
        userId: session.userId,
        action: `faculty_qualification.${decision === "verified" ? "verify" : "reject"}`,
        entityName: "faculty_qualification",
        entityId: qualId,
        oldValue: { verificationStatus: "pending" },
        newValue: { verificationStatus: decision, rejectionReason: reason },
      },
      tx,
    );
    await sendUpdate(
      [row.ownerUserId],
      {
        kind: `qualification.${decision}`,
        title: decision === "verified" ? `${row.q.degree} verified` : `${row.q.degree} not accepted`,
        body: reason,
        link: MY_PROFILE,
      },
      tx,
    );
    return true;
  });
  if (!done) return { error: ALREADY_DECIDED };

  decided(
    formData,
    row.q.staffId,
    `${row.q.degree} of ${row.staffName} ${decision === "verified" ? "verified" : "rejected"}.`,
  );
}

export async function decideProfileRequest(_prev: FormState, formData: FormData): Promise<FormState> {
  const { session, scope } = await requireVerifier();
  const requestId = Number(text(formData, "id"));
  const decision = text(formData, "decision");
  if (decision !== "approved" && decision !== "rejected") return { error: "Choose approve or reject." };

  const [row] = await db
    .select({ r: facultyProfileRequest, staffName: staff.name, ownerUserId: staff.userId, deptId: staff.deptId })
    .from(facultyProfileRequest)
    .innerJoin(staff, eq(facultyProfileRequest.staffId, staff.staffId))
    .where(eq(facultyProfileRequest.requestId, requestId))
    .limit(1);
  if (!row) return { error: "Request not found." };
  if (!deptInScope(scope, row.deptId)) return { error: NOT_YOUR_DEPARTMENT };
  if (row.r.status === "withdrawn") return { error: "The staff member has withdrawn this change." };
  const blocked = checkDecision({
    status: row.r.status,
    ownerUserId: row.ownerUserId,
    deciderUserId: session.userId,
  });
  if (blocked) return { error: blocked };
  if (row.r.fieldCode !== "council_faculty_reg_no") return { error: "Unknown field." };

  let reason: string | null = null;
  if (decision === "rejected") {
    const r = validateRejectionReason(text(formData, "reason"));
    if (!r.ok) return { error: r.error };
    reason = r.value;
  }

  const refused = await withTransaction(async (tx): Promise<string | null> => {
    if (decision === "approved") {
      const taken = await councilNumberTaken(row.r.proposedValue, row.r.staffId, tx);
      if (taken) return taken;
    }
    const [profile] = await tx
      .select({ regNo: facultyProfile.councilFacultyRegNo })
      .from(facultyProfile)
      .where(eq(facultyProfile.staffId, row.r.staffId))
      .limit(1);
    const oldValue = profile?.regNo ?? null;
    const [result] = await tx
      .update(facultyProfileRequest)
      .set({
        status: decision,
        // The history shows the number this one replaced, even if the office had changed it since.
        ...(decision === "approved" ? { currentValue: oldValue } : {}),
        decidedBy: session.userId,
        decidedAt: sql`CURRENT_TIMESTAMP`,
        decisionNote: reason,
      })
      .where(and(eq(facultyProfileRequest.requestId, requestId), eq(facultyProfileRequest.status, "pending")));
    if (result.affectedRows === 0) return ALREADY_DECIDED;

    if (decision === "approved") {
      await tx
        .insert(facultyProfile)
        .values({ staffId: row.r.staffId, councilFacultyRegNo: row.r.proposedValue })
        .onDuplicateKeyUpdate({ set: { councilFacultyRegNo: row.r.proposedValue } });
    }
    await recordAudit(
      {
        userId: session.userId,
        action: `faculty_profile_request.${decision === "approved" ? "approve" : "reject"}`,
        entityName: "faculty_profile_request",
        entityId: requestId,
        oldValue: decision === "approved" ? { councilFacultyRegNo: oldValue } : { status: "pending" },
        newValue:
          decision === "approved"
            ? { councilFacultyRegNo: row.r.proposedValue, staffId: row.r.staffId }
            : { status: "rejected", reason },
      },
      tx,
    );
    await sendUpdate(
      [row.ownerUserId],
      {
        kind: `council_number.${decision}`,
        title:
          decision === "approved"
            ? `Council registration no. is now ${row.r.proposedValue}`
            : `Council registration no. ${row.r.proposedValue} not accepted`,
        body: reason,
        link: MY_PROFILE,
      },
      tx,
    );
    return null;
  });
  if (refused) return { error: refused };

  decided(
    formData,
    row.r.staffId,
    decision === "approved"
      ? `Council reg. no. of ${row.staffName} is now ${row.r.proposedValue}.`
      : `Council reg. no. change of ${row.staffName} rejected.`,
  );
}
