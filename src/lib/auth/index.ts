import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";

import { db } from "@/db";
import {
  permission,
  role,
  rolePermission,
  userAccount,
  userRole,
} from "@/db/schema";

import { hasAnyPermission, hasPermission } from "./can";
import { decodeSession, getSessionToken, passwordFingerprint } from "./session";

export type SessionUser = {
  userId: number;
  username: string;
  email: string | null;
  roles: string[];
  isSuper: boolean;
  permissions: string[];
  mustChangePassword: boolean;
};

export async function getSessionUser(): Promise<SessionUser | null> {
  const token = await getSessionToken();
  if (!token) return null;

  const decoded = decodeSession(token);
  if (!decoded) return null;

  const user = await db
    .select({
      userId: userAccount.userId,
      username: userAccount.username,
      email: userAccount.email,
      status: userAccount.status,
      mustChangePassword: userAccount.mustChangePassword,
      passwordHash: userAccount.passwordHash,
    })
    .from(userAccount)
    .where(eq(userAccount.userId, decoded.userId))
    .limit(1);

  if (user.length === 0 || user[0].status !== "active") return null;
  // Signed in before the password last changed (or by an older cookie): sign in again.
  if (!decoded.pw || decoded.pw !== passwordFingerprint(user[0].passwordHash)) return null;

  const activeRoles = await db
    .select({
      name: role.name,
      isSuper: role.isSuper,
    })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .where(and(eq(userRole.userId, decoded.userId), eq(role.isActive, 1)));

  const isSuper = activeRoles.some((r) => r.isSuper === 1);

  const permissions = isSuper
    ? (await db.select({ code: permission.code }).from(permission)).map((p) => p.code)
    : (
        await db
          .select({ code: permission.code })
          .from(userRole)
          .innerJoin(role, eq(userRole.roleId, role.roleId))
          .innerJoin(rolePermission, eq(role.roleId, rolePermission.roleId))
          .innerJoin(permission, eq(rolePermission.permissionId, permission.permissionId))
          .where(and(eq(userRole.userId, decoded.userId), eq(role.isActive, 1)))
      ).map((p) => p.code);

  return {
    userId: user[0].userId,
    username: user[0].username,
    email: user[0].email,
    roles: activeRoles.map((r) => r.name),
    isSuper,
    permissions: [...new Set(permissions)],
    mustChangePassword: user[0].mustChangePassword === 1,
  };
}

export async function requireAuth(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return user;
}

export async function requirePermission(
  permissionCode: string,
): Promise<SessionUser> {
  const user = await requireAuth();
  if (!hasPermission(user, permissionCode)) redirect("/403");
  return user;
}

export async function requireAnyPermission(
  permissionCodes: readonly string[],
): Promise<SessionUser> {
  const user = await requireAuth();
  if (!hasAnyPermission(user, permissionCodes)) redirect("/403");
  return user;
}

export async function can(permissionCode: string): Promise<boolean> {
  const user = await getSessionUser();
  return hasPermission(user, permissionCode);
}

export async function requireApiPermission(permissionCode: string): Promise<
  | { ok: true; user: SessionUser }
  | { ok: false; response: Response }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  if (user.mustChangePassword) {
    return {
      ok: false,
      response: Response.json({ error: "Password change required" }, { status: 403 }),
    };
  }
  if (!hasPermission(user, permissionCode)) {
    return {
      ok: false,
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { ok: true, user };
}
