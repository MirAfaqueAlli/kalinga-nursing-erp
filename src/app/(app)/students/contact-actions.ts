"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db, withTransaction, type Tx } from "@/db";
import { masterValue, student, studentAddress, studentContactRequest, studentDocument } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { ADDRESS_FIELDS, readAddress, readContact, refusedRemark, type Address, type ChangeKind, type Contact } from "@/lib/contact-change-rules";
import { listMyChanges } from "@/lib/contact-changes";
import { isPendingMigration } from "@/lib/db-errors";
import { getMaster } from "@/lib/masters";
import { reasonError } from "@/lib/student-changes";
import { sendUpdate } from "@/lib/user-updates";
import { syncLoginEmail } from "@/lib/users/account-sync";

type FormState = { error: string } | null;

const MINE = "/students/my-profile";
const TO_CHECK = "/students/to-check";
const NOT_READY = "This isn't switched on yet. Please tell the office.";
const DECIDED = "This has already been decided.";

/** Thrown inside a transaction to undo it and say why. */
class Refused extends Error {}

const text = (formData: FormData, key: string) => {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
};
const typedAddress = (formData: FormData) => Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, text(formData, f)])) as Record<keyof Address, string>;
const pickAddress = (x: Address): Address => Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, x[f]])) as Address;

function done(path: string, message: string, studentId: number): never {
  for (const p of ["/students", MINE, TO_CHECK, "/dashboard", `/students/directory/${studentId}`]) revalidatePath(p);
  redirect(`${path}?notice=${encodeURIComponent(message)}`);
}

async function lockMe(tx: Tx, userId: number) {
  const [me] = await tx
    .select({ studentId: student.studentId, phone: student.phone, email: student.email })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1)
    .for("update");
  if (!me) throw new Refused("Your login isn't linked to a student record. Ask the office.");
  return me;
}

/** Saves what a student asks for, one at a time for each thing. */
async function ask(userId: number, kind: ChangeKind, addressId: number | null, read: (me: Contact, address: Address | null) => { error: string } | Partial<Contact & Address>): Promise<{ studentId: number } | { error: string }> {
  try {
    return await withTransaction(async (tx) => {
      const me = await lockMe(tx, userId);
      const [address] = addressId
        ? await tx
            .select()
            .from(studentAddress)
            .where(and(eq(studentAddress.addressId, addressId), eq(studentAddress.studentId, me.studentId), eq(studentAddress.isActive, 1)))
            .limit(1)
        : [];
      if (addressId && !address) throw new Refused("This address isn't yours any more. Load the page again.");
      const values = read(me, address ? pickAddress(address) : null);
      if ("error" in values) throw new Refused(values.error!);
      const mine = await listMyChanges(me.studentId, tx);
      if (mine === null) throw new Refused(NOT_READY);
      if (mine.some((x) => x.status === "waiting" && x.kind === kind && x.addressId === addressId)) throw new Refused("The office still has your last change. Take it back first.");
      const [res] = await tx.insert(studentContactRequest).values({ studentId: me.studentId, kind, addressId, ...values, createdBy: userId });
      await recordAudit({ userId, action: "student_contact.ask", entityName: "student_contact_request", entityId: Number(res.insertId), newValue: { studentId: me.studentId, kind, addressId, ...values } }, tx);
      return { studentId: me.studentId };
    });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    if (isPendingMigration(e)) return { error: NOT_READY };
    throw e;
  }
}

export async function askContactChange(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.self.view");
  const res = await ask(session.userId, "contact", null, (me) => readContact({ phone: text(formData, "phone"), email: text(formData, "email") }, me));
  if ("error" in res) return res;
  done(MINE, "Sent. The office will check it.", res.studentId);
}

export async function askAddressChange(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.self.view");
  const res = await ask(session.userId, "address", Number(text(formData, "addressId")) || null, (_me, address) => readAddress(typedAddress(formData), address));
  if ("error" in res) return res;
  done(MINE, "Sent. The office will check it.", res.studentId);
}

export async function takeBackChange(formData: FormData): Promise<void> {
  const session = await requirePermission("student.self.view");
  const requestId = Number(text(formData, "requestId"));
  const [me] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, session.userId)).limit(1);
  if (!me) redirect(MINE);
  const [res] = await db
    .update(studentContactRequest)
    .set({ status: "withdrawn" })
    .where(and(eq(studentContactRequest.requestId, requestId), eq(studentContactRequest.studentId, me.studentId), eq(studentContactRequest.status, "waiting")));
  if (res.affectedRows === 0) redirect(`${MINE}?error=${encodeURIComponent(DECIDED)}`);
  await recordAudit({ userId: session.userId, action: "student_contact.take_back", entityName: "student_contact_request", entityId: requestId, newValue: { status: "withdrawn" } });
  done(MINE, "Taken back.", me.studentId);
}

// ---- The office ------------------------------------------------------------------------

/** The reason typed for a refusal; null when it is accepted. */
function readReason(formData: FormData): { error: string } | { reason: string | null } {
  const decision = text(formData, "decision");
  if (decision === "accept") return { reason: null };
  if (decision !== "refuse") return { error: "Accept it or say why not." };
  const reason = text(formData, "reason");
  const error = reasonError(reason);
  return error ? { error } : { reason };
}

export async function decideContactChange(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.profile.edit");
  const requestId = Number(text(formData, "id"));
  const read = readReason(formData);
  if ("error" in read) return read;
  const { reason } = read;

  let who: { studentId: number; name: string };
  try {
    who = await withTransaction(async (tx) => {
      const [x] = await tx.select().from(studentContactRequest).where(eq(studentContactRequest.requestId, requestId)).limit(1).for("update");
      if (!x) throw new Refused("Not found.");
      if (x.status === "withdrawn") throw new Refused("The student has taken this back.");
      if (x.status !== "waiting") throw new Refused(DECIDED);
      const [s] = await tx.select({ studentId: student.studentId, name: student.name, userId: student.userId, phone: student.phone, email: student.email }).from(student).where(eq(student.studentId, x.studentId)).limit(1);

      let old: Record<string, unknown> = {};
      if (reason === null && x.kind === "contact") {
        const next = { ...(x.phone ? { phone: x.phone } : {}), ...(x.email ? { email: x.email } : {}) };
        old = { phone: s.phone, email: s.email };
        // Their login email goes with it: that is where a new password is sent.
        if (x.email && (await syncLoginEmail({ userId: s.userId, email: x.email, actorUserId: session.userId, tx })) === "taken") {
          throw new Refused("Another login already uses this email. Say no, with that as the reason.");
        }
        await tx.update(student).set(next).where(eq(student.studentId, s.studentId));
      }
      if (reason === null && x.kind === "address") {
        const next = pickAddress(x);
        if (x.addressId) {
          const [was] = await tx.select().from(studentAddress).where(eq(studentAddress.addressId, x.addressId)).limit(1);
          if (!was || was.isActive !== 1) throw new Refused("This address was switched off meanwhile.");
          old = pickAddress(was);
          await tx.update(studentAddress).set(next).where(eq(studentAddress.addressId, x.addressId));
        } else {
          const types = await getMaster("address_type");
          const type = types.find((t) => t.code === "permanent") ?? types[0];
          await tx.insert(studentAddress).values({ studentId: s.studentId, addressType: type?.code ?? null, addressTypeId: type?.valueId ?? null, ...next, isActive: 1, createdBy: session.userId });
        }
      }
      await tx
        .update(studentContactRequest)
        .set({ status: reason === null ? "accepted" : "refused", decidedBy: session.userId, decidedAt: sql`CURRENT_TIMESTAMP`, decisionNote: reason })
        .where(eq(studentContactRequest.requestId, requestId));
      await recordAudit(
        {
          userId: session.userId,
          action: reason === null ? "student_contact.accept" : "student_contact.refuse",
          entityName: "student_contact_request",
          entityId: requestId,
          oldValue: old,
          newValue: { studentId: s.studentId, kind: x.kind, ...(reason === null ? { phone: x.phone, email: x.email, ...pickAddress(x) } : { reason }) },
        },
        tx,
      );
      const what = x.kind === "address" ? "address" : [x.phone ? "phone number" : null, x.email ? "email" : null].filter(Boolean).join(" and ");
      await sendUpdate([s.userId], { kind: reason === null ? "contact.accepted" : "contact.refused", title: `${reason === null ? "Saved" : "Not accepted"}: your new ${what}`, body: reason, link: MINE }, tx);
      return s;
    });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    if (isPendingMigration(e)) return { error: "Run migration 89 first." };
    throw e;
  }
  done(TO_CHECK, reason === null ? `Saved for ${who.name}.` : `${who.name} is told why not.`, who.studentId);
}

export async function decideDocument(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.profile.edit");
  const docId = Number(text(formData, "id"));
  const read = readReason(formData);
  if ("error" in read) return read;
  const { reason } = read;

  const [doc] = await db
    .select({ studentId: student.studentId, name: student.name, userId: student.userId, label: masterValue.label, docType: studentDocument.docType })
    .from(studentDocument)
    .innerJoin(student, eq(student.studentId, studentDocument.studentId))
    .leftJoin(masterValue, eq(masterValue.valueId, studentDocument.docTypeId))
    .where(eq(studentDocument.docId, docId))
    .limit(1);
  if (!doc) return { error: "Not found." };
  const title = doc.label ?? doc.docType;

  const saved = await withTransaction(async (tx) => {
    // A refused one leaves the list, so the student can upload it again.
    const [res] = await tx
      .update(studentDocument)
      .set(reason === null ? { verified: 1 } : { isActive: 0, remarks: refusedRemark(reason) })
      .where(and(eq(studentDocument.docId, docId), eq(studentDocument.verified, 0), eq(studentDocument.isActive, 1)));
    if (res.affectedRows === 0) return false;
    await recordAudit(
      { userId: session.userId, action: reason === null ? "student_document.verify" : "student_document.refuse", entityName: "student_document", entityId: docId, newValue: reason === null ? { verified: true } : { isActive: false, reason } },
      tx,
    );
    await sendUpdate(
      [doc.userId],
      { kind: reason === null ? "document.checked" : "document.refused", title: reason === null ? `${title}: checked` : `${title}: please upload it again`, body: reason, link: MINE },
      tx,
    );
    return true;
  });
  if (!saved) return { error: DECIDED };
  done(TO_CHECK, reason === null ? `${title} of ${doc.name} is checked.` : `${doc.name} is asked for it again.`, doc.studentId);
}
