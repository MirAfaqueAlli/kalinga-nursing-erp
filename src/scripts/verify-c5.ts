import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    admissionApplication,
    applicationDocument,
    auditLog,
    batch,
    department,
    enrollment,
    guardian,
    institution,
    permission,
    previousEducation,
    programme,
    role,
    section,
    student,
    studentAddress,
    studentDocument,
    studentHealth,
    userAccount,
    userRole,
  } = await import("../db/schema");
  const { env } = await import("../lib/env");
  const { getMaster } = await import("../lib/masters");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getSetting } = await import("../lib/settings");
  const { getCurrentAcademicYear } = await import("../lib/structure");
  const {
    encryptSensitiveValue,
    generateNextAdmissionNumber,
    generateNextRollNumber,
    getCurrentEnrollment,
    getEnrollment,
    getStudent,
    getStudentByUserId,
    listEnrollments,
    listStudentsWithEnrollments,
    maskSensitiveNumber,
    revealSensitiveDocumentNumber,
  } = await import("../lib/students");
  const { createUserAccount } = await import("../lib/users/create-user-account");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let secId: number | null = null;
  let appId: number | null = null;
  let appDocId: number | null = null;
  let userId: number | null = null;
  let studentId: number | null = null;
  let addrId: number | null = null;
  let eduId: number | null = null;
  let guardId: number | null = null;
  let docId: number | null = null;
  let healthId: number | null = null;
  let enrollId: number | null = null;

  try {
    // 1. Permission sync & C5 permission check
    await syncPermissionsToDb({ force: true });
    const c5PermRows = await db
      .select({ code: permission.code })
      .from(permission)
      .where(
        inArray(permission.code, [
          "student.admit.override_intake",
          "student.sensitive.view",
          "student.self.view",
        ]),
      );
    assert.equal(c5PermRows.length, 3, "Missing one or more C5 permissions");

    // 2. Verify all C5 master types exist and have seeded values
    const requiredMasterTypes = [
      "address_type",
      "relation",
      "level",
      "application_status",
      "checkup_type",
      "cert_type",
      "payment_mode",
      "document_type",
      "category",
      "religion",
      "enrollment_status",
    ];
    for (const typeCode of requiredMasterTypes) {
      const vals = await getMaster(typeCode);
      assert.ok(vals.length > 0, `Master type '${typeCode}' must have active values`);
    }

    // 3. Verify numbering settings exist
    const admPattern = await getSetting<string>("numbering.admission_no_pattern", "");
    const rollPattern = await getSetting<string>("numbering.roll_no_pattern", "");
    assert.ok(admPattern.length > 0, "Missing numbering.admission_no_pattern setting");
    assert.ok(rollPattern.length > 0, "Missing numbering.roll_no_pattern setting");

    // 4. Schema column smoke queries on new/altered C5 tables
    await Promise.all([
      db.select({ id: studentAddress.addressId }).from(studentAddress).limit(1),
      db.select({ id: previousEducation.id }).from(previousEducation).limit(1),
      db
        .select({
          fatherName: admissionApplication.fatherName,
          motherName: admissionApplication.motherName,
          genderId: admissionApplication.genderId,
          categoryId: admissionApplication.categoryId,
          religionId: admissionApplication.religionId,
          isHosteller: admissionApplication.isHosteller,
          draftData: admissionApplication.draftData,
          intakeOverrideReason: admissionApplication.intakeOverrideReason,
        })
        .from(admissionApplication)
        .limit(1),
      db
        .select({
          docTypeId: applicationDocument.docTypeId,
          verifiedBy: applicationDocument.verifiedBy,
          verifiedOn: applicationDocument.verifiedOn,
          remark: applicationDocument.remark,
          enc: applicationDocument.documentNumberEnc,
          masked: applicationDocument.documentNumberMasked,
        })
        .from(applicationDocument)
        .limit(1),
      db
        .select({
          fatherName: student.fatherName,
          motherName: student.motherName,
          categoryId: student.categoryId,
          religionId: student.religionId,
        })
        .from(student)
        .limit(1),
      db
        .select({ relationId: guardian.relationId, email: guardian.email })
        .from(guardian)
        .limit(1),
      db
        .select({
          docTypeId: studentDocument.docTypeId,
          enc: studentDocument.numberMaskedOrEncrypted,
        })
        .from(studentDocument)
        .limit(1),
      db
        .select({ checkupTypeId: studentHealth.checkupTypeId, fileUrl: studentHealth.fileUrl })
        .from(studentHealth)
        .limit(1),
      db
        .select({ isHosteller: enrollment.isHosteller, statusId: enrollment.statusId })
        .from(enrollment)
        .limit(1),
    ]);

    // 5. Probe structural setup & end-to-end docbook helpers verification
    const currentAy = await getCurrentAcademicYear();
    assert.ok(currentAy, "Current academic year must be seeded");

    const instRows = await db.select().from(institution).limit(1);
    assert.ok(instRows.length > 0, "Institution must be seeded");

    const [
      categories,
      religions,
      addressTypes,
      relations,
      levels,
      docTypes,
      checkupTypes,
      enrollStatuses,
      appStatuses,
      studentRoles,
    ] = await Promise.all([
      getMaster("category"),
      getMaster("religion"),
      getMaster("address_type"),
      getMaster("relation"),
      getMaster("level"),
      getMaster("document_type"),
      getMaster("checkup_type"),
      getMaster("enrollment_status"),
      getMaster("application_status"),
      db.select().from(role).where(eq(role.name, "Student")).limit(1),
    ]);
    assert.ok(studentRoles.length > 0, "Student role must be seeded");

    const [deptRes] = await db.insert(department).values({
      institutionId: instRows[0].institutionId,
      name: `C5 Probe Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `BSc Probe ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      name: `2026-30 ${suffix}`,
      startYear: 2026,
      endYear: 2030,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [secRes] = await db.insert(section).values({
      batchId,
      name: "A",
      capacity: 30,
      isActive: 1,
    });
    secId = Number(secRes.insertId);

    const genAdm = await generateNextAdmissionNumber(progId);
    const genRoll = await generateNextRollNumber({ batchId, sectionId: secId });
    assert.ok(genAdm.includes("2026") || genAdm.length >= 4);
    assert.ok(genRoll.includes("A") || genRoll.length >= 4);

    // Account with Student role
    const acct = await createUserAccount({
      name: `Probe Student ${suffix}`,
      email: `probe.${suffix}@nursing.edu.in`,
      phone: "9876543210",
      roleIds: [studentRoles[0].roleId],
      sendCredentialsEmail: false,
    });
    userId = acct.userId;

    const admittedStatus = appStatuses.find((s) => s.code === "admitted") ?? appStatuses[0];
    const [appRes] = await db.insert(admissionApplication).values({
      programmeId: progId,
      ayId: currentAy.ayId,
      applicantName: `Probe Student ${suffix}`,
      fatherName: "Rajesh Verma",
      motherName: "Sunita Verma",
      dob: "2006-04-12",
      gender: "Female",
      phone: "9876543210",
      email: `probe.${suffix}@nursing.edu.in`,
      categoryId: categories[0].valueId,
      religionId: religions[0].valueId,
      qualification: "12th PCB",
      entranceScore: "88.50",
      isHosteller: 1,
      status: admittedStatus.code,
      statusId: admittedStatus.valueId,
      appliedOn: "2026-07-01",
    });
    appId = Number(appRes.insertId);

    const aadhaarDocType = docTypes.find((d) => d.code === "aadhaar") ?? docTypes[0];
    const aadhaarRaw = "123456789012";
    const enc = encryptSensitiveValue(aadhaarRaw, env.AUTH_SECRET);
    const masked = maskSensitiveNumber(aadhaarRaw);

    const [appDocRes] = await db.insert(applicationDocument).values({
      applicationId: appId,
      docType: aadhaarDocType.label,
      docTypeId: aadhaarDocType.valueId,
      documentNumberEnc: enc,
      documentNumberMasked: masked,
      verified: 1,
      verifiedBy: userId,
      verifiedOn: "2026-07-02 10:00:00",
      remark: "Original checked",
      isActive: 1,
    });
    appDocId = Number(appDocRes.insertId);

    const [stuRes] = await db.insert(student).values({
      userId,
      applicationId: appId,
      admissionNo: `PROBE-${suffix}`,
      name: `Probe Student ${suffix}`,
      fatherName: "Rajesh Verma",
      motherName: "Sunita Verma",
      gender: "Female",
      dob: "2006-04-12",
      category: categories[0].label,
      categoryId: categories[0].valueId,
      religionId: religions[0].valueId,
      phone: "9876543210",
      email: `probe.${suffix}@nursing.edu.in`,
      status: "active",
      admissionDate: "2026-07-02",
    });
    studentId = Number(stuRes.insertId);

    const [addrRes] = await db.insert(studentAddress).values({
      studentId,
      addressType: addressTypes[0].label,
      addressTypeId: addressTypes[0].valueId,
      line1: "14 Gandhi Nagar",
      district: "Lucknow",
      state: "Uttar Pradesh",
      pin: "226001",
      isActive: 1,
    });
    addrId = Number(addrRes.insertId);

    const [eduRes] = await db.insert(previousEducation).values({
      studentId,
      levelId: levels[0].valueId,
      boardName: "CBSE",
      schoolName: "St. Xavier Inter College",
      yearOfPassing: 2024,
      marksObtained: "435.00",
      marksTotal: "500.00",
      percentage: "87.00",
      isActive: 1,
    });
    eduId = Number(eduRes.insertId);

    const [guardRes] = await db.insert(guardian).values({
      studentId,
      name: "Rajesh Verma",
      relation: relations[0].label,
      relationId: relations[0].valueId,
      phone: "9876543211",
      email: "rajesh@example.com",
      isPrimary: 1,
      isActive: 1,
    });
    guardId = Number(guardRes.insertId);

    const [sDocRes] = await db.insert(studentDocument).values({
      studentId,
      docType: aadhaarDocType.label,
      docTypeId: aadhaarDocType.valueId,
      numberMaskedOrEncrypted: enc,
      numberMasked: masked,
      verified: 1,
      remarks: "Verified",
      isActive: 1,
    });
    docId = Number(sDocRes.insertId);

    const [healthRes] = await db.insert(studentHealth).values({
      studentId,
      checkupType: checkupTypes[0].label,
      checkupTypeId: checkupTypes[0].valueId,
      checkupDate: "2026-07-02",
      result: "Medically Fit",
      isActive: 1,
    });
    healthId = Number(healthRes.insertId);

    const activeEnrollStatus =
      enrollStatuses.find((s) => s.code === "active") ?? enrollStatuses[0];
    const [enRes] = await db.insert(enrollment).values({
      studentId,
      batchId,
      ayId: currentAy.ayId,
      sectionId: secId,
      yearNo: 1,
      semesterNo: 1,
      rollNo: `2026-A-99${suffix}`,
      isHosteller: 1,
      status: activeEnrollStatus.code,
      statusId: activeEnrollStatus.valueId,
    });
    enrollId = Number(enRes.insertId);

    // 6. Test all exported C5 service helpers
    const loaded = await getStudent(studentId);
    assert.ok(loaded, "getStudent must return profile");
    assert.equal(loaded.fatherName, "Rajesh Verma");
    assert.equal(loaded.motherName, "Sunita Verma");
    assert.equal(loaded.addresses.length, 1);
    assert.equal(loaded.previousEducation.length, 1);
    assert.equal(loaded.previousEducation[0].percentage, 87);
    assert.equal(loaded.guardians.length, 1);
    assert.equal(loaded.documents[0].maskedNumber, "XXXX-XXXX-9012");
    assert.equal(loaded.documents[0].hasSensitiveNumber, true);
    assert.equal(loaded.healthRecords.length, 1);
    assert.equal(loaded.currentEnrollment?.isHosteller, true);
    assert.ok(loaded.docbookSections.filter((s) => s.isReady).length >= 3);

    const byUser = await getStudentByUserId(userId);
    assert.equal(byUser?.studentId, studentId);

    const curEn = await getCurrentEnrollment(studentId);
    assert.equal(curEn?.enrollmentId, enrollId);
    assert.equal(curEn?.isHosteller, true);

    const enById = await getEnrollment(enrollId);
    assert.equal(enById?.batchId, batchId);

    const hostellers = await listEnrollments({
      batchId,
      sectionId: secId,
      ayId: currentAy.ayId,
      isHosteller: true,
    });
    assert.equal(hostellers.length, 1);

    const dirMatch = await listStudentsWithEnrollments({
      q: `PROBE-${suffix}`,
      isHosteller: "1",
    });
    assert.equal(dirMatch.length, 1);

    // 7. Audited Aadhaar decrypt reveal
    const revealed = await revealSensitiveDocumentNumber({
      docId,
      studentId,
      actorUserId: userId,
    });
    assert.equal(revealed, aadhaarRaw);

    const revealAudits = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityName, "student_document"),
          eq(auditLog.entityId, String(docId)),
          eq(auditLog.action, "student_document.reveal_sensitive"),
        ),
      );
    assert.ok(revealAudits.length >= 1, "Reveal must log audit entry");

    console.log("C5 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (docId) {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "student_document"),
            eq(auditLog.entityId, String(docId)),
          ),
        );
    }
    if (userId) {
      await db
        .delete(auditLog)
        .where(
          and(eq(auditLog.entityName, "user_account"), eq(auditLog.entityId, String(userId))),
        );
    }
    if (enrollId) await db.delete(enrollment).where(eq(enrollment.enrollmentId, enrollId));
    if (healthId) await db.delete(studentHealth).where(eq(studentHealth.healthId, healthId));
    if (docId) await db.delete(studentDocument).where(eq(studentDocument.docId, docId));
    if (guardId) await db.delete(guardian).where(eq(guardian.guardianId, guardId));
    if (eduId) await db.delete(previousEducation).where(eq(previousEducation.id, eduId));
    if (addrId) await db.delete(studentAddress).where(eq(studentAddress.addressId, addrId));
    if (studentId) await db.delete(student).where(eq(student.studentId, studentId));
    if (appDocId) {
      await db.delete(applicationDocument).where(eq(applicationDocument.docId, appDocId));
    }
    if (appId) {
      await db
        .delete(admissionApplication)
        .where(eq(admissionApplication.applicationId, appId));
    }
    if (secId) await db.delete(section).where(eq(section.sectionId, secId));
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (userId) {
      await db.delete(userRole).where(eq(userRole.userId, userId));
      await db.delete(userAccount).where(eq(userAccount.userId, userId));
    }
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
