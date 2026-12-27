/** Fee Setup: the fee of each course and year, the fee types, and how and when it is paid. */
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";

import type { BandItem } from "@/components/sky/kit";
import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  enrollment,
  feeHead,
  feeInstallment,
  feeStructure,
  feeStructureItem,
  invoice,
  invoiceLine,
  lateFeeRule,
  paymentPlan,
  programme,
  studentFeePlan,
  systemSetting,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { assignOrUpdateStudentFeePlan } from "@/lib/billing";
import { yearLabel } from "@/lib/counter-rules";
import type { FeeAppliesTo } from "@/lib/fee-calc";
import { DEFAULT_PLAN_KEY, getDefaultPlan, getLateFineRule, isFeeSet, type FeeSlot, type Plan } from "@/lib/fee-set";
import { billChange, feeTotals, sameFee, WHO_PAYS, type DueSettings, type FeeBill, type FeeLine, type FeeType, type Totals } from "@/lib/fee-setup-rules";
import { getFeeDueSettings, todayCollegeIso } from "@/lib/fees";
import { utcNowSql } from "@/lib/notice-rules";
import { setSettingIn } from "@/lib/settings";

export const SETUP_PATH = "/fees/setup";
export const TYPES_PATH = `${SETUP_PATH}/types`;
export const RULES_PATH = `${SETUP_PATH}/rules`;
export const feeHref = (x: FeeSlot) => `${SETUP_PATH}/fee?course=${x.programmeId}&study=${x.yearNo}&year=${x.ayId}`;

const RULES_VIEW = ["fees.plan.view", "fees.late_rule.view"];

export function setupTabs(user: SessionUser, active: "fees" | "types" | "rules"): BandItem[] {
  const can = (code: string) => hasPermission(user, code);
  return [
    ...(can("fees.structure.view") ? [{ label: "Fees", value: null, href: SETUP_PATH, active: active === "fees" }] : []),
    ...(can("fees.head.view") ? [{ label: "Fee types", value: null, href: TYPES_PATH, active: active === "types" }] : []),
    ...(RULES_VIEW.some(can) ? [{ label: "Payment rules", value: null, href: RULES_PATH, active: active === "rules" }] : []),
  ];
}

export type Session = { ayId: number; label: string; startDate: string | null; endDate: string | null; isCurrent: boolean };

/** The academic years, the first one first. */
export async function listSessions(): Promise<Session[]> {
  const rows = await db
    .select({ ayId: academicYear.ayId, label: academicYear.label, startDate: academicYear.startDate, endDate: academicYear.endDate, isCurrent: academicYear.isCurrent })
    .from(academicYear)
    .orderBy(asc(academicYear.startDate));
  return rows.map((r) => ({ ...r, isCurrent: r.isCurrent === 1 }));
}

export type Course = { programmeId: number; name: string; years: number };
export const listCourses = (): Promise<Course[]> =>
  db
    .select({ programmeId: programme.programmeId, name: programme.name, years: programme.durationYears })
    .from(programme)
    .where(eq(programme.isActive, 1))
    .orderBy(asc(programme.name));

const slotKey = (x: { programmeId: number; yearNo: number }) => `${x.programmeId}:${x.yearNo}`;

export type SetFee = { structureId: number; programmeId: number; yearNo: number; lines: FeeLine[]; types: FeeType[] } & Totals;

/** The fees new students of this academic year get, by course and year. */
export async function listFees(ayId: number, runner: Pick<Tx, "select"> = db): Promise<Map<string, SetFee>> {
  const fees = await runner
    .select({ structureId: feeStructure.structureId, programmeId: feeStructure.programmeId, yearNo: feeStructure.yearNo })
    .from(feeStructure)
    .where(and(eq(feeStructure.ayId, ayId), isFeeSet()))
    .orderBy(asc(feeStructure.structureId));
  // The newest one, should there be two.
  const newest = new Map(fees.map((f) => [slotKey(f), f]));
  if (newest.size === 0) return new Map();
  const items = await runner
    .select({
      structureId: feeStructureItem.structureId,
      headId: feeHead.headId,
      name: feeHead.name,
      appliesTo: feeHead.appliesTo,
      amount: feeStructureItem.amount,
      first: feeStructureItem.isOneTime,
    })
    .from(feeStructureItem)
    .innerJoin(feeHead, eq(feeStructureItem.headId, feeHead.headId))
    .where(and(inArray(feeStructureItem.structureId, [...newest.values()].map((f) => f.structureId)), eq(feeStructureItem.isActive, 1)))
    .orderBy(asc(feeHead.headId));
  return new Map(
    [...newest].map(([key, f]) => {
      const mine = items.filter((i) => i.structureId === f.structureId && Number(i.amount) > 0);
      const lines = mine.map((i) => ({ headId: i.headId, amount: Number(i.amount), first: i.first === 1 }));
      const types = mine.map((i) => ({ headId: i.headId, name: i.name, appliesTo: i.appliesTo }));
      return [key, { ...f, lines, types, ...feeTotals(lines, types) }];
    }),
  );
}

export type YearRow = { course: Course; yearNo: number; fee: SetFee | null; /** Students with a bill of this year. */ students: number; /** …of them still on older amounts. */ older: number };

/** Every course and year of study in one academic year, set or not. */
export async function loadSetupYear(ayId: number): Promise<YearRow[]> {
  const [courses, fees, bills] = await Promise.all([
    listCourses(),
    listFees(ayId),
    db
      .select({ programmeId: feeStructure.programmeId, yearNo: feeStructure.yearNo, structureId: feeStructure.structureId, n: count() })
      .from(studentFeePlan)
      .innerJoin(feeStructure, eq(studentFeePlan.structureId, feeStructure.structureId))
      .innerJoin(enrollment, eq(studentFeePlan.enrollmentId, enrollment.enrollmentId))
      .where(and(eq(feeStructure.ayId, ayId), eq(enrollment.status, "active")))
      .groupBy(feeStructure.programmeId, feeStructure.yearNo, feeStructure.structureId),
  ]);
  return courses.flatMap((course) =>
    Array.from({ length: course.years }, (_, i) => {
      const key = slotKey({ programmeId: course.programmeId, yearNo: i + 1 });
      const fee = fees.get(key) ?? null;
      const mine = bills.filter((b) => slotKey(b) === key);
      const sum = (list: typeof mine) => list.reduce((n, b) => n + b.n, 0);
      return { course, yearNo: i + 1, fee, students: sum(mine), older: fee ? sum(mine.filter((b) => b.structureId !== fee.structureId)) : 0 };
    }),
  );
}

/** From which year fees can be copied to which: into the open year first, else on to the next one. */
export async function findCopy(sessions: Session[], open: Session): Promise<{ from: Session; to: Session } | null> {
  const i = sessions.findIndex((s) => s.ayId === open.ayId);
  for (const [from, to] of [
    [sessions[i - 1], open],
    [open, sessions[i + 1]],
  ] as const) {
    if (from && to && (!to.endDate || to.endDate >= todayCollegeIso()) && (await listCopy(from.ayId, to.ayId)).length > 0) return { from, to };
  }
  return null;
}

/** The fees of one year that the other year doesn't have yet. */
export async function listCopy(fromAyId: number, toAyId: number): Promise<Array<{ course: Course; fees: SetFee[] }>> {
  const [courses, from, to] = await Promise.all([listCourses(), listFees(fromAyId), listFees(toAyId)]);
  return courses.flatMap((course) => {
    const fees = [...from.values()].filter((f) => f.programmeId === course.programmeId && f.yearNo <= course.years && !to.has(slotKey(f)));
    return fees.length > 0 ? [{ course, fees: fees.sort((a, b) => a.yearNo - b.yearNo) }] : [];
  });
}

// ---- The bills of a fee -------------------------------------------------------

async function listFeeBills(x: FeeSlot, runner: Pick<Tx, "select"> = db): Promise<Array<FeeBill & { enrollmentId: number; planId: number; chosenOn: string }>> {
  const rows = await runner
    .select({
      enrollmentId: studentFeePlan.enrollmentId,
      planId: studentFeePlan.paymentPlanId,
      chosenOn: studentFeePlan.chosenOn,
      hostel: enrollment.isHosteller,
      invoiceId: sql<number | null>`(select min(i.invoice_id) from invoice i where i.enrollment_id = ${enrollment.enrollmentId})`,
    })
    .from(studentFeePlan)
    .innerJoin(feeStructure, eq(studentFeePlan.structureId, feeStructure.structureId))
    .innerJoin(enrollment, eq(studentFeePlan.enrollmentId, enrollment.enrollmentId))
    .where(and(eq(feeStructure.programmeId, x.programmeId), eq(feeStructure.ayId, x.ayId), eq(feeStructure.yearNo, x.yearNo), eq(enrollment.status, "active")))
    .orderBy(asc(studentFeePlan.enrollmentId));
  const ids = rows.flatMap((r) => (r.invoiceId ? [Number(r.invoiceId)] : []));
  if (ids.length === 0) return [];
  const lines = await runner
    .select({
      invoiceId: invoice.invoiceId,
      total: sql<string>`sum(${invoiceLine.amount})`,
      fees: sql<string>`sum(if(${invoiceLine.source} = 'structure', ${invoiceLine.amount}, 0))`,
    })
    .from(invoice)
    .innerJoin(invoiceLine, eq(invoiceLine.invoiceId, invoice.invoiceId))
    .where(and(inArray(invoice.invoiceId, ids), eq(invoiceLine.isActive, 1)))
    .groupBy(invoice.invoiceId);
  const paid = await runner
    .select({ invoiceId: feeInstallment.invoiceId, paid: sql<string>`sum(${feeInstallment.paidAmount})` })
    .from(feeInstallment)
    .where(inArray(feeInstallment.invoiceId, ids))
    .groupBy(feeInstallment.invoiceId);
  const lineOf = new Map(lines.map((l) => [l.invoiceId, l]));
  const paidOf = new Map(paid.map((p) => [p.invoiceId, Number(p.paid)]));
  return rows.map((r) => {
    const l = lineOf.get(Number(r.invoiceId));
    return {
      enrollmentId: r.enrollmentId,
      planId: r.planId,
      chosenOn: r.chosenOn,
      hostel: r.hostel === 1,
      fees: Number(l?.fees ?? 0),
      total: Number(l?.total ?? 0),
      paid: paidOf.get(Number(r.invoiceId)) ?? 0,
    };
  });
}

/** The fee types for a yearly fee: the ones in use, and what this fee has already. Fines and trainings have their own. */
async function listTypesFor(lines: readonly FeeLine[]): Promise<Array<FeeType & { back: boolean }>> {
  const [rows, uses] = await Promise.all([db.select().from(feeHead).orderBy(asc(feeHead.headId)), listTypeUses()]);
  const has = new Set(lines.map((l) => l.headId));
  const own = new Set(uses.filter((u) => u.only).map((u) => u.name));
  return rows
    .filter((r) => has.has(r.headId) || (r.isActive === 1 && !own.has(r.name)))
    .map((r) => ({ headId: r.headId, name: r.name, appliesTo: r.appliesTo, back: r.isRefundable === 1 }));
}

export type FeeFormData = {
  course: Course;
  session: Session;
  fee: SetFee | null;
  types: Array<FeeType & { back: boolean }>;
  bills: FeeBill[];
  plans: Plan[];
  defaultPlanId: number | null;
  due: DueSettings;
};

export async function loadFeeForm(x: FeeSlot): Promise<FeeFormData | null> {
  const [courses, sessions, fees, bills, plans, defaultPlan, due] = await Promise.all([
    listCourses(),
    listSessions(),
    listFees(x.ayId),
    listFeeBills(x),
    listPlans(),
    getDefaultPlan(),
    loadDueSettings(),
  ]);
  const course = courses.find((c) => c.programmeId === x.programmeId);
  const session = sessions.find((s) => s.ayId === x.ayId);
  if (!course || !session || x.yearNo < 1 || x.yearNo > course.years) return null;
  const fee = fees.get(slotKey(x)) ?? null;
  return {
    course,
    session,
    fee,
    types: await listTypesFor(fee?.lines ?? []),
    bills: bills.map(({ hostel, fees: f, total, paid }) => ({ hostel, fees: f, total, paid })),
    plans: plans.filter((p) => p.isActive),
    defaultPlanId: defaultPlan?.planId ?? null,
    due,
  };
}

// ---- Saving a fee ---------------------------------------------------------------

const CHANGED_MEANWHILE = "Somebody changed this fee a moment ago. Load the page again.";

/** Locks the fees of a course and year and says which one new students get now. */
async function lockSlot(x: FeeSlot, tx: Tx) {
  const rows = await tx
    .select({ structureId: feeStructure.structureId, isActive: feeStructure.isActive, categoryId: feeStructure.categoryId })
    .from(feeStructure)
    .where(and(eq(feeStructure.programmeId, x.programmeId), eq(feeStructure.ayId, x.ayId), eq(feeStructure.yearNo, x.yearNo)))
    .orderBy(asc(feeStructure.structureId))
    .for("update");
  return rows.filter((r) => r.isActive === 1 && r.categoryId === null).map((r) => r.structureId);
}

async function insertFee(x: FeeSlot & { lines: readonly FeeLine[]; actorUserId: number }, tx: Tx): Promise<number> {
  const [[course], [session]] = await Promise.all([
    tx.select({ name: programme.name, years: programme.durationYears }).from(programme).where(eq(programme.programmeId, x.programmeId)).limit(1),
    tx.select({ label: academicYear.label }).from(academicYear).where(eq(academicYear.ayId, x.ayId)).limit(1),
  ]);
  if (!course || !session || x.yearNo > course.years) throw new Error("This course or year was not found. Load the page again.");
  const [r] = await tx.insert(feeStructure).values({
    programmeId: x.programmeId,
    ayId: x.ayId,
    yearNo: x.yearNo,
    name: `${course.name}, ${yearLabel(x.yearNo)} (${session.label})`.slice(0, 150),
    createdBy: x.actorUserId,
  });
  const structureId = Number(r.insertId);
  await tx.insert(feeStructureItem).values(
    x.lines.map((l) => ({ structureId, headId: l.headId, amount: l.amount.toFixed(2), isOneTime: l.first ? 1 : 0, createdBy: x.actorUserId })),
  );
  return structureId;
}

const auditLines = (lines: readonly FeeLine[], types: readonly FeeType[]) =>
  Object.fromEntries(lines.map((l) => [types.find((t) => t.headId === l.headId)?.name ?? `#${l.headId}`, `${l.amount.toFixed(2)}${l.first ? " (first instalment)" : ""}`]));

/**
 * Sets the fee of a course and year, or changes it. A change is a new fee: whoever has the old
 * one stays on all its amounts (also when they move into the hostel later), unless it is for everybody.
 */
export async function saveFee(
  x: FeeSlot & { /** The fee the form was opened with. */ was: number | null; lines: FeeLine[]; forAll: boolean | null; actorUserId: number },
): Promise<{ before: Totals | null; after: Totals; changedBills: number; keptBills: number }> {
  return withTransaction(async (tx) => {
    const active = await lockSlot(x, tx);
    const old = (await listFees(x.ayId, tx)).get(slotKey(x)) ?? null;
    if ((old?.structureId ?? null) !== x.was) throw new Error(CHANGED_MEANWHILE);
    if (old && sameFee(old.lines, x.lines)) throw new Error("No amount was changed.");
    const types = await tx.select({ headId: feeHead.headId, name: feeHead.name, appliesTo: feeHead.appliesTo }).from(feeHead);
    const after = feeTotals(x.lines, types);
    const bills = await listFeeBills(x, tx);
    if (bills.length > 0 && x.forAll === null) throw new Error("Choose who gets the new amounts.");

    if (active.length > 0) await tx.update(feeStructure).set({ isActive: 0 }).where(inArray(feeStructure.structureId, active));
    const structureId = await insertFee(x, tx);
    const { over } = billChange(bills, after);
    await recordAudit(
      {
        userId: x.actorUserId,
        action: old ? "fees.structure.change" : "fees.structure.create",
        entityName: "fee_structure",
        entityId: structureId,
        oldValue: old ? { dayStudent: old.day, hostelStudent: old.hostel, ...auditLines(old.lines, types) } : null,
        newValue: {
          dayStudent: after.day,
          hostelStudent: after.hostel,
          ...auditLines(x.lines, types),
          ...(bills.length > 0 ? { students: x.forAll ? `changed for all ${bills.length}` : `${bills.length} keep the old amounts`, ...(x.forAll && over > 0 ? { paidMoreAlready: over } : {}) } : {}),
        },
      },
      tx,
    );
    if (x.forAll) {
      for (const b of bills) {
        await assignOrUpdateStudentFeePlan(
          { enrollmentId: b.enrollmentId, structureId, paymentPlanId: b.planId, chosenOn: b.chosenOn, reason: "The fee of the year was changed for everybody", actorUserId: x.actorUserId },
          tx,
        );
      }
    }
    return { before: old && { day: old.day, hostel: old.hostel }, after, changedBills: x.forAll ? bills.length : 0, keptBills: x.forAll ? 0 : bills.length };
  });
}

/** Takes away a fee nobody has: it was entered for the wrong course or year. */
export async function removeFee(x: FeeSlot & { was: number; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const active = await lockSlot(x, tx);
    if (!active.includes(x.was)) throw new Error(CHANGED_MEANWHILE);
    const [used] = await tx
      .select({ id: studentFeePlan.id })
      .from(studentFeePlan)
      .innerJoin(feeStructure, eq(studentFeePlan.structureId, feeStructure.structureId))
      .where(and(eq(feeStructure.programmeId, x.programmeId), eq(feeStructure.ayId, x.ayId), eq(feeStructure.yearNo, x.yearNo)))
      .limit(1);
    if (used) throw new Error("Students have this fee already. Change the amounts instead.");
    await tx.update(feeStructure).set({ isActive: 0 }).where(inArray(feeStructure.structureId, active));
    await recordAudit({ userId: x.actorUserId, action: "fees.structure.remove", entityName: "fee_structure", entityId: x.was, oldValue: { isActive: true }, newValue: { isActive: false } }, tx);
  });
}

/** Sets several fees of a new year at once, all or none. */
export async function copyFees(x: { fromAyId: number; toAyId: number; fees: Array<{ programmeId: number; yearNo: number; lines: FeeLine[] }>; actorUserId: number }): Promise<number> {
  return withTransaction(async (tx) => {
    for (const f of x.fees) {
      const slot = { programmeId: f.programmeId, yearNo: f.yearNo, ayId: x.toAyId };
      const active = await lockSlot(slot, tx);
      if ((await listFees(x.toAyId, tx)).has(slotKey(f))) throw new Error("Somebody set one of these fees a moment ago. Load the page again.");
      if (active.length > 0) await tx.update(feeStructure).set({ isActive: 0 }).where(inArray(feeStructure.structureId, active));
      const structureId = await insertFee({ ...slot, lines: f.lines, actorUserId: x.actorUserId }, tx);
      const types = await tx.select({ headId: feeHead.headId, name: feeHead.name, appliesTo: feeHead.appliesTo }).from(feeHead);
      const totals = feeTotals(f.lines, types);
      await recordAudit(
        {
          userId: x.actorUserId,
          action: "fees.structure.copy",
          entityName: "fee_structure",
          entityId: structureId,
          newValue: { copiedFromYear: x.fromAyId, dayStudent: totals.day, hostelStudent: totals.hostel, ...auditLines(f.lines, types) },
        },
        tx,
      );
    }
    return x.fees.length;
  });
}

// ---- Fee types --------------------------------------------------------------------

/** Settings that name the fee type other sections charge. `only`: it is never part of a year's fee. */
const TYPE_SETTINGS = [
  { key: "exams.fee_head", fallback: "Examination Fee", use: "exam fees", only: false },
  { key: "library.fine_fee_head", fallback: "Library Fee", use: "library fines", only: false },
  { key: "discipline.fine_fee_head", fallback: "Disciplinary Fine", use: "discipline fines", only: true },
  { key: "training.fee_head", fallback: "Training Fee", use: "training fees", only: true },
];

async function listTypeUses(runner: Pick<Tx, "select"> = db) {
  const rows = await runner
    .select({ key: systemSetting.key, value: systemSetting.value })
    .from(systemSetting)
    .where(inArray(systemSetting.key, TYPE_SETTINGS.map((s) => s.key)));
  const text = (v: unknown) => String(v ?? "").replace(/^"|"$/g, "");
  return TYPE_SETTINGS.map((s) => ({ ...s, name: text(rows.find((r) => r.key === s.key)?.value) || s.fallback }));
}

export type TypeRow = FeeType & { back: boolean; isActive: boolean; /** Yearly fees that have it now. */ fees: number; /** On a student's bill as part of a year's fee. */ billed: boolean; uses: string[] };

export async function listTypes(runner: Pick<Tx, "select"> = db): Promise<TypeRow[]> {
  const heads = await runner.select().from(feeHead).orderBy(desc(feeHead.isActive), asc(feeHead.headId));
  const inFees = await runner
    .select({ headId: feeStructureItem.headId, n: count() })
    .from(feeStructureItem)
    .innerJoin(feeStructure, eq(feeStructureItem.structureId, feeStructure.structureId))
    .innerJoin(academicYear, eq(feeStructure.ayId, academicYear.ayId))
    .where(and(isFeeSet(), eq(feeStructureItem.isActive, 1), sql`${feeStructureItem.amount} > 0`, sql`(${academicYear.endDate} is null or ${academicYear.endDate} >= ${todayCollegeIso()})`))
    .groupBy(feeStructureItem.headId);
  const billed = await runner.select({ headId: invoiceLine.headId }).from(invoiceLine).where(eq(invoiceLine.source, "structure")).groupBy(invoiceLine.headId);
  const uses = await listTypeUses(runner);
  return heads.map((h) => ({
    headId: h.headId,
    name: h.name,
    appliesTo: h.appliesTo,
    back: h.isRefundable === 1,
    isActive: h.isActive === 1,
    fees: inFees.find((f) => f.headId === h.headId)?.n ?? 0,
    billed: billed.some((b) => b.headId === h.headId),
    uses: uses.filter((u) => u.name === h.name).map((u) => u.use),
  }));
}

export async function saveType(x: { headId: number | null; name: string; appliesTo: FeeAppliesTo; back: boolean; actorUserId: number }): Promise<{ whoChanged: { from: string; to: string; fees: number } | null }> {
  const name = x.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 100) throw new Error("Enter the name of the fee.");
  return withTransaction(async (tx) => {
    const locked = await tx.select({ headId: feeHead.headId, name: feeHead.name, isActive: feeHead.isActive }).from(feeHead).for("update");
    const twin = locked.find((h) => h.name.toLowerCase() === name.toLowerCase() && h.headId !== x.headId);
    if (twin) throw new Error(twin.isActive === 1 ? `There is a fee type called ${twin.name} already.` : `${twin.name} is there already, but switched off. Switch it on again.`);
    const next = { name, appliesTo: x.appliesTo, isRefundable: x.back ? 1 : 0 };
    if (x.headId === null) {
      const [r] = await tx.insert(feeHead).values({ ...next, createdBy: x.actorUserId });
      await recordAudit({ userId: x.actorUserId, action: "fee_head.create", entityName: "fee_head", entityId: Number(r.insertId), newValue: { name, whoPays: WHO_PAYS[x.appliesTo], givenBack: x.back } }, tx);
      return { whoChanged: null };
    }
    const old = (await listTypes(tx)).find((t) => t.headId === x.headId);
    if (!old) throw new Error("This fee type was not found. Load the page again.");
    const whoChanged = old.appliesTo !== x.appliesTo;
    if (whoChanged && old.billed) throw new Error(`${old.name} is on bills already, so who pays it can't change. Add a new fee type instead.`);
    await tx.update(feeHead).set(next).where(eq(feeHead.headId, x.headId));
    if (old.name !== name) {
      // Other sections find their fee type by its name.
      for (const u of await listTypeUses(tx)) if (u.name === old.name) await setSettingIn(tx, { key: u.key, value: name, actorUserId: x.actorUserId });
    }
    await recordAudit(
      {
        userId: x.actorUserId,
        action: "fee_head.update",
        entityName: "fee_head",
        entityId: x.headId,
        oldValue: { name: old.name, whoPays: WHO_PAYS[old.appliesTo], givenBack: old.back },
        newValue: { name, whoPays: WHO_PAYS[x.appliesTo], givenBack: x.back },
      },
      tx,
    );
    return { whoChanged: whoChanged && old.fees > 0 ? { from: WHO_PAYS[old.appliesTo], to: WHO_PAYS[x.appliesTo], fees: old.fees } : null };
  });
}

export async function switchType(x: { headId: number; on: boolean; actorUserId: number }): Promise<string> {
  return withTransaction(async (tx) => {
    await tx.select({ headId: feeHead.headId }).from(feeHead).where(eq(feeHead.headId, x.headId)).for("update");
    const t = (await listTypes(tx)).find((y) => y.headId === x.headId);
    if (!t) throw new Error("This fee type was not found. Load the page again.");
    if (!x.on && t.fees > 0) throw new Error(`${t.name} is part of ${t.fees === 1 ? "a fee" : `${t.fees} fees`}. Take it out there first.`);
    if (!x.on && t.uses.length > 0) throw new Error(`${t.name} is used for ${t.uses.join(" and ")}. Choose another fee type for them in Settings first.`);
    await tx.update(feeHead).set({ isActive: x.on ? 1 : 0 }).where(eq(feeHead.headId, x.headId));
    await recordAudit({ userId: x.actorUserId, action: x.on ? "fee_head.activate" : "fee_head.deactivate", entityName: "fee_head", entityId: x.headId, oldValue: { isActive: t.isActive }, newValue: { isActive: x.on } }, tx);
    return t.name;
  });
}

// ---- Payment rules ------------------------------------------------------------------

export type PlanRow = Plan & { isActive: boolean; students: number };

export async function listPlans(runner: Pick<Tx, "select"> = db): Promise<PlanRow[]> {
  const rows = await runner.select().from(paymentPlan).orderBy(desc(paymentPlan.isActive), asc(paymentPlan.installmentsPerYear), asc(paymentPlan.planId));
  const used = await runner.select({ planId: studentFeePlan.paymentPlanId, n: count() }).from(studentFeePlan).groupBy(studentFeePlan.paymentPlanId);
  return rows.map((r) => ({
    planId: r.planId,
    name: r.name,
    count: r.installmentsPerYear,
    months: r.monthsPerInstallment,
    isActive: r.isActive === 1,
    students: used.find((u) => u.planId === r.planId)?.n ?? 0,
  }));
}

export async function savePlan(x: { planId: number | null; name: string; count: number; months: number; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.select({ planId: paymentPlan.planId }).from(paymentPlan).for("update");
    const plans = await listPlans(tx);
    const twin = plans.find((p) => p.name.toLowerCase() === x.name.toLowerCase() && p.planId !== x.planId);
    if (twin) throw new Error(twin.isActive ? `${twin.name} is there already.` : `${twin.name} is there already, but switched off. Switch it on again.`);
    const next = { name: x.name, installmentsPerYear: x.count, monthsPerInstallment: x.months };
    const seen = { name: x.name, instalments: x.count, monthsApart: x.months };
    if (x.planId === null) {
      const [r] = await tx.insert(paymentPlan).values({ ...next, createdBy: x.actorUserId });
      await recordAudit({ userId: x.actorUserId, action: "payment_plan.create", entityName: "payment_plan", entityId: Number(r.insertId), newValue: seen }, tx);
      return;
    }
    const old = plans.find((p) => p.planId === x.planId);
    if (!old) throw new Error("This was not found. Load the page again.");
    if (old.students > 0 && (old.count !== x.count || (x.count > 1 && old.months !== x.months))) {
      throw new Error("Students pay this way already, so only the name can change. Add a new one instead.");
    }
    await tx.update(paymentPlan).set(next).where(eq(paymentPlan.planId, x.planId));
    await recordAudit({ userId: x.actorUserId, action: "payment_plan.update", entityName: "payment_plan", entityId: x.planId, oldValue: { name: old.name, instalments: old.count, monthsApart: old.months }, newValue: seen }, tx);
  });
}

async function findPlan(planId: number, tx: Tx): Promise<PlanRow> {
  await tx.select({ planId: paymentPlan.planId }).from(paymentPlan).where(eq(paymentPlan.planId, planId)).for("update");
  const plan = (await listPlans(tx)).find((p) => p.planId === planId);
  if (!plan) throw new Error("This was not found. Load the page again.");
  return plan;
}

export async function switchPlan(x: { planId: number; on: boolean; actorUserId: number }): Promise<string> {
  return withTransaction(async (tx) => {
    const plan = await findPlan(x.planId, tx);
    if (!x.on && (await getDefaultPlan(tx))?.planId === x.planId) throw new Error("New students get this one. Choose another one for them first.");
    await tx.update(paymentPlan).set({ isActive: x.on ? 1 : 0 }).where(eq(paymentPlan.planId, x.planId));
    await recordAudit({ userId: x.actorUserId, action: x.on ? "payment_plan.activate" : "payment_plan.deactivate", entityName: "payment_plan", entityId: x.planId, oldValue: { isActive: plan.isActive }, newValue: { isActive: x.on } }, tx);
    return plan.name;
  });
}

export async function chooseDefaultPlan(x: { planId: number; actorUserId: number }): Promise<string> {
  return withTransaction(async (tx) => {
    const plan = await findPlan(x.planId, tx);
    if (!plan.isActive) throw new Error("This one is switched off. Switch it on first.");
    await setSettingIn(tx, { key: DEFAULT_PLAN_KEY, value: x.planId, description: "How new students pay the year's fees", module: "fees", actorUserId: x.actorUserId });
    return plan.name;
  });
}

export async function loadDueSettings(): Promise<DueSettings> {
  const s = await getFeeDueSettings();
  return { rule: s.firstDueRule, day: s.dueDayOfMonth };
}

export async function saveDueSettings(x: DueSettings & { actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    await setSettingIn(tx, { key: "fees.first_due_rule", value: x.rule, module: "fees", actorUserId: x.actorUserId });
    await setSettingIn(tx, { key: "fees.due_day_of_month", value: x.day, module: "fees", actorUserId: x.actorUserId });
  });
}

/** The college's one late fine rule: a new one replaces the old one. */
export async function saveLateFine(x: { afterDays: number; perDay: number; most: number; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const rows = await tx.select({ ruleId: lateFeeRule.ruleId, createdAt: lateFeeRule.createdAt }).from(lateFeeRule).where(eq(lateFeeRule.isActive, 1)).for("update");
    const old = await getLateFineRule(tx);
    if (old && old.afterDays === x.afterDays && old.perDay === x.perDay && old.most === x.most) throw new Error("Nothing was changed.");
    if (rows.length > 0) await tx.update(lateFeeRule).set({ isActive: 0 }).where(eq(lateFeeRule.isActive, 1));
    // Other amounts count from today; only another limit goes on counting from the first day.
    const goesOn = old !== null && old.afterDays === x.afterDays && old.perDay === x.perDay;
    const [r] = await tx.insert(lateFeeRule).values({
      headId: null,
      afterDays: x.afterDays,
      finePerDay: x.perDay.toFixed(2),
      maxFine: x.most.toFixed(2),
      createdBy: x.actorUserId,
      createdAt: goesOn ? rows.find((y) => y.ruleId === old.ruleId)!.createdAt : utcNowSql(),
    });
    await recordAudit(
      {
        userId: x.actorUserId,
        action: "fees.late_rule.on",
        entityName: "late_fee_rule",
        entityId: Number(r.insertId),
        oldValue: old ? { afterDays: old.afterDays, eachDay: old.perDay, atMost: old.most } : null,
        newValue: { afterDays: x.afterDays, eachDay: x.perDay, atMost: x.most },
      },
      tx,
    );
  });
}

export async function stopLateFine(actorUserId: number): Promise<void> {
  await withTransaction(async (tx) => {
    const rows = await tx.select({ ruleId: lateFeeRule.ruleId }).from(lateFeeRule).where(eq(lateFeeRule.isActive, 1)).for("update");
    const old = await getLateFineRule(tx);
    if (!old) throw new Error("The late fine is off already.");
    await tx.update(lateFeeRule).set({ isActive: 0 }).where(inArray(lateFeeRule.ruleId, rows.map((r) => r.ruleId)));
    await recordAudit({ userId: actorUserId, action: "fees.late_rule.off", entityName: "late_fee_rule", entityId: old.ruleId, oldValue: { isActive: true }, newValue: { isActive: false } }, tx);
  });
}
