/**
 * Keeps a login in step with the staff or student record it belongs to: the
 * login is switched off when the person leaves (staff marked inactive, student
 * dropped) and on again when they return, and the login email follows the
 * record's email. Every change is audited.
 */

import { and, count, eq, ne } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { role, userAccount, userRole } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import type { EmailSyncResult, LoginSyncResult } from "@/lib/users/account-sync-rules";

export * from "@/lib/users/account-sync-rules";

/** True when this user is the only active Super Admin left. */
export async function isLastActiveSuperAdmin(userId: number, tx?: Tx): Promise<boolean> {
  const runner = tx ?? db;
  const mine = await runner
    .select({ isSuper: role.isSuper })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .where(and(eq(userRole.userId, userId), eq(role.isSuper, 1)))
    .limit(1);
  if (mine.length === 0) return false;
  const [others] = await runner
    .select({ value: count() })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .innerJoin(userAccount, eq(userRole.userId, userAccount.userId))
    .where(and(eq(role.isSuper, 1), eq(userAccount.status, "active"), ne(userAccount.userId, userId)));
  return Number(others?.value ?? 0) === 0;
}


/** Switches a linked login on or off to match its record. */
export async function syncLoginActive(params: {
  userId: number | null | undefined;
  active: boolean;
  actorUserId: number;
  reason: string;
  tx?: Tx;
}): Promise<LoginSyncResult> {
  if (!params.userId) return "no_login";
  const runner = params.tx ?? db;
  const [account] = await runner
    .select({ status: userAccount.status })
    .from(userAccount)
    .where(eq(userAccount.userId, params.userId))
    .limit(1);
  if (!account) return "no_login";
  const next = params.active ? "active" : "inactive";
  if (account.status === next) return "unchanged";
  if (!params.active && (await isLastActiveSuperAdmin(params.userId, params.tx))) return "kept_last_admin";

  await runner.update(userAccount).set({ status: next }).where(eq(userAccount.userId, params.userId));
  await recordAudit(
    {
      userId: params.actorUserId,
      action: "user.set_status",
      entityName: "user_account",
      entityId: params.userId,
      oldValue: { status: account.status },
      newValue: { status: next, reason: params.reason },
    },
    params.tx,
  );
  return params.active ? "on" : "off";
}


/**
 * Sets the login email to the record's new email. A cleared email leaves the
 * login email alone (it is still where password resets go). Returns "taken"
 * when another login already uses the address.
 */
export async function syncLoginEmail(params: {
  userId: number | null | undefined;
  email: string | null | undefined;
  actorUserId: number;
  tx?: Tx;
}): Promise<EmailSyncResult> {
  const email = params.email?.trim() || null;
  if (!params.userId) return "no_login";
  if (!email) return "unchanged";
  const runner = params.tx ?? db;
  const [account] = await runner
    .select({ email: userAccount.email })
    .from(userAccount)
    .where(eq(userAccount.userId, params.userId))
    .limit(1);
  if (!account) return "no_login";
  if ((account.email ?? "").toLowerCase() === email.toLowerCase()) return "unchanged";
  const clash = await runner
    .select({ userId: userAccount.userId })
    .from(userAccount)
    .where(and(eq(userAccount.email, email), ne(userAccount.userId, params.userId)))
    .limit(1);
  if (clash.length > 0) return "taken";

  await runner.update(userAccount).set({ email }).where(eq(userAccount.userId, params.userId));
  await recordAudit(
    {
      userId: params.actorUserId,
      action: "user.email_update",
      entityName: "user_account",
      entityId: params.userId,
      oldValue: { email: account.email },
      newValue: { email, reason: "record email changed" },
    },
    params.tx,
  );
  return "updated";
}
