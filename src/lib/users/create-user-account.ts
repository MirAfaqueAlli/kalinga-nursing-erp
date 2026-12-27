import { randomInt } from "node:crypto";

import bcrypt from "bcryptjs";
import { eq, inArray } from "drizzle-orm";

import type { Tx } from "@/db";
import { db, withTransaction } from "@/db";
import { institution, role, userAccount, userRole } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { env } from "@/lib/env";
import { queueMessage } from "@/lib/messaging/outbox";
import { getSetting } from "@/lib/settings";

const PASSWORD_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#%!";

export function generateTempPassword(length = 12): string {
  let out = "";
  for (let i = 0; i < length; i++) {
    out += PASSWORD_CHARSET[randomInt(0, PASSWORD_CHARSET.length)];
  }
  return out;
}

function sanitizeBaseUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, ".")
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 60);
  return cleaned.length >= 3 ? cleaned : `user${cleaned}`;
}

async function resolveUniqueUsername(
  runner: Tx | typeof db,
  baseInput: string,
): Promise<string> {
  const base = sanitizeBaseUsername(baseInput);
  let candidate = base;
  for (let attempt = 0; attempt < 50; attempt++) {
    const existing = await runner
      .select({ userId: userAccount.userId })
      .from(userAccount)
      .where(eq(userAccount.username, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
    candidate = `${base.slice(0, 52)}${attempt + 2}`;
  }
  return `${base.slice(0, 48)}${Date.now().toString().slice(-6)}`;
}

export type CreateUserAccountInput = {
  email?: string | null;
  phone?: string | null;
  name: string;
  username?: string | null;
  roleIds: number[];
  actorUserId?: number | null;
  sendCredentialsEmail?: boolean;
};

export type CreateUserAccountResult = {
  userId: number;
  username: string;
  tempPassword: string;
  outboxId: number | null;
};

export async function createUserAccount(
  input: CreateUserAccountInput,
  externalTx?: Tx,
): Promise<CreateUserAccountResult> {
  const uniqueRoleIds = [...new Set(input.roleIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (uniqueRoleIds.length === 0) {
    throw new Error("At least one valid roleId is required.");
  }

  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  const phone = input.phone?.trim() ? input.phone.trim() : null;
  const tempPassword = generateTempPassword(12);
  const passwordHash = await bcrypt.hash(tempPassword, 10);

  const [instRows, appBaseUrl] = await Promise.all([
    db.select({ name: institution.name }).from(institution).limit(1),
    getSetting<string>("auth.app_base_url", env.APP_BASE_URL),
  ]);
  const institutionName = instRows[0]?.name ?? env.APP_NAME;
  const loginUrl = `${appBaseUrl.replace(/\/+$/, "")}/login`;

  const run = async (tx: Tx): Promise<CreateUserAccountResult> => {
    const activeRoles = await tx
      .select({ roleId: role.roleId })
      .from(role)
      .where(inArray(role.roleId, uniqueRoleIds));

    if (activeRoles.length === 0) {
      throw new Error("Selected roles do not exist.");
    }

    const baseName = input.username?.trim()
      ? input.username.trim()
      : email
        ? email.split("@")[0]
        : input.name;

    const username = input.username?.trim()
      ? sanitizeBaseUsername(input.username.trim())
      : await resolveUniqueUsername(tx, baseName);

    const inserted = await tx.insert(userAccount).values({
      username,
      email,
      phone,
      passwordHash,
      status: "active",
      mustChangePassword: 1,
    });
    const userId = Number(inserted[0].insertId);

    for (const r of activeRoles) {
      await tx.insert(userRole).values({ userId, roleId: r.roleId });
    }

    let outboxId: number | null = null;
    if (email && input.sendCredentialsEmail !== false) {
      outboxId = await queueMessage(
        {
          channel: "email",
          toAddress: email,
          templateCode: "user_credentials",
          variables: {
            name: input.name || username,
            username,
            temp_password: tempPassword,
            login_url: loginUrl,
            institution_name: institutionName,
          },
          relatedEntity: "user_account",
          relatedId: userId,
        },
        tx,
      );
    }

    await recordAudit(
      {
        userId: input.actorUserId ?? null,
        action: "user.create",
        entityName: "user_account",
        entityId: userId,
        newValue: {
          username,
          email,
          phone,
          roleIds: activeRoles.map((r) => r.roleId),
          outboxId,
        },
      },
      tx,
    );

    return { userId, username, tempPassword, outboxId };
  };

  return externalTx ? run(externalTx) : withTransaction(run);
}

export async function resetUserPasswordByAdmin(params: {
  userId: number;
  actorUserId: number;
}): Promise<{ tempPassword: string; outboxId: number | null }> {
  const tempPassword = generateTempPassword(12);
  const passwordHash = await bcrypt.hash(tempPassword, 10);

  const [instRows, appBaseUrl] = await Promise.all([
    db.select({ name: institution.name }).from(institution).limit(1),
    getSetting<string>("auth.app_base_url", env.APP_BASE_URL),
  ]);
  const institutionName = instRows[0]?.name ?? env.APP_NAME;
  const loginUrl = `${appBaseUrl.replace(/\/+$/, "")}/login`;

  return withTransaction(async (tx) => {
    const rows = await tx
      .select()
      .from(userAccount)
      .where(eq(userAccount.userId, params.userId))
      .limit(1);
    if (rows.length === 0) throw new Error("User account not found.");
    const u = rows[0];

    await tx
      .update(userAccount)
      .set({
        passwordHash,
        mustChangePassword: 1,
        passwordResetToken: null,
        resetExpiresAt: null,
      })
      .where(eq(userAccount.userId, params.userId));

    let outboxId: number | null = null;
    if (u.email) {
      outboxId = await queueMessage(
        {
          channel: "email",
          toAddress: u.email,
          templateCode: "user_credentials",
          variables: {
            name: u.username,
            username: u.username,
            temp_password: tempPassword,
            login_url: loginUrl,
            institution_name: institutionName,
          },
          relatedEntity: "user_account",
          relatedId: u.userId,
        },
        tx,
      );
    }

    await recordAudit(
      {
        userId: params.actorUserId,
        action: "user.admin_reset_password",
        entityName: "user_account",
        entityId: u.userId,
        newValue: { mustChangePassword: 1, outboxId },
      },
      tx,
    );

    return { tempPassword, outboxId };
  });
}
