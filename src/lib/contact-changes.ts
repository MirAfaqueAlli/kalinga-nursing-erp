/** Phone, email and address changes students ask for, and the documents they uploaded: what the office has to check. */
import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { batch, enrollment, masterValue, student, studentAddress, studentContactRequest, studentDocument } from "@/db/schema";
import type { Address, ChangeKind, ChangeStatus } from "@/lib/contact-change-rules";
import { isPendingMigration } from "@/lib/db-errors";

export type ContactChange = Address & {
  requestId: number;
  studentId: number;
  kind: ChangeKind;
  addressId: number | null;
  phone: string | null;
  email: string | null;
  status: ChangeStatus;
  decisionNote: string | null;
  createdAt: string;
};

const COLUMNS = {
  requestId: studentContactRequest.requestId,
  studentId: studentContactRequest.studentId,
  kind: studentContactRequest.kind,
  addressId: studentContactRequest.addressId,
  phone: studentContactRequest.phone,
  email: studentContactRequest.email,
  line1: studentContactRequest.line1,
  village: studentContactRequest.village,
  postOffice: studentContactRequest.postOffice,
  district: studentContactRequest.district,
  state: studentContactRequest.state,
  pin: studentContactRequest.pin,
  status: studentContactRequest.status,
  decisionNote: studentContactRequest.decisionNote,
  createdAt: studentContactRequest.createdAt,
};

/** Null while migration 89 has not been run. */
async function untilMigrated<T>(work: Promise<T>): Promise<T | null> {
  try {
    return await work;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** What a student asked for, the latest first; null while migration 89 has not been run. */
export async function listMyChanges(studentId: number, q: typeof db | Tx = db): Promise<ContactChange[] | null> {
  return untilMigrated(
    q
      .select(COLUMNS)
      .from(studentContactRequest)
      .where(and(eq(studentContactRequest.studentId, studentId), ne(studentContactRequest.status, "withdrawn")))
      .orderBy(desc(studentContactRequest.requestId)) as Promise<ContactChange[]>,
  );
}

export type ToCheckStudent = { studentId: number; name: string; admissionNo: string; photoUrl: string | null; phone: string | null; email: string | null; batchName: string | null; rollNo: string | null };
export type DocumentToCheck = { docId: number; studentId: number; title: string; number: string | null; note: string | null; fileUrl: string | null; sentAt: string };

const STUDENT = { studentId: student.studentId, name: student.name, admissionNo: student.admissionNo, photoUrl: student.photoUrl, phone: student.phone, email: student.email };
const waitingDocument = and(eq(studentDocument.verified, 0), eq(studentDocument.isActive, 1), eq(student.status, "active"));
const waitingChange = and(eq(studentContactRequest.status, "waiting"), eq(student.status, "active"));

/** Everything the office has to check, who waits longest first. */
export async function listToCheck() {
  const [documents, changes] = await Promise.all([
    db
      .select({
        docId: studentDocument.docId,
        studentId: studentDocument.studentId,
        label: masterValue.label,
        docType: studentDocument.docType,
        number: studentDocument.numberMasked,
        note: studentDocument.remarks,
        fileUrl: studentDocument.fileUrl,
        sentAt: studentDocument.createdAt,
      })
      .from(studentDocument)
      .innerJoin(student, eq(student.studentId, studentDocument.studentId))
      .leftJoin(masterValue, eq(masterValue.valueId, studentDocument.docTypeId))
      .where(waitingDocument)
      .orderBy(asc(studentDocument.docId)),
    untilMigrated(
      db
        .select(COLUMNS)
        .from(studentContactRequest)
        .innerJoin(student, eq(student.studentId, studentContactRequest.studentId))
        .where(waitingChange)
        .orderBy(asc(studentContactRequest.requestId)) as Promise<ContactChange[]>,
    ),
  ]);
  const ids = [...new Set([...documents, ...(changes ?? [])].map((x) => x.studentId))];
  const addressIds = (changes ?? []).flatMap((x) => x.addressId ?? []);
  const [people, places, addresses] = await Promise.all([
    ids.length > 0 ? db.select(STUDENT).from(student).where(inArray(student.studentId, ids)) : [],
    ids.length > 0
      ? db
          .select({ studentId: enrollment.studentId, batchName: batch.name, rollNo: enrollment.rollNo })
          .from(enrollment)
          .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
          .where(and(inArray(enrollment.studentId, ids), eq(enrollment.status, "active")))
      : [],
    addressIds.length > 0 ? db.select().from(studentAddress).where(inArray(studentAddress.addressId, addressIds)) : [],
  ]);
  const place = new Map(places.map((x) => [x.studentId, x]));
  return {
    documents: documents.map(({ label, docType, ...x }): DocumentToCheck => ({ ...x, title: label ?? docType })),
    changes: changes ?? [],
    students: new Map(people.map((x): [number, ToCheckStudent] => [x.studentId, { ...x, batchName: place.get(x.studentId)?.batchName ?? null, rollNo: place.get(x.studentId)?.rollNo ?? null }])),
    addresses: new Map(addresses.map((x): [number, Address] => [x.addressId, x])),
  };
}

export async function countToCheck(): Promise<{ documents: number; changes: number }> {
  const [[documents], changes] = await Promise.all([
    db.select({ n: count() }).from(studentDocument).innerJoin(student, eq(student.studentId, studentDocument.studentId)).where(waitingDocument),
    untilMigrated(db.select({ n: count() }).from(studentContactRequest).innerJoin(student, eq(student.studentId, studentContactRequest.studentId)).where(waitingChange)),
  ]);
  return { documents: Number(documents.n), changes: Number(changes?.[0].n ?? 0) };
}
