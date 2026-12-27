import { eq, isNotNull } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  batch,
  department,
  designation,
  enrollment,
  facultyProfile,
  guardian,
  programme,
  role,
  section,
  staff,
  student,
  studentAddress,
  userAccount,
} from "@/db/schema";
import { readBatchStates } from "@/lib/batch-states";
import { recordAudit } from "@/lib/audit";
import { tryAutoAssignDefaultFeePlanForEnrollment } from "@/lib/billing";
import { isDuplicate } from "@/lib/db-errors";
import { ensureStaffLeaveBalancesForAcademicYear } from "@/lib/leave";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import { getCurrentAcademicYear } from "@/lib/structure";
import { createLeaveBalances } from "@/lib/student-leave";
import { generateNextRollNumber } from "@/lib/students";
import { createUserAccount } from "@/lib/users/create-user-account";
import { STUDENT_ROLE_NAME } from "@/lib/users/account-sync-rules";

import {
  isFacultyStaffType,
  type StaffImportContext,
  type StaffImportData,
  type StudentImportContext,
  type StudentImportData,
} from "./import-rules";

export * from "./import-rules";

const lower = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();

async function loginEmails(): Promise<Set<string>> {
  const rows = await db
    .select({ email: userAccount.email })
    .from(userAccount)
    .where(isNotNull(userAccount.email));
  return new Set(rows.map((r) => lower(r.email)).filter(Boolean));
}

export async function loadStudentImportContext(): Promise<StudentImportContext> {
  const [programmes, batches, sections, categories, bloodGroups, religions, relations, students, rolls, emails, states] =
    await Promise.all([
      db
        .select({ programmeId: programme.programmeId, name: programme.name, durationYears: programme.durationYears })
        .from(programme)
        .where(eq(programme.isActive, 1)),
      db
        .select({
          batchId: batch.batchId,
          programmeId: batch.programmeId,
          name: batch.name,
          startYear: batch.startYear,
        })
        .from(batch),
      db
        .select({ sectionId: section.sectionId, batchId: section.batchId, name: section.name, isActive: section.isActive })
        .from(section),
      getMaster("category"),
      getMaster("blood_group"),
      getMaster("religion"),
      getMaster("relation"),
      db.select({ admissionNo: student.admissionNo }).from(student),
      db
        .select({ batchId: enrollment.batchId, rollNo: enrollment.rollNo })
        .from(enrollment)
        .where(isNotNull(enrollment.rollNo)),
      loginEmails(),
      readBatchStates(),
    ]);

  const opt = (rows: Array<{ valueId: number; code: string; label: string }>) =>
    rows.map((r) => ({ valueId: r.valueId, code: r.code, label: r.label }));

  return {
    programmes: programmes.map((p) => ({ ...p, durationYears: Number(p.durationYears) })),
    batches: batches.map((b) => {
      const state = states.get(b.batchId)?.state;
      return { ...b, startYear: Number(b.startYear), isActive: state === "current", isOver: state === "course_over" || state === "passed_out" };
    }),
    sections: sections.map((s) => ({ ...s, isActive: s.isActive === 1 })),
    categories: opt(categories),
    bloodGroups: opt(bloodGroups),
    religions: opt(religions),
    relations: opt(relations),
    existingAdmissionNos: new Set(students.map((s) => lower(s.admissionNo))),
    existingRolls: new Set(rolls.map((r) => `${r.batchId}|${lower(r.rollNo)}`)),
    loginEmails: emails,
  };
}

export async function loadStaffImportContext(): Promise<StaffImportContext> {
  const [departments, designations, staffTypes, roles, staffRows, emails] = await Promise.all([
    db.select({ deptId: department.deptId, name: department.name }).from(department).where(eq(department.isActive, 1)),
    db
      .select({ designationId: designation.designationId, title: designation.title })
      .from(designation)
      .where(eq(designation.isActive, 1)),
    getMaster("staff_type"),
    db
      .select({ roleId: role.roleId, name: role.name, isSuper: role.isSuper })
      .from(role)
      .where(eq(role.isActive, 1))
      .orderBy(role.name),
    db.select({ employeeCode: staff.employeeCode }).from(staff),
    loginEmails(),
  ]);

  return {
    departments,
    designations,
    staffTypes: staffTypes.map((t) => ({ valueId: t.valueId, code: t.code, label: t.label })),
    // Bulk import never hands out the Student or Super Admin roles.
    grantableRoles: roles
      .filter((r) => r.isSuper !== 1 && r.name !== STUDENT_ROLE_NAME)
      .map((r) => ({ roleId: r.roleId, name: r.name })),
    allRoleNames: roles.map((r) => r.name),
    existingEmployeeCodes: new Set(staffRows.map((s) => lower(s.employeeCode))),
    loginEmails: emails,
  };
}

export type ImportOutcome = {
  imported: number;
  loginsCreated: number;
  feeInvoices: number;
  failed: Array<{ line: number; key: string; name: string; message: string }>;
};

type Rowed<T> = { line: number; data: T };

function failMessage(error: unknown, what: string): string {
  if (isDuplicate(error)) return `${what} already exists (it may have been added meanwhile).`;
  if (error instanceof Error && error.message.startsWith("IMPORT:")) return error.message.slice(7);
  console.error("[import] row failed:", error);
  return "Could not be saved because of an unexpected error.";
}

export async function importStudents(
  rows: Rowed<StudentImportData>[],
  opts: { createFeeInvoices: boolean; actorUserId: number },
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: 0, loginsCreated: 0, feeInvoices: 0, failed: [] };
  const [ay, studentRoles, enrollmentStatuses, addressTypes] = await Promise.all([
    getCurrentAcademicYear(),
    db.select({ roleId: role.roleId }).from(role).where(eq(role.name, STUDENT_ROLE_NAME)).limit(1),
    getMaster("enrollment_status"),
    getMaster("address_type"),
  ]);
  if (!ay) {
    for (const r of rows) {
      outcome.failed.push({ line: r.line, key: r.data.admissionNo, name: r.data.name, message: "No current academic year is set." });
    }
    return outcome;
  }
  const studentRoleId = studentRoles[0]?.roleId ?? null;
  const activeStatusId = enrollmentStatuses.find((s) => s.code === "active")?.valueId ?? null;
  const permanent = addressTypes.find((a) => a.code === "permanent") ?? null;
  const outboxIds: number[] = [];

  for (const { line, data: d } of rows) {
    try {
      const res = await withTransaction(async (tx) => {
        // Serialises roll-number generation per programme, as admission does.
        await tx
          .select({ programmeId: programme.programmeId })
          .from(programme)
          .where(eq(programme.programmeId, d.programmeId))
          .limit(1)
          .for("update");

        const taken = await tx
          .select({ studentId: student.studentId })
          .from(student)
          .where(eq(student.admissionNo, d.admissionNo))
          .limit(1);
        if (taken.length > 0) throw new Error("IMPORT:Admission no is already in the ERP.");

        const rollNo = d.rollNo ?? (await generateNextRollNumber({ batchId: d.batchId, sectionId: d.sectionId }, tx));

        let userId: number | null = null;
        let outboxId: number | null = null;
        if (d.createLogin && d.email && studentRoleId) {
          const account = await createUserAccount(
            {
              email: d.email,
              phone: d.phone,
              name: d.name,
              roleIds: [studentRoleId],
              actorUserId: opts.actorUserId,
              sendCredentialsEmail: true,
            },
            tx,
          );
          userId = account.userId;
          outboxId = account.outboxId;
        }

        const [ins] = await tx.insert(student).values({
          userId,
          applicationId: null,
          admissionNo: d.admissionNo,
          councilEnrollmentNo: d.councilEnrollmentNo,
          name: d.name,
          fatherName: d.fatherName,
          motherName: d.motherName,
          gender: d.gender,
          genderId: null,
          dob: d.dob,
          bloodGroup: d.bloodGroup,
          bloodGroupId: d.bloodGroupId,
          category: d.categoryLabel,
          categoryId: d.categoryId,
          religionId: d.religionId,
          phone: d.phone,
          email: d.email,
          status: "active",
          admissionDate: d.admissionDate,
          createdBy: opts.actorUserId,
        });
        const studentId = Number(ins.insertId);

        if (d.guardian) {
          await tx.insert(guardian).values({
            studentId,
            name: d.guardian.name,
            relation: d.guardian.relation,
            relationId: d.guardian.relationId,
            phone: d.guardian.phone,
            isPrimary: 1,
            isActive: 1,
            createdBy: opts.actorUserId,
          });
        }
        if (d.address) {
          await tx.insert(studentAddress).values({
            studentId,
            addressType: permanent?.label ?? null,
            addressTypeId: permanent?.valueId ?? null,
            line1: d.address.line1,
            district: d.address.district,
            state: d.address.state,
            pin: d.address.pin,
            isActive: 1,
            createdBy: opts.actorUserId,
          });
        }

        const [en] = await tx.insert(enrollment).values({
          studentId,
          batchId: d.batchId,
          ayId: ay.ayId,
          sectionId: d.sectionId,
          yearNo: d.yearNo,
          semesterNo: 1,
          rollNo,
          isHosteller: d.isHosteller ? 1 : 0,
          status: "active",
          statusId: activeStatusId,
          createdBy: opts.actorUserId,
        });
        const enrollmentId = Number(en.insertId);
        await createLeaveBalances(enrollmentId, { actorUserId: opts.actorUserId }, tx);

        let invoiced = false;
        if (opts.createFeeInvoices) {
          const fee = await tryAutoAssignDefaultFeePlanForEnrollment(
            { enrollmentId, actorUserId: opts.actorUserId },
            tx,
          );
          invoiced = fee.assigned;
        }

        await recordAudit(
          {
            userId: opts.actorUserId,
            action: "student.import",
            entityName: "student",
            entityId: studentId,
            newValue: {
              admissionNo: d.admissionNo,
              rollNo,
              name: d.name,
              batchId: d.batchId,
              yearNo: d.yearNo,
              ayId: ay.ayId,
              loginCreated: Boolean(userId),
              feeInvoice: invoiced,
            },
          },
          tx,
        );
        return { outboxId, login: Boolean(userId), invoiced };
      });
      outcome.imported += 1;
      if (res.login) outcome.loginsCreated += 1;
      if (res.invoiced) outcome.feeInvoices += 1;
      if (res.outboxId) outboxIds.push(res.outboxId);
    } catch (error) {
      outcome.failed.push({
        line,
        key: d.admissionNo,
        name: d.name,
        message: failMessage(error, "The admission no, roll no or email"),
      });
    }
  }

  if (outboxIds.length > 0) await dispatchOutboxIds(outboxIds, { background: true });
  return outcome;
}

export async function importStaff(
  rows: Rowed<StaffImportData>[],
  opts: { actorUserId: number },
): Promise<ImportOutcome> {
  const outcome: ImportOutcome = { imported: 0, loginsCreated: 0, feeInvoices: 0, failed: [] };
  const ay = await getCurrentAcademicYear();
  const outboxIds: number[] = [];

  for (const { line, data: d } of rows) {
    try {
      const res = await withTransaction(async (tx) => {
        const taken = await tx
          .select({ staffId: staff.staffId })
          .from(staff)
          .where(eq(staff.employeeCode, d.employeeCode))
          .limit(1);
        if (taken.length > 0) throw new Error("IMPORT:Employee code is already in the ERP.");

        let userId: number | null = null;
        let outboxId: number | null = null;
        if (d.loginRoleId && d.email) {
          const account = await createUserAccount(
            {
              email: d.email,
              phone: d.phone,
              name: d.name,
              roleIds: [d.loginRoleId],
              actorUserId: opts.actorUserId,
              sendCredentialsEmail: true,
            },
            tx,
          );
          userId = account.userId;
          outboxId = account.outboxId;
        }

        const [ins] = await tx.insert(staff).values({
          userId,
          deptId: d.deptId,
          designationId: d.designationId,
          employeeCode: d.employeeCode,
          name: d.name,
          gender: d.gender,
          genderId: null,
          dob: d.dob,
          phone: d.phone,
          email: d.email,
          address: d.address,
          staffType: d.staffTypeCode,
          staffTypeId: d.staffTypeId,
          joinDate: d.joinDate,
          status: "active",
          createdBy: opts.actorUserId,
        });
        const staffId = Number(ins.insertId);

        if (isFacultyStaffType(d.staffTypeCode) || d.councilRegNo || d.specialization) {
          await tx.insert(facultyProfile).values({
            staffId,
            councilFacultyRegNo: d.councilRegNo,
            specialization: d.specialization,
            experienceYears: d.experienceYears,
            isClinicalInstructor: d.staffTypeCode === "clinical_instructor" ? 1 : 0,
          });
        }
        if (ay) {
          await ensureStaffLeaveBalancesForAcademicYear(
            { ayId: ay.ayId, staffId, actorUserId: opts.actorUserId },
            tx,
          );
        }

        await recordAudit(
          {
            userId: opts.actorUserId,
            action: "staff.import",
            entityName: "staff",
            entityId: staffId,
            newValue: {
              employeeCode: d.employeeCode,
              name: d.name,
              deptId: d.deptId,
              designationId: d.designationId,
              staffType: d.staffTypeCode,
              userId,
            },
          },
          tx,
        );
        return { outboxId, login: Boolean(userId) };
      });
      outcome.imported += 1;
      if (res.login) outcome.loginsCreated += 1;
      if (res.outboxId) outboxIds.push(res.outboxId);
    } catch (error) {
      outcome.failed.push({
        line,
        key: d.employeeCode,
        name: d.name,
        message: failMessage(error, "The employee code or email"),
      });
    }
  }

  if (outboxIds.length > 0) await dispatchOutboxIds(outboxIds, { background: true });
  return outcome;
}

/** Live lists shown on the import page so people type values that match. */
export async function loadImportReference() {
  const [s, t] = await Promise.all([loadStudentImportContext(), loadStaffImportContext()]);
  return {
    programmes: s.programmes.map((p) => `${p.name} (years 1–${p.durationYears})`),
    batches: s.batches
      .filter((b) => b.isActive)
      .map((b) => {
        const prog = s.programmes.find((p) => p.programmeId === b.programmeId)?.name ?? "";
        return `${b.name} (${prog}, start year ${b.startYear})`;
      }),
    categories: s.categories.map((c) => c.label),
    relations: s.relations.map((r) => r.label),
    departments: t.departments.map((d) => d.name),
    designations: t.designations.map((d) => d.title),
    staffTypes: t.staffTypes.map((x) => x.label),
    roles: t.grantableRoles.map((r) => r.name),
  };
}

