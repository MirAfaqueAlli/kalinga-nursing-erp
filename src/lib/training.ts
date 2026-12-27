/**
 * Add-on training (BLS, ACLS, NCLEX, IELTS, OET …): staff run programmes,
 * students register themselves (a seat, or the waiting list when full), the
 * office records each student's outcome, and completed students get a
 * certificate number.
 *
 * This module owns `training_program` and `training_enrollment`. Fees go
 * through C11: a seat's fee is one `createInvoiceLine` charge; a reversal is a
 * C11 concession (`addStudentConcessionTx`). Nothing is deleted.
 */

import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  batch,
  enrollment,
  feeHead,
  institution,
  masterValue,
  programme,
  student,
  trainingEnrollment,
  trainingProgram,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { addStudentConcessionTx, createInvoiceLine } from "@/lib/billing";
import { isDuplicate } from "@/lib/db-errors";
import { formatSerial } from "@/lib/exam-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { utcNowSql } from "@/lib/notice-rules";
import { getSetting } from "@/lib/settings";
import {
  canStudentCancel,
  completeProgramError,
  eligibilityError,
  holdsSeat,
  outcomeError,
  programDetailsError,
  publishError,
  reasonError,
  registerDecision,
  registrationClosesOn,
  seatsError,
  shouldReverseFee,
  SEAT_STATUSES,
  type Outcome,
  type ProgramDetails,
  type RegisterOutcome,
} from "@/lib/training-rules";

/** A rule broken by a training write; the message is safe to show. */
export class TrainingError extends Error {}

export async function getTrainingConfig() {
  const [head, reverse, pattern] = await Promise.all([
    getSetting<string>("training.fee_head", "Training Fee"),
    getSetting<boolean>("training.reverse_fee_on_cancel", true),
    getSetting<string>("numbering.training_certificate_pattern", "TRN-{YEAR}-{SEQ4}"),
  ]);
  return {
    feeHeadName: String(head || "Training Fee"),
    reverseOnCancel: reverse !== false,
    certificatePattern: String(pattern || "TRN-{YEAR}-{SEQ4}"),
  };
}

export async function getTrainingCategories(options: { includeInactive?: boolean } = {}) {
  return getMaster("training_category", options);
}

export async function getProgrammeOptions() {
  return db
    .select({ programmeId: programme.programmeId, name: programme.name })
    .from(programme)
    .orderBy(asc(programme.name));
}

// ---- Programmes ----------------------------------------------------------------

export type ProgramView = {
  programId: number;
  title: string;
  categoryId: number | null;
  categoryLabel: string | null;
  provider: string | null;
  description: string | null;
  trainer: string | null;
  venue: string | null;
  schedule: string | null;
  startDate: string;
  endDate: string;
  totalHours: number;
  seats: number;
  fee: number;
  programmeId: number | null;
  programmeName: string | null;
  minYearNo: number | null;
  registrationCloses: string | null;
  closesOn: string;
  givesCertificate: boolean;
  status: string;
  cancelReason: string | null;
  seatsTaken: number;
  waitlisted: number;
};

type ProgramRow = typeof trainingProgram.$inferSelect;

async function seatCounts(programIds: number[]): Promise<Map<number, { taken: number; waitlisted: number; pending: number }>> {
  const out = new Map<number, { taken: number; waitlisted: number; pending: number }>();
  if (programIds.length === 0) return out;
  const rows = await db
    .select({ programId: trainingEnrollment.programId, status: trainingEnrollment.status, n: sql<number>`COUNT(*)` })
    .from(trainingEnrollment)
    .where(inArray(trainingEnrollment.programId, programIds))
    .groupBy(trainingEnrollment.programId, trainingEnrollment.status);
  for (const r of rows) {
    const c = out.get(r.programId) ?? { taken: 0, waitlisted: 0, pending: 0 };
    if (holdsSeat(r.status)) c.taken += Number(r.n);
    if (r.status === "waitlisted") c.waitlisted += Number(r.n);
    if (r.status === "registered") c.pending += Number(r.n);
    out.set(r.programId, c);
  }
  return out;
}

async function labelMaps(rows: ProgramRow[]) {
  const catIds = [...new Set(rows.map((r) => r.categoryId).filter((x): x is number => x !== null))];
  const progIds = [...new Set(rows.map((r) => r.programmeId).filter((x): x is number => x !== null))];
  const [cats, progs] = await Promise.all([
    catIds.length ? db.select({ id: masterValue.valueId, label: masterValue.label }).from(masterValue).where(inArray(masterValue.valueId, catIds)) : [],
    progIds.length ? db.select({ id: programme.programmeId, name: programme.name }).from(programme).where(inArray(programme.programmeId, progIds)) : [],
  ]);
  return { cats: new Map(cats.map((c) => [c.id, c.label])), progs: new Map(progs.map((p) => [p.id, p.name])) };
}

async function toViews(rows: ProgramRow[]): Promise<ProgramView[]> {
  const [counts, maps] = await Promise.all([seatCounts(rows.map((r) => r.programId)), labelMaps(rows)]);
  return rows.map((r) => {
    const c = counts.get(r.programId) ?? { taken: 0, waitlisted: 0 };
    return {
      programId: r.programId,
      title: r.title,
      categoryId: r.categoryId,
      categoryLabel: r.categoryId ? (maps.cats.get(r.categoryId) ?? null) : null,
      provider: r.provider,
      description: r.description,
      trainer: r.trainer,
      venue: r.venue,
      schedule: r.schedule,
      startDate: r.startDate,
      endDate: r.endDate,
      totalHours: Number(r.totalHours),
      seats: r.seats,
      fee: Number(r.fee),
      programmeId: r.programmeId,
      programmeName: r.programmeId ? (maps.progs.get(r.programmeId) ?? null) : null,
      minYearNo: r.minYearNo,
      registrationCloses: r.registrationCloses,
      closesOn: registrationClosesOn(r),
      givesCertificate: r.givesCertificate === 1,
      status: r.status,
      cancelReason: r.cancelReason,
      seatsTaken: c.taken,
      waitlisted: c.waitlisted,
    };
  });
}

export async function listPrograms(params: { status?: string | null } = {}): Promise<ProgramView[]> {
  const rows = await db
    .select()
    .from(trainingProgram)
    .where(params.status ? eq(trainingProgram.status, params.status) : undefined)
    .orderBy(desc(trainingProgram.startDate), desc(trainingProgram.programId))
    .limit(300);
  return toViews(rows);
}

export async function getProgram(programId: number): Promise<ProgramView | null> {
  const rows = await db.select().from(trainingProgram).where(eq(trainingProgram.programId, programId)).limit(1);
  if (!rows[0]) return null;
  return (await toViews(rows))[0];
}

export type ProgramInput = ProgramDetails & {
  categoryId: number | null;
  provider: string | null;
  description: string | null;
  trainer: string | null;
  venue: string | null;
  schedule: string | null;
  programmeId: number | null;
  givesCertificate: boolean;
};

function trimOrNull(v: string | null, max: number): string | null {
  const t = (v ?? "").trim();
  return t ? t.slice(0, max) : null;
}

async function checkRefs(input: ProgramInput) {
  if (input.categoryId !== null) {
    const cats = await getTrainingCategories();
    if (!cats.some((c) => c.valueId === input.categoryId)) throw new TrainingError("Choose a category.");
  }
  if (input.programmeId !== null) {
    const p = await db.select({ id: programme.programmeId }).from(programme).where(eq(programme.programmeId, input.programmeId)).limit(1);
    if (!p[0]) throw new TrainingError("Choose a programme.");
  }
}

function rowValues(input: ProgramInput) {
  return {
    title: input.title.trim(),
    categoryId: input.categoryId,
    provider: trimOrNull(input.provider, 150),
    description: trimOrNull(input.description, 5000),
    trainer: trimOrNull(input.trainer, 150),
    venue: trimOrNull(input.venue, 200),
    schedule: trimOrNull(input.schedule, 255),
    startDate: input.startDate,
    endDate: input.endDate,
    totalHours: input.totalHours.toFixed(1),
    seats: input.seats,
    fee: input.fee.toFixed(2),
    programmeId: input.programmeId,
    minYearNo: input.minYearNo,
    registrationCloses: input.registrationCloses,
    givesCertificate: input.givesCertificate ? 1 : 0,
  };
}

export async function createProgram(input: ProgramInput, actorUserId: number): Promise<number> {
  const problem = programDetailsError(input, todayKolkataIso(), true);
  if (problem) throw new TrainingError(problem);
  await checkRefs(input);
  return withTransaction(async (tx) => {
    const now = utcNowSql();
    const ins = await tx.insert(trainingProgram).values({ ...rowValues(input), status: "draft", createdBy: actorUserId, createdAt: now, updatedAt: now });
    const programId = Number(ins[0].insertId);
    await recordAudit(
      { userId: actorUserId, action: "training.program.create", entityName: "training_program", entityId: programId, newValue: rowValues(input) },
      tx,
    );
    return programId;
  });
}

async function lockProgram(tx: Tx, programId: number): Promise<ProgramRow> {
  const rows = await tx.select().from(trainingProgram).where(eq(trainingProgram.programId, programId)).for("update").limit(1);
  if (!rows[0]) throw new TrainingError("Training programme not found.");
  return rows[0];
}

async function seatsTakenTx(tx: Tx, programId: number): Promise<number> {
  const r = await tx
    .select({ n: sql<number>`COUNT(*)` })
    .from(trainingEnrollment)
    .where(and(eq(trainingEnrollment.programId, programId), inArray(trainingEnrollment.status, [...SEAT_STATUSES])));
  return Number(r[0]?.n ?? 0);
}

/**
 * Drafts can change everything. Once published only the description, trainer,
 * venue, schedule, seats (not below those taken) and last date to register can
 * change; fee, dates, hours and eligibility are what students signed up for.
 */
export async function updateProgram(programId: number, input: ProgramInput, actorUserId: number): Promise<void> {
  await checkRefs(input);
  await withTransaction(async (tx) => {
    const cur = await lockProgram(tx, programId);
    if (cur.status === "completed" || cur.status === "cancelled") throw new TrainingError("A completed or cancelled programme cannot be changed.");
    const today = todayKolkataIso();
    let next: Partial<ReturnType<typeof rowValues>>;
    if (cur.status === "draft") {
      const problem = programDetailsError(input, today, false);
      if (problem) throw new TrainingError(problem);
      next = rowValues(input);
    } else {
      const locked: ProgramDetails = {
        title: input.title,
        startDate: cur.startDate,
        endDate: cur.endDate,
        totalHours: Number(cur.totalHours),
        seats: input.seats,
        fee: Number(cur.fee),
        registrationCloses: input.registrationCloses,
        minYearNo: cur.minYearNo,
      };
      const problem = programDetailsError(locked, today, false) ?? seatsError(input.seats, await seatsTakenTx(tx, programId));
      if (problem) throw new TrainingError(problem);
      const all = rowValues(input);
      next = {
        title: all.title,
        description: all.description,
        trainer: all.trainer,
        venue: all.venue,
        schedule: all.schedule,
        seats: all.seats,
        registrationCloses: all.registrationCloses,
      };
    }
    await tx.update(trainingProgram).set({ ...next, updatedAt: utcNowSql() }).where(eq(trainingProgram.programId, programId));
    await recordAudit(
      {
        userId: actorUserId,
        action: "training.program.update",
        entityName: "training_program",
        entityId: programId,
        oldValue: Object.fromEntries(Object.keys(next).map((k) => [k, (cur as Record<string, unknown>)[k]])),
        newValue: next,
      },
      tx,
    );
    if (cur.status !== "draft" && next.seats !== undefined && (next.seats === 0 || next.seats > cur.seats)) {
      await promoteWaitlist(tx, { ...cur, seats: next.seats }, actorUserId);
    }
  });
}

// ---- Fees ------------------------------------------------------------------------

async function feeHeadId(tx: Tx, name: string): Promise<number | null> {
  const head = await tx
    .select({ headId: feeHead.headId })
    .from(feeHead)
    .where(and(eq(feeHead.name, name), eq(feeHead.isActive, 1)))
    .limit(1);
  return head[0]?.headId ?? null;
}

async function chargeFee(tx: Tx, reg: { id: number; enrollmentId: number }, program: ProgramRow, actorUserId: number | null) {
  const fee = Number(program.fee);
  if (fee <= 0) return { feeAmount: "0.00", invoiceLineId: null as number | null };
  const config = await getTrainingConfig();
  const headId = await feeHeadId(tx, config.feeHeadName);
  try {
    const line = await tx.transaction((sp) =>
      createInvoiceLine(
        {
          enrollmentId: reg.enrollmentId,
          headId,
          description: `Training fee: ${program.title}`.slice(0, 250),
          amount: fee,
          source: "extra_charge",
          referenceId: reg.id,
          actorUserId,
        },
        sp,
      ),
    );
    return { feeAmount: fee.toFixed(2), invoiceLineId: line.lineId };
  } catch (e) {
    console.warn("[training] could not add the fee to the invoice", reg.id, (e as Error).message);
    throw new TrainingError("The training fee could not be added to the fee invoice, so nothing was saved. Ask the accounts office to check the fee record.");
  }
}

async function reverseFee(
  tx: Tx,
  reg: { id: number; enrollmentId: number; feeAmount: string; invoiceLineId: number | null; feeReversalConcessionId: number | null },
  program: ProgramRow,
  actorUserId: number,
): Promise<number | null> {
  if (!reg.invoiceLineId || reg.feeReversalConcessionId || Number(reg.feeAmount) <= 0) return null;
  const config = await getTrainingConfig();
  const headId = await feeHeadId(tx, config.feeHeadName);
  const c = await addStudentConcessionTx(
    {
      enrollmentId: reg.enrollmentId,
      headId,
      amountRupees: Number(reg.feeAmount),
      reason: `Training fee reversed: ${program.title}`.slice(0, 240),
      actorUserId,
    },
    tx,
  );
  return c.concessionId;
}

/**
 * Gives free seats to the waiting list in registration order, charging each
 * promoted student's fee. Stops at the first student whose fee cannot be
 * charged (they stay waitlisted) and once the programme has started.
 */
async function promoteWaitlist(tx: Tx, program: ProgramRow, actorUserId: number): Promise<number[]> {
  const promoted: number[] = [];
  if (program.status !== "open" && program.status !== "closed") return promoted;
  if (todayKolkataIso() >= program.startDate) return promoted;
  for (;;) {
    const taken = await seatsTakenTx(tx, program.programId);
    if (program.seats > 0 && taken >= program.seats) break;
    const next = await tx
      .select()
      .from(trainingEnrollment)
      .where(and(eq(trainingEnrollment.programId, program.programId), eq(trainingEnrollment.status, "waitlisted")))
      .orderBy(asc(trainingEnrollment.registeredAt), asc(trainingEnrollment.id))
      .for("update")
      .limit(1);
    const w = next[0];
    if (!w) break;
    let fee: { feeAmount: string; invoiceLineId: number | null };
    try {
      fee = await chargeFee(tx, w, program, actorUserId);
    } catch {
      break;
    }
    const now = utcNowSql();
    await tx
      .update(trainingEnrollment)
      .set({ status: "registered", confirmedAt: now, feeAmount: fee.feeAmount, invoiceLineId: fee.invoiceLineId, updatedAt: now })
      .where(eq(trainingEnrollment.id, w.id));
    await recordAudit(
      {
        userId: actorUserId,
        action: "training.registration.promote",
        entityName: "training_enrollment",
        entityId: w.id,
        oldValue: { status: "waitlisted" },
        newValue: { status: "registered", feeAmount: fee.feeAmount },
      },
      tx,
    );
    promoted.push(w.id);
  }
  return promoted;
}

// ---- Programme status --------------------------------------------------------------

export type ProgramOp = "publish" | "close" | "reopen" | "complete" | "cancel";

export async function changeProgramStatus(input: {
  programId: number;
  op: ProgramOp;
  reason?: string;
  actorUserId: number;
}): Promise<{ status: string; reversed: number }> {
  return withTransaction(async (tx) => {
    const p = await lockProgram(tx, input.programId);
    const today = todayKolkataIso();
    const now = utcNowSql();
    let status = p.status;
    let reversed = 0;
    const regs = await tx
      .select()
      .from(trainingEnrollment)
      .where(eq(trainingEnrollment.programId, p.programId))
      .for("update");

    if (input.op === "publish") {
      const problem = publishError(p, today);
      if (problem) throw new TrainingError(problem);
      status = "open";
      await tx.update(trainingProgram).set({ status, publishedAt: now, publishedBy: input.actorUserId, updatedAt: now }).where(eq(trainingProgram.programId, p.programId));
    } else if (input.op === "close") {
      if (p.status !== "open") throw new TrainingError("Registration is not open.");
      status = "closed";
      await tx.update(trainingProgram).set({ status, updatedAt: now }).where(eq(trainingProgram.programId, p.programId));
    } else if (input.op === "reopen") {
      if (p.status !== "closed") throw new TrainingError("Only a programme with registration closed can be reopened.");
      if (today > registrationClosesOn(p)) throw new TrainingError("The last date to register has passed. Change it first.");
      status = "open";
      await tx.update(trainingProgram).set({ status, updatedAt: now }).where(eq(trainingProgram.programId, p.programId));
    } else if (input.op === "complete") {
      const pending = regs.filter((r) => r.status === "registered").length;
      const problem = completeProgramError(p, pending, today);
      if (problem) throw new TrainingError(problem);
      status = "completed";
      await tx.update(trainingProgram).set({ status, updatedAt: now }).where(eq(trainingProgram.programId, p.programId));
      for (const r of regs.filter((x) => x.status === "waitlisted")) {
        await tx
          .update(trainingEnrollment)
          .set({ status: "cancelled", cancelledAt: now, cancelledBy: input.actorUserId, cancelReason: "Programme completed without a free seat", updatedAt: now })
          .where(eq(trainingEnrollment.id, r.id));
      }
    } else {
      if (p.status === "completed" || p.status === "cancelled") throw new TrainingError("This programme is already finished.");
      const problem = reasonError(input.reason ?? "", "cancelling the programme");
      if (problem) throw new TrainingError(problem);
      status = "cancelled";
      await tx
        .update(trainingProgram)
        .set({ status, cancelReason: (input.reason ?? "").trim(), updatedAt: now })
        .where(eq(trainingProgram.programId, p.programId));
      for (const r of regs.filter((x) => x.status === "registered" || x.status === "waitlisted")) {
        const concessionId = shouldReverseFee({
          feeCharged: r.invoiceLineId !== null,
          programCancelled: true,
          startDate: p.startDate,
          todayIso: today,
          reverseOnCancelSetting: true,
        })
          ? await reverseFee(tx, r, p, input.actorUserId)
          : null;
        if (concessionId) reversed++;
        await tx
          .update(trainingEnrollment)
          .set({
            status: "withdrawn",
            cancelledAt: now,
            cancelledBy: input.actorUserId,
            cancelReason: `Programme cancelled: ${(input.reason ?? "").trim()}`.slice(0, 500),
            feeReversalConcessionId: concessionId ?? r.feeReversalConcessionId,
            updatedAt: now,
          })
          .where(eq(trainingEnrollment.id, r.id));
      }
    }
    await recordAudit(
      {
        userId: input.actorUserId,
        action: `training.program.${input.op}`,
        entityName: "training_program",
        entityId: p.programId,
        oldValue: { status: p.status },
        newValue: { status, reason: input.reason?.trim() || undefined, feesReversed: reversed || undefined },
      },
      tx,
    );
    return { status, reversed };
  });
}

// ---- Roster ----------------------------------------------------------------------

export type RosterRow = {
  id: number;
  studentId: number;
  studentName: string;
  admissionNo: string | null;
  batchName: string;
  yearNo: number;
  status: string;
  registeredAt: string;
  feeAmount: number;
  feeReversed: boolean;
  cancelReason: string | null;
  outcomeNote: string | null;
  certificateNo: string | null;
};

export async function getRoster(programId: number): Promise<RosterRow[]> {
  const rows = await db
    .select({
      id: trainingEnrollment.id,
      studentId: student.studentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
      batchName: batch.name,
      yearNo: enrollment.yearNo,
      status: trainingEnrollment.status,
      registeredAt: trainingEnrollment.registeredAt,
      feeAmount: trainingEnrollment.feeAmount,
      concession: trainingEnrollment.feeReversalConcessionId,
      cancelReason: trainingEnrollment.cancelReason,
      outcomeNote: trainingEnrollment.outcomeNote,
      certificateNo: trainingEnrollment.certificateNo,
    })
    .from(trainingEnrollment)
    .innerJoin(student, eq(student.studentId, trainingEnrollment.studentId))
    .innerJoin(enrollment, eq(enrollment.enrollmentId, trainingEnrollment.enrollmentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(eq(trainingEnrollment.programId, programId))
    .orderBy(asc(trainingEnrollment.registeredAt), asc(trainingEnrollment.id));
  const order: Record<string, number> = { registered: 0, completed: 1, not_completed: 2, waitlisted: 3, cancelled: 4, withdrawn: 5 };
  return rows
    .map((r) => ({ ...r, feeAmount: Number(r.feeAmount), feeReversed: r.concession !== null }))
    .sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
}

async function nextCertificateNo(tx: Tx, pattern: string): Promise<string> {
  const year = Number(todayKolkataIso().slice(0, 4));
  // Lock the issued numbers so two outcomes recorded together cannot share one.
  const existing = await tx
    .select({ c: trainingEnrollment.certificateNo })
    .from(trainingEnrollment)
    .where(isNotNull(trainingEnrollment.certificateNo))
    .for("update");
  const used = new Set(existing.map((r) => String(r.c).toUpperCase()));
  let seq = existing.filter((r) => String(r.c).includes(String(year))).length + 1;
  let no = formatSerial(pattern, year, seq);
  while (used.has(no.toUpperCase())) no = formatSerial(pattern, year, ++seq);
  return no;
}

export async function recordOutcome(input: {
  registrationId: number;
  outcome: Outcome;
  note: string;
  actorUserId: number;
}): Promise<{ certificateNo: string | null }> {
  return withTransaction(async (tx) => {
    const regRows = await tx.select().from(trainingEnrollment).where(eq(trainingEnrollment.id, input.registrationId)).for("update").limit(1);
    const reg = regRows[0];
    if (!reg) throw new TrainingError("Registration not found.");
    const p = await lockProgram(tx, reg.programId);
    const today = todayKolkataIso();
    const problem = outcomeError({
      programStatus: p.status,
      startDate: p.startDate,
      registrationStatus: reg.status,
      outcome: input.outcome,
      todayIso: today,
    });
    if (problem) throw new TrainingError(problem);
    const note = input.note.trim().slice(0, 255) || null;
    let certificateNo: string | null = null;
    if (input.outcome === "completed" && p.givesCertificate === 1) {
      certificateNo = await nextCertificateNo(tx, (await getTrainingConfig()).certificatePattern);
    }
    const now = utcNowSql();
    await tx
      .update(trainingEnrollment)
      .set({
        status: input.outcome,
        outcomeNote: note,
        outcomeAt: now,
        outcomeBy: input.actorUserId,
        certificateNo,
        certificateIssuedOn: certificateNo ? today : null,
        updatedAt: now,
      })
      .where(eq(trainingEnrollment.id, reg.id));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "training.registration.outcome",
        entityName: "training_enrollment",
        entityId: reg.id,
        oldValue: { status: reg.status },
        newValue: { status: input.outcome, note, certificateNo },
      },
      tx,
    );
    return { certificateNo };
  });
}

export async function withdrawRegistration(input: { registrationId: number; reason: string; actorUserId: number }): Promise<{ reversed: boolean; promoted: number }> {
  const problem = reasonError(input.reason, "removing the student");
  if (problem) throw new TrainingError(problem);
  return withTransaction(async (tx) => {
    const regRows = await tx.select().from(trainingEnrollment).where(eq(trainingEnrollment.id, input.registrationId)).limit(1);
    const regPre = regRows[0];
    if (!regPre) throw new TrainingError("Registration not found.");
    const p = await lockProgram(tx, regPre.programId);
    const reg = (await tx.select().from(trainingEnrollment).where(eq(trainingEnrollment.id, regPre.id)).for("update").limit(1))[0];
    if (reg.status !== "registered" && reg.status !== "waitlisted") {
      throw new TrainingError("Only a registered or waitlisted student can be removed.");
    }
    const config = await getTrainingConfig();
    const today = todayKolkataIso();
    const concessionId = shouldReverseFee({
      feeCharged: reg.invoiceLineId !== null,
      programCancelled: false,
      startDate: p.startDate,
      todayIso: today,
      reverseOnCancelSetting: config.reverseOnCancel,
    })
      ? await reverseFee(tx, reg, p, input.actorUserId)
      : null;
    const now = utcNowSql();
    await tx
      .update(trainingEnrollment)
      .set({
        status: "withdrawn",
        cancelledAt: now,
        cancelledBy: input.actorUserId,
        cancelReason: input.reason.trim(),
        feeReversalConcessionId: concessionId ?? reg.feeReversalConcessionId,
        updatedAt: now,
      })
      .where(eq(trainingEnrollment.id, reg.id));
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "training.registration.withdraw",
        entityName: "training_enrollment",
        entityId: reg.id,
        oldValue: { status: reg.status },
        newValue: { status: "withdrawn", reason: input.reason.trim(), feeReversed: concessionId !== null },
      },
      tx,
    );
    const promoted = reg.status === "registered" ? await promoteWaitlist(tx, p, input.actorUserId) : [];
    return { reversed: concessionId !== null, promoted: promoted.length };
  });
}

// ---- Student side -------------------------------------------------------------------

export type StudentTrainingContext = {
  studentId: number;
  enrollmentId: number;
  programmeId: number;
  yearNo: number;
  name: string;
};

export async function getStudentTrainingContext(userId: number): Promise<StudentTrainingContext | null> {
  const rows = await db
    .select({
      studentId: student.studentId,
      enrollmentId: enrollment.enrollmentId,
      programmeId: batch.programmeId,
      yearNo: enrollment.yearNo,
      name: student.name,
    })
    .from(student)
    .innerJoin(enrollment, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
    .where(and(eq(student.userId, userId), eq(enrollment.status, "active")))
    .orderBy(desc(enrollment.enrollmentId))
    .limit(1);
  return rows[0] ?? null;
}

export type MyRegistration = {
  id: number;
  status: string;
  registeredAt: string;
  feeAmount: number;
  feeReversed: boolean;
  cancelReason: string | null;
  outcomeNote: string | null;
  certificateNo: string | null;
  waitlistPosition: number | null;
};

export type StudentProgramEntry = {
  program: ProgramView;
  registration: MyRegistration | null;
  canRegister: boolean;
  willWaitlist: boolean;
  canCancel: boolean;
  blockedReason: string | null;
};

async function waitlistPositions(programIds: number[]): Promise<Map<number, number>> {
  if (programIds.length === 0) return new Map();
  const rows = await db
    .select({ id: trainingEnrollment.id, programId: trainingEnrollment.programId })
    .from(trainingEnrollment)
    .where(and(inArray(trainingEnrollment.programId, programIds), eq(trainingEnrollment.status, "waitlisted")))
    .orderBy(asc(trainingEnrollment.registeredAt), asc(trainingEnrollment.id));
  const pos = new Map<number, number>();
  const perProgram = new Map<number, number>();
  for (const r of rows) {
    const n = (perProgram.get(r.programId) ?? 0) + 1;
    perProgram.set(r.programId, n);
    pos.set(r.id, n);
  }
  return pos;
}

function entryFor(
  program: ProgramView,
  reg: typeof trainingEnrollment.$inferSelect | null,
  ctx: StudentTrainingContext,
  positions: Map<number, number>,
  today: string,
): StudentProgramEntry {
  const eligible = eligibilityError(program, ctx);
  const decision = registerDecision({ program, seatsTaken: program.seatsTaken, existingStatus: reg?.status ?? null, todayIso: today });
  const canRegister = !eligible && decision.ok;
  return {
    program,
    registration: reg
      ? {
          id: reg.id,
          status: reg.status,
          registeredAt: reg.registeredAt,
          feeAmount: Number(reg.feeAmount),
          feeReversed: reg.feeReversalConcessionId !== null,
          cancelReason: reg.cancelReason,
          outcomeNote: reg.outcomeNote,
          certificateNo: reg.certificateNo,
          waitlistPosition: positions.get(reg.id) ?? null,
        }
      : null,
    canRegister,
    willWaitlist: canRegister && decision.ok && decision.outcome === "waitlisted",
    canCancel: reg ? canStudentCancel(reg.status, program.startDate, today) : false,
    blockedReason: canRegister ? null : reg && (reg.status === "registered" || reg.status === "waitlisted") ? null : (eligible ?? (decision.ok ? null : decision.reason)),
  };
}

/** Open programmes the student may see, and every programme they have a registration for. */
export async function listProgramsForStudent(userId: number): Promise<{ context: StudentTrainingContext | null; open: StudentProgramEntry[]; mine: StudentProgramEntry[] }> {
  const context = await getStudentTrainingContext(userId);
  if (!context) return { context: null, open: [], mine: [] };
  const today = todayKolkataIso();
  const regs = await db.select().from(trainingEnrollment).where(eq(trainingEnrollment.studentId, context.studentId));
  const regByProgram = new Map(regs.map((r) => [r.programId, r]));
  const rows = await db
    .select()
    .from(trainingProgram)
    .where(
      regs.length
        ? sql`(${trainingProgram.status} = 'open' OR ${trainingProgram.programId} IN (${sql.join(regs.map((r) => sql`${r.programId}`), sql`, `)}))`
        : eq(trainingProgram.status, "open"),
    )
    .orderBy(asc(trainingProgram.startDate));
  const views = await toViews(rows);
  const positions = await waitlistPositions(views.map((v) => v.programId));
  const entries = views.map((v) => entryFor(v, regByProgram.get(v.programId) ?? null, context, positions, today));
  return {
    context,
    // Open programmes the student is eligible for and has not joined yet.
    open: entries.filter((e) => !e.registration && e.program.status === "open" && e.canRegister),
    mine: entries.filter((e) => e.registration),
  };
}

export async function getMyProgram(userId: number, programId: number): Promise<StudentProgramEntry | null> {
  const context = await getStudentTrainingContext(userId);
  if (!context) return null;
  const program = await getProgram(programId);
  if (!program) return null;
  const regs = await db
    .select()
    .from(trainingEnrollment)
    .where(and(eq(trainingEnrollment.programId, programId), eq(trainingEnrollment.studentId, context.studentId)))
    .limit(1);
  const reg = regs[0] ?? null;
  if (!reg && program.status !== "open") return null;
  return entryFor(program, reg, context, await waitlistPositions([programId]), todayKolkataIso());
}

export async function registerForProgram(input: { userId: number; programId: number }): Promise<{ outcome: RegisterOutcome; fee: number }> {
  const context = await getStudentTrainingContext(input.userId);
  if (!context) throw new TrainingError("Registering for training needs an active enrollment.");
  try {
    return await withTransaction(async (tx) => {
      const p = await lockProgram(tx, input.programId);
      const prog = p.programmeId
        ? (await tx.select({ name: programme.name }).from(programme).where(eq(programme.programmeId, p.programmeId)).limit(1))[0]
        : null;
      const eligible = eligibilityError({ ...p, programmeName: prog?.name ?? null }, context);
      if (eligible) throw new TrainingError(eligible);
      const existing = (
        await tx
          .select()
          .from(trainingEnrollment)
          .where(and(eq(trainingEnrollment.programId, p.programId), eq(trainingEnrollment.studentId, context.studentId)))
          .for("update")
          .limit(1)
      )[0];
      const decision = registerDecision({ program: p, seatsTaken: await seatsTakenTx(tx, p.programId), existingStatus: existing?.status ?? null, todayIso: todayKolkataIso() });
      if (!decision.ok) throw new TrainingError(decision.reason);
      const now = utcNowSql();
      const base = {
        enrollmentId: context.enrollmentId,
        status: decision.outcome,
        registeredAt: now,
        registeredBy: input.userId,
        confirmedAt: decision.outcome === "registered" ? now : null,
        feeAmount: "0.00",
        invoiceLineId: null,
        feeReversalConcessionId: null,
        cancelledAt: null,
        cancelledBy: null,
        cancelReason: null,
        updatedAt: now,
      };
      let id: number;
      if (existing) {
        // Registering again after cancelling: a fresh registration (and a fresh fee).
        await tx.update(trainingEnrollment).set(base).where(eq(trainingEnrollment.id, existing.id));
        id = existing.id;
      } else {
        const ins = await tx.insert(trainingEnrollment).values({ ...base, programId: p.programId, studentId: context.studentId, createdAt: now });
        id = Number(ins[0].insertId);
      }
      let fee = 0;
      if (decision.outcome === "registered") {
        const charged = await chargeFee(tx, { id, enrollmentId: context.enrollmentId }, p, input.userId);
        fee = Number(charged.feeAmount);
        await tx.update(trainingEnrollment).set({ feeAmount: charged.feeAmount, invoiceLineId: charged.invoiceLineId }).where(eq(trainingEnrollment.id, id));
      }
      await recordAudit(
        {
          userId: input.userId,
          action: "training.registration.register",
          entityName: "training_enrollment",
          entityId: id,
          newValue: { programId: p.programId, status: decision.outcome, fee: fee.toFixed(2) },
        },
        tx,
      );
      return { outcome: decision.outcome, fee };
    });
  } catch (e) {
    if (isDuplicate(e)) throw new TrainingError("You are already registered for this programme.");
    throw e;
  }
}

export async function cancelMyRegistration(input: { userId: number; programId: number }): Promise<{ reversed: boolean }> {
  const context = await getStudentTrainingContext(input.userId);
  if (!context) throw new TrainingError("Registering for training needs an active enrollment.");
  return withTransaction(async (tx) => {
    const p = await lockProgram(tx, input.programId);
    const reg = (
      await tx
        .select()
        .from(trainingEnrollment)
        .where(and(eq(trainingEnrollment.programId, p.programId), eq(trainingEnrollment.studentId, context.studentId)))
        .for("update")
        .limit(1)
    )[0];
    if (!reg) throw new TrainingError("You are not registered for this programme.");
    const today = todayKolkataIso();
    if (!canStudentCancel(reg.status, p.startDate, today)) {
      throw new TrainingError("Registrations can be cancelled only before the programme starts.");
    }
    const config = await getTrainingConfig();
    const concessionId = shouldReverseFee({
      feeCharged: reg.invoiceLineId !== null,
      programCancelled: false,
      startDate: p.startDate,
      todayIso: today,
      reverseOnCancelSetting: config.reverseOnCancel,
    })
      ? await reverseFee(tx, reg, p, input.userId)
      : null;
    const now = utcNowSql();
    await tx
      .update(trainingEnrollment)
      .set({ status: "cancelled", cancelledAt: now, cancelledBy: input.userId, cancelReason: "Cancelled by the student", feeReversalConcessionId: concessionId, updatedAt: now })
      .where(eq(trainingEnrollment.id, reg.id));
    await recordAudit(
      {
        userId: input.userId,
        action: "training.registration.cancel",
        entityName: "training_enrollment",
        entityId: reg.id,
        oldValue: { status: reg.status },
        newValue: { status: "cancelled", feeReversed: concessionId !== null },
      },
      tx,
    );
    if (reg.status === "registered") await promoteWaitlist(tx, p, input.userId);
    return { reversed: concessionId !== null };
  });
}

// ---- Certificate ------------------------------------------------------------------

export type TrainingCertificate = {
  registrationId: number;
  ownerUserId: number | null;
  certificateNo: string;
  issuedOn: string;
  studentName: string;
  admissionNo: string | null;
  programTitle: string;
  provider: string | null;
  startDate: string;
  endDate: string;
  totalHours: number;
  institutionName: string;
};

export async function getTrainingCertificate(registrationId: number): Promise<TrainingCertificate | null> {
  const rows = await db
    .select({
      id: trainingEnrollment.id,
      ownerUserId: student.userId,
      certificateNo: trainingEnrollment.certificateNo,
      issuedOn: trainingEnrollment.certificateIssuedOn,
      status: trainingEnrollment.status,
      studentName: student.name,
      admissionNo: student.admissionNo,
      programTitle: trainingProgram.title,
      provider: trainingProgram.provider,
      startDate: trainingProgram.startDate,
      endDate: trainingProgram.endDate,
      totalHours: trainingProgram.totalHours,
    })
    .from(trainingEnrollment)
    .innerJoin(student, eq(student.studentId, trainingEnrollment.studentId))
    .innerJoin(trainingProgram, eq(trainingProgram.programId, trainingEnrollment.programId))
    .where(eq(trainingEnrollment.id, registrationId))
    .limit(1);
  const r = rows[0];
  if (!r || r.status !== "completed" || !r.certificateNo || !r.issuedOn) return null;
  const inst = await db.select({ name: institution.name }).from(institution).limit(1);
  return {
    registrationId: r.id,
    ownerUserId: r.ownerUserId,
    certificateNo: r.certificateNo,
    issuedOn: r.issuedOn,
    studentName: r.studentName,
    admissionNo: r.admissionNo,
    programTitle: r.programTitle,
    provider: r.provider,
    startDate: r.startDate,
    endDate: r.endDate,
    totalHours: Number(r.totalHours),
    institutionName: inst[0]?.name ?? "College",
  };
}
