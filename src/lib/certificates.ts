import { and, asc, count, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  batch,
  bookIssue,
  certificatePrint,
  certificatePrinted,
  certificateRequest,
  disciplinaryAction,
  enrollment,
  institution,
  libraryMember,
  masterValue,
  messageTemplate,
  programme,
  student,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getDues } from "@/lib/billing";
import { amountToIndianWords } from "@/lib/billing-math";
import { SEED_MESSAGE_TEMPLATES } from "@/lib/c1-defaults";
import {
  certCode,
  certificateChecks,
  type CertificateCheck,
  type CertificateFacts,
  enrollmentOn,
  fillCertificate,
  personWords,
} from "@/lib/certificate-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { queueMessageIfActive } from "@/lib/messaging/outbox";
import { getSetting } from "@/lib/settings";

/** A refusal to show to the user; nothing was changed. */
export class CertificateError extends Error {}

export async function generateNextCertificateSerial(
  issuedYear: number,
  externalTx?: Tx,
): Promise<string> {
  const runner = externalTx ?? db;
  const [pattern, existing] = await Promise.all([
    getSetting<string>("numbering.certificate_serial_pattern", "CERT-{YEAR}-{SEQ5}"),
    runner
      .select({ serialNo: certificateRequest.serialNo })
      .from(certificateRequest)
      .where(isNotNull(certificateRequest.serialNo)),
  ]);

  const existingSet = new Set(
    existing.map((r) => r.serialNo?.toUpperCase()).filter(Boolean),
  );
  let seq = existing.length + 1;
  const tpl = pattern?.trim() || "CERT-{YEAR}-{SEQ5}";

  const formatWith = (n: number) =>
    tpl
      .replaceAll("{YEAR}", String(issuedYear))
      .replaceAll("{YY}", String(issuedYear).slice(-2))
      .replace(/\{SEQ(\d*)\}/g, (_m, d: string) =>
        String(n).padStart(d ? Number(d) : 5, "0"),
      );

  while (seq < existing.length + 1000) {
    const candidate = formatWith(seq);
    if (!existingSet.has(candidate.toUpperCase())) return candidate;
    seq += 1;
  }
  return formatWith(Date.now() % 100000);
}

/** Used for a certificate type the college added without its own wording. */
const FALLBACK_BODY = [
  "This is to certify that {{student_name}}, {{parentage}}, {{is_was}} a student of {{programme_name}} ({{batch_years}}) at {{institution_name}}.",
  "",
  "Admission No.: {{admission_no}}",
  "Registration No.: {{registration_no}}",
  "Purpose: {{purpose}}",
].join("\n");

/** The wording from the Templates page; the ERP's own when that one is switched off or missing. */
async function wordingFor(certType: string, label: string): Promise<{ title: string; body: string }> {
  const code = `cert_template_${certCode(certType)}`;
  const [row] = await db.select().from(messageTemplate).where(eq(messageTemplate.code, code)).limit(1);
  const seed = SEED_MESSAGE_TEMPLATES.find((x) => x.code === code);
  const live = row?.isActive === 1 ? row : null;
  return {
    title: live?.subject?.trim() || seed?.subject || label,
    body: live?.body?.trim() || seed?.body || FALLBACK_BODY,
  };
}

/** Whether issued certificates can be kept word for word (migration 58). */
export async function certificatePrintReady(): Promise<boolean> {
  try {
    await db.select({ id: certificatePrint.requestId }).from(certificatePrint).limit(1);
    return true;
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

async function loadRequest(requestId: number) {
  const [row] = await db
    .select({
      request: certificateRequest,
      typeLabel: masterValue.label,
      student,
    })
    .from(certificateRequest)
    .innerJoin(student, eq(certificateRequest.studentId, student.studentId))
    .leftJoin(masterValue, eq(certificateRequest.certTypeId, masterValue.valueId))
    .where(eq(certificateRequest.requestId, requestId))
    .limit(1);
  return row ?? null;
}

async function loadEnrollments(studentIds: number[]) {
  if (studentIds.length === 0) return [];
  return db
    .select({
      studentId: enrollment.studentId,
      enrollmentId: enrollment.enrollmentId,
      rollNo: enrollment.rollNo,
      yearNo: enrollment.yearNo,
      status: enrollment.status,
      batchName: batch.name,
      startYear: batch.startYear,
      endYear: batch.endYear,
      programmeName: programme.name,
      ayLabel: academicYear.label,
      startDate: academicYear.startDate,
      endDate: academicYear.endDate,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(inArray(enrollment.studentId, studentIds))
    .orderBy(asc(enrollment.enrollmentId));
}

/** What to check before issuing, for each request still waiting. */
export async function getCertificateChecks(
  requests: ReadonlyArray<{ requestId: number; studentId: number; certType: string }>,
): Promise<Map<number, CertificateCheck>> {
  const ids = [...new Set(requests.map((x) => x.studentId))];
  if (ids.length === 0) return new Map();
  const [people, enrollments, books, actions] = await Promise.all([
    db
      .select({ studentId: student.studentId, status: student.status, gender: student.gender, dob: student.dob })
      .from(student)
      .where(inArray(student.studentId, ids)),
    loadEnrollments(ids),
    db
      .select({ studentId: student.studentId, issueId: bookIssue.issueId })
      .from(bookIssue)
      .innerJoin(libraryMember, eq(bookIssue.memberId, libraryMember.memberId))
      .innerJoin(student, eq(student.userId, libraryMember.userId))
      .where(and(inArray(student.studentId, ids), isNull(bookIssue.returnedOn))),
    db
      .select({ studentId: enrollment.studentId })
      .from(disciplinaryAction)
      .innerJoin(enrollment, eq(disciplinaryAction.enrollmentId, enrollment.enrollmentId))
      .where(and(inArray(enrollment.studentId, ids), ne(disciplinaryAction.status, "withdrawn"))),
  ]);
  const dues = new Map(
    await Promise.all(enrollments.map(async (e) => [e.enrollmentId, await getDues(e.enrollmentId)] as const)),
  );
  const today = todayKolkataIso();
  const facts = new Map<number, CertificateFacts>(
    people.map((p) => {
      const mine = enrollments.filter((e) => e.studentId === p.studentId);
      const current = enrollmentOn(mine, today);
      return [
        p.studentId,
        {
          studentStatus: p.status,
          hasEnrollment: current !== null,
          totalDue: mine.reduce((sum, e) => sum + dues.get(e.enrollmentId)!.totalDue, 0),
          feesCharged: current ? dues.get(current.enrollmentId)!.netTotal : 0,
          booksOut: books.filter((b) => b.studentId === p.studentId).length,
          disciplineCount: actions.filter((x) => x.studentId === p.studentId).length,
          hasGender: Boolean(p.gender?.trim()),
          hasDob: Boolean(p.dob),
        },
      ];
    }),
  );
  const isTc = (x: { certType: string }) => certCode(x.certType) === "tc";
  // The leaving details are kept only in the saved copy, so a TC can't be issued without it.
  const tcReady = !requests.some(isTc) || (await certificatePrintReady());
  return new Map(
    requests.flatMap((x) => {
      const f = facts.get(x.studentId);
      if (!f) return [];
      const check = certificateChecks(x.certType, f);
      if (isTc(x) && !tcReady) {
        check.blocks.push("Transfer certificates need a database update first (migration 58).");
      }
      return [[x.requestId, check] as const];
    }),
  );
}

export type LeavingDetails = { leavingDate: string; leavingReason: string };

async function composeCertificate(
  row: NonNullable<Awaited<ReturnType<typeof loadRequest>>>,
  p: { serialNo: string | null; onDate: string; leaving?: LeavingDetails | null },
): Promise<{ title: string; body: string }> {
  const { request, student: s } = row;
  const label = row.typeLabel ?? request.certType;
  const [wording, enrollments, inst] = await Promise.all([
    wordingFor(request.certType, label),
    loadEnrollments([s.studentId]),
    db.select({ name: institution.name }).from(institution).limit(1),
  ]);
  const en = enrollmentOn(enrollments, p.onDate);
  const dues = await Promise.all(enrollments.map((e) => getDues(e.enrollmentId)));
  const thisYear = dues.find((d) => d.enrollmentId === en?.enrollmentId);
  const totalDue = dues.reduce((sum, d) => sum + d.totalDue, 0);
  const charged = (thisYear?.netTotal ?? 0) > 0 ? thisYear! : null;
  const money = (n: number) =>
    `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const date = (d: string | null | undefined) => (d ? formatIndiaDate(d) : "");

  const vars: Record<string, string> = {
    cert_type: label,
    student_name: s.name,
    ...personWords({
      name: s.name,
      fatherName: s.fatherName,
      motherName: s.motherName,
      gender: s.gender,
      studentStatus: s.status,
    }),
    father_name: s.fatherName ?? "",
    mother_name: s.motherName ?? "",
    dob: date(s.dob),
    admission_no: s.admissionNo,
    admission_date: date(s.admissionDate),
    roll_no: en?.rollNo ?? "",
    registration_no: s.councilEnrollmentNo ?? "",
    council_enrollment_no: s.councilEnrollmentNo ?? "",
    programme_name: en?.programmeName ?? "",
    batch_name: en?.batchName ?? "",
    batch_years: en ? `${en.startYear}-${en.endYear}` : "",
    year_no: en ? String(en.yearNo) : "",
    academic_year: en?.ayLabel ?? "",
    institution_name: inst[0]?.name ?? env.APP_NAME,
    purpose: request.purpose?.trim() ?? "",
    fee_total: charged ? money(charged.netTotal) : "",
    fee_total_words: charged ? amountToIndianWords(charged.netTotal) : "",
    fee_paid: charged ? money(charged.totalPaid) : "",
    fee_balance: charged ? money(charged.totalDue) : "",
    fees_due: totalDue > 0 ? money(totalDue) : "None",
    leaving_date: date(p.leaving?.leavingDate),
    leaving_reason: p.leaving?.leavingReason ?? "",
    serial_no: p.serialNo ?? "",
    issued_on: formatIndiaDate(p.onDate),
  };
  return { title: fillCertificate(wording.title, vars), body: fillCertificate(wording.body, vars) };
}

/** A certificate as it prints. An issued one comes from the copy kept when it was issued. */
export async function getCertificateDocument(requestId: number) {
  const row = await loadRequest(requestId);
  if (!row) return null;
  const { request } = row;
  const onDate = request.issuedOn ?? todayKolkataIso();
  let kept: { title: string; body: string } | null = null;
  if (request.issuedOn && (await certificatePrintReady())) {
    const [print] = await db
      .select({ title: certificatePrint.title, body: certificatePrint.body })
      .from(certificatePrint)
      .where(eq(certificatePrint.requestId, requestId))
      .limit(1);
    kept = print ?? null;
  }
  return {
    ...(kept ?? (await composeCertificate(row, { serialNo: request.serialNo, onDate }))),
    status: request.status,
    serialNo: request.serialNo,
    date: formatIndiaDate(onDate),
    studentName: row.student.name,
    studentUserId: row.student.userId,
  };
}

/** Notes that an issued certificate was opened for printing, so it leaves the office's list. Nothing before migration 86. */
export async function notePrinted(requestId: number, userId: number): Promise<void> {
  try {
    await db.insert(certificatePrinted).ignore().values({ requestId, printedBy: userId });
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
}

/** Issued certificates nobody has printed yet; null before migration 86. */
export async function countToPrint(): Promise<number | null> {
  try {
    const [row] = await db
      .select({ n: count() })
      .from(certificateRequest)
      .leftJoin(certificatePrinted, eq(certificatePrinted.requestId, certificateRequest.requestId))
      .where(and(eq(certificateRequest.status, "issued"), isNull(certificatePrinted.requestId)));
    return row.n;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** Issues a waiting certificate: gives it the next number and keeps its text. */
export async function issueCertificateRequest(p: {
  requestId: number;
  actorUserId: number;
  /** Needed for a transfer certificate only. */
  leaving: LeavingDetails | null;
}): Promise<{ serialNo: string; studentId: number; outboxId: number | null }> {
  const row = await loadRequest(p.requestId);
  if (!row) throw new CertificateError("Certificate request not found.");
  const { request, student: s } = row;
  const isTc = certCode(request.certType) === "tc";
  const ready = await certificatePrintReady();
  const checks = (await getCertificateChecks([request])).get(p.requestId);
  if (checks && checks.blocks.length > 0) throw new CertificateError(checks.blocks[0]);
  if (isTc && !p.leaving) throw new CertificateError("Enter the date and the reason for leaving.");

  const issuedOn = todayKolkataIso();
  const baseUrl = await getSetting<string>("auth.app_base_url", env.APP_BASE_URL);
  const [inst] = await db.select({ name: institution.name }).from(institution).limit(1);

  return withTransaction(async (tx) => {
    const [locked] = await tx
      .select({ status: certificateRequest.status })
      .from(certificateRequest)
      .where(eq(certificateRequest.requestId, p.requestId))
      .for("update");
    if (locked?.status !== "pending") throw new CertificateError("This request is no longer waiting.");

    const serialNo = await generateNextCertificateSerial(Number(issuedOn.slice(0, 4)), tx);
    const text = await composeCertificate(row, { serialNo, onDate: issuedOn, leaving: isTc ? p.leaving : null });
    await tx
      .update(certificateRequest)
      .set({ status: "issued", issuedOn, issuedBy: p.actorUserId, serialNo })
      .where(eq(certificateRequest.requestId, p.requestId));
    if (ready) await tx.insert(certificatePrint).values({ requestId: p.requestId, ...text });

    const outboxId = s.email
      ? await queueMessageIfActive(
          {
            channel: "email",
            toAddress: s.email,
            templateCode: "certificate_issued",
            variables: {
              institution_name: inst?.name ?? env.APP_NAME,
              student_name: s.name,
              cert_type: row.typeLabel ?? request.certType,
              serial_no: serialNo,
              issued_on: formatIndiaDate(issuedOn),
              action_url: `${baseUrl.replace(/\/+$/, "")}/students/certificates`,
            },
            relatedEntity: "certificate_request",
            relatedId: p.requestId,
          },
          tx,
        )
      : null;

    await recordAudit(
      {
        userId: p.actorUserId,
        action: "certificate.issue",
        entityName: "certificate_request",
        entityId: p.requestId,
        oldValue: { status: "pending" },
        newValue: {
          status: "issued",
          issuedOn,
          serialNo,
          ...(isTc ? p.leaving : {}),
          ...(checks && checks.warnings.length > 0 ? { issuedDespite: checks.warnings } : {}),
        },
      },
      tx,
    );
    return { serialNo, studentId: s.studentId, outboxId };
  });
}

/** Turns down a waiting request, or cancels an issued certificate. The row and its number stay. */
export async function closeCertificateRequest(p: {
  requestId: number;
  actorUserId: number;
  to: "rejected" | "cancelled";
  reason: string;
}): Promise<{ studentId: number; serialNo: string | null }> {
  const from = p.to === "rejected" ? "pending" : "issued";
  return withTransaction(async (tx) => {
    const [row] = await tx
      .select({
        status: certificateRequest.status,
        studentId: certificateRequest.studentId,
        serialNo: certificateRequest.serialNo,
      })
      .from(certificateRequest)
      .where(eq(certificateRequest.requestId, p.requestId))
      .for("update");
    if (!row) throw new CertificateError("Certificate request not found.");
    if (row.status !== from) {
      throw new CertificateError(
        p.to === "rejected" ? "This request is no longer waiting." : "Only an issued certificate can be cancelled.",
      );
    }
    await tx
      .update(certificateRequest)
      .set({ status: p.to, remarks: p.reason })
      .where(eq(certificateRequest.requestId, p.requestId));
    await recordAudit(
      {
        userId: p.actorUserId,
        action: p.to === "rejected" ? "certificate.reject" : "certificate.cancel",
        entityName: "certificate_request",
        entityId: p.requestId,
        oldValue: { status: row.status },
        newValue: { status: p.to, reason: p.reason },
      },
      tx,
    );
    return { studentId: row.studentId, serialNo: row.serialNo };
  });
}
