import { and, eq } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { enrollment, invoice, permission, role, rolePermission, student, userAccount, userRole } from "@/db/schema";
import { paiseToRupees, toPaise } from "@/lib/fee-calc";
import { listWatchers } from "@/lib/receipts";
import { listPrincipalUserIds } from "@/lib/staff-leave";
import { displayNameFor } from "@/lib/user-display";
import { sendUpdate } from "@/lib/user-updates";

/** Why a reason isn't enough yet, or null. */
export function reasonError(reason: string): string | null {
  if (reason.length < 5) return "Write the reason (at least 5 characters).";
  if (reason.length > 300) return "Keep the reason to 300 characters.";
  return null;
}

/** Active logins that hold a right through a role other than the admin's. */
export async function listUsersWho(code: string): Promise<number[]> {
  const rows = await db
    .selectDistinct({ userId: userRole.userId })
    .from(userRole)
    .innerJoin(userAccount, eq(userAccount.userId, userRole.userId))
    .innerJoin(role, eq(role.roleId, userRole.roleId))
    .innerJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .innerJoin(permission, eq(permission.permissionId, rolePermission.permissionId))
    .where(and(eq(permission.code, code), eq(role.isActive, 1), eq(role.isSuper, 0), eq(userAccount.status, "active")));
  return rows.map((r) => r.userId);
}

/** What the student's bill of a year comes to; null without a bill. */
export async function billTotal(enrollmentId: number, exec: typeof db | Tx = db): Promise<number | null> {
  const [row] = await exec
    .select({ total: invoice.totalAmount, off: invoice.discountAmount, fine: invoice.fineAmount })
    .from(invoice)
    .where(eq(invoice.enrollmentId, enrollmentId))
    .limit(1);
  return row ? paiseToRupees(toPaise(row.total) - toPaise(row.off) + toPaise(row.fine)) : null;
}

type Change = { studentId: number; name: string; reason: string; actorUserId: number; actorName: string };

/** The Principal hears about a student's new status. */
export async function tellStatusChanged(p: Change & { from: string; to: string }): Promise<void> {
  const people = [...(await listPrincipalUserIds())].filter((id) => id !== p.actorUserId);
  await sendUpdate(people, {
    kind: "student.status",
    title: `${p.name}: ${p.from} to ${p.to}`,
    body: `By ${p.actorName}. ${p.reason}`,
    link: `/students/directory/${p.studentId}`,
  });
}

/** The Principal and who gives fees hear about a hostel change, with what the bill was and is. */
export async function tellHostelChanged(p: Change & { enrollmentId: number; hosteller: boolean; before: number | null; after: number | null }): Promise<void> {
  const people = [...new Set([...(await listPrincipalUserIds()), ...(await listUsersWho("fees.structure.edit"))])].filter((id) => id !== p.actorUserId);
  const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;
  const bill =
    p.before === null || p.after === null ? "No bill yet" : p.before === p.after ? `Bill stays ${rupees(p.after)}` : `Bill ${rupees(p.before)} to ${rupees(p.after)}`;
  await sendUpdate(people, {
    kind: "student.hostel",
    title: `${p.name} is now a ${p.hosteller ? "hosteller" : "day scholar"}`,
    body: `${bill}. By ${p.actorName}. ${p.reason}`,
    link: `/fees/students/${p.enrollmentId}`,
  });
}

/** The Principal hears that something came off a student's bill. Never stops what was saved. */
export async function tellTakenOff(p: { enrollmentId: number; what: string; amount: number; reason: string; actorUserId: number; username: string }): Promise<void> {
  try {
    const [[who], by, watchers] = await Promise.all([
      db
        .select({ name: student.name })
        .from(enrollment)
        .innerJoin(student, eq(enrollment.studentId, student.studentId))
        .where(eq(enrollment.enrollmentId, p.enrollmentId))
        .limit(1),
      displayNameFor(p.actorUserId, p.username),
      listWatchers(p.actorUserId),
    ]);
    await sendUpdate(watchers, {
      kind: "fees.taken_off",
      title: `${p.what} taken off: ₹${p.amount.toLocaleString("en-IN")}, ${who?.name ?? "a student"}`,
      body: `By ${by}. ${p.reason}`,
      link: `/fees/students/${p.enrollmentId}`,
    });
  } catch (e) {
    console.error("[fees] telling about something taken off:", e);
  }
}
