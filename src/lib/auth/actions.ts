"use server";

import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { and, eq, or } from "drizzle-orm";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import { institution, userAccount } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import {
  createLoginRateLimiter,
  getRequestIp,
  loginRateLimiter,
} from "@/lib/auth/rate-limit";
import { destroySession, renewSessionAfterPasswordChange, setSession } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { getSetting } from "@/lib/settings";
import { shouldShowProfileCheck } from "@/lib/student-profile-check";

const resetRateLimiter = createLoginRateLimiter(new Map(), {
  windowMs: 15 * 60 * 1000,
  maxPerAccount: 3,
  maxPerIp: 15,
});

function toMysqlUtcDatetime(date: Date): string {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

function parseMysqlUtcDatetime(raw: string): Date {
  return new Date(`${raw.replace(" ", "T")}Z`);
}

function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username or email is required"),
  password: z.string().min(1, "Password is required"),
});

export async function loginAction(formData: FormData): Promise<void> {
  const parsed = loginSchema.safeParse({
    username: formData.get("username"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    redirect(
      "/login?error=" + encodeURIComponent("Username or email and password are required."),
    );
  }

  const identifier = parsed.data.username.trim();
  const normalizedEmail = identifier.toLowerCase();
  const ip = await getRequestIp();

  const limitCheck = loginRateLimiter.check(ip, identifier);
  if (!limitCheck.allowed) {
    await recordAudit({
      action: "auth.login_rate_limited",
      entityName: "user_account",
      entityId: identifier.slice(0, 100),
      ip,
      newValue: { retryAfterSeconds: limitCheck.retryAfterSeconds },
    });
    const mins = Math.max(1, Math.ceil(limitCheck.retryAfterSeconds / 60));
    redirect(
      "/login?error=" +
        encodeURIComponent(
          `Too many failed login attempts. Try again in ${mins} minute(s).`,
        ),
    );
  }

  const users = await db
    .select()
    .from(userAccount)
    .where(
      or(
        eq(userAccount.username, identifier),
        eq(userAccount.email, normalizedEmail),
      ),
    )
    .limit(1);

  const user = users[0];
  const valid = user
    ? await bcrypt.compare(parsed.data.password, user.passwordHash)
    : false;

  if (!user || !valid) {
    loginRateLimiter.recordFailure(ip, identifier);
    await recordAudit({
      userId: user?.userId ?? null,
      action: "auth.login_failed",
      entityName: "user_account",
      entityId: user?.userId ?? identifier.slice(0, 100),
      ip,
    });
    redirect("/login?error=" + encodeURIComponent("Invalid username/email or password."));
  }

  if (user.status !== "active") {
    await recordAudit({
      userId: user.userId,
      action: "auth.login_inactive",
      entityName: "user_account",
      entityId: user.userId,
      ip,
    });
    redirect("/login?error=" + encodeURIComponent("Account is not active."));
  }

  loginRateLimiter.clearSuccess(ip, identifier);

  await db
    .update(userAccount)
    .set({ lastLogin: toMysqlUtcDatetime(new Date()) })
    .where(eq(userAccount.userId, user.userId));

  await recordAudit({
    userId: user.userId,
    action: "auth.login",
    entityName: "user_account",
    entityId: user.userId,
    ip,
  });

  const rememberMe = formData.get("rememberMe") === "on";
  await setSession(user.userId, user.passwordHash, rememberMe);
  if (user.mustChangePassword === 1) {
    redirect("/change-password");
  }
  redirect("/dashboard");
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
  confirmPassword: z.string().min(1, "Please confirm your new password"),
});

export async function changePasswordAction(formData: FormData): Promise<void> {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const parsed = changePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) {
    redirect("/change-password?error=" + encodeURIComponent("Check the password fields (min 8 characters)."));
  }
  if (parsed.data.newPassword !== parsed.data.confirmPassword) {
    redirect("/change-password?error=" + encodeURIComponent("New passwords do not match."));
  }

  const rows = await db
    .select()
    .from(userAccount)
    .where(eq(userAccount.userId, user.userId))
    .limit(1);
  const account = rows[0];
  const valid = account
    ? await bcrypt.compare(parsed.data.currentPassword, account.passwordHash)
    : false;
  if (!valid) {
    redirect("/change-password?error=" + encodeURIComponent("Current password is incorrect."));
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  await db
    .update(userAccount)
    .set({
      passwordHash,
      mustChangePassword: 0,
      passwordResetToken: null,
      resetExpiresAt: null,
    })
    .where(eq(userAccount.userId, user.userId));
  // Other devices are signed out by the new password; this one stays signed in.
  await renewSessionAfterPasswordChange(user.userId, passwordHash);

  await recordAudit({
    userId: user.userId,
    action: "auth.change_password",
    entityName: "user_account",
    entityId: user.userId,
  });

  // First login of a student: show the profile check if anything is outstanding.
  // A voluntary change comes back to the page with a confirmation.
  let next = user.mustChangePassword ? "/dashboard" : "/change-password?done=1";
  if (user.mustChangePassword) {
    try {
      if (await shouldShowProfileCheck(user.userId)) next = "/students/my-profile/check?welcome=1";
    } catch (e) {
      console.warn("[auth] profile check skipped", (e as Error).message);
    }
  }
  redirect(next);
}

const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your username or email"),
});

export async function requestPasswordResetAction(formData: FormData): Promise<void> {
  const parsed = forgotPasswordSchema.safeParse({
    identifier: formData.get("identifier"),
  });
  if (!parsed.success) {
    redirect("/forgot-password?error=" + encodeURIComponent("Please enter your username or email."));
  }

  const identifier = parsed.data.identifier.trim();
  const ip = await getRequestIp();
  const limitCheck = resetRateLimiter.check(ip, identifier);
  if (!limitCheck.allowed) {
    redirect(
      "/forgot-password?error=" +
        encodeURIComponent("Too many reset requests. Please try again later."),
    );
  }
  resetRateLimiter.recordFailure(ip, identifier);

  const users = await db
    .select()
    .from(userAccount)
    .where(
      and(
        eq(userAccount.status, "active"),
        or(
          eq(userAccount.username, identifier),
          eq(userAccount.email, identifier.toLowerCase()),
        ),
      ),
    )
    .limit(1);

  const account = users[0];
  if (account?.email) {
    const rawToken = randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(rawToken);
    const expiresMinutes = 60;
    const expiresAt = toMysqlUtcDatetime(
      new Date(Date.now() + expiresMinutes * 60 * 1000),
    );

    const [instRows, appBaseUrl] = await Promise.all([
      db.select({ name: institution.name }).from(institution).limit(1),
      getSetting<string>("auth.app_base_url", env.APP_BASE_URL),
    ]);
    const institutionName = instRows[0]?.name ?? env.APP_NAME;
    const resetUrl = `${appBaseUrl.replace(/\/+$/, "")}/reset-password?token=${rawToken}`;

    let resetOutboxId: number | null = null;
    await withTransaction(async (tx) => {
      await tx
        .update(userAccount)
        .set({
          passwordResetToken: tokenHash,
          resetExpiresAt: expiresAt,
        })
        .where(eq(userAccount.userId, account.userId));

      const outboxId = await queueMessage(
        {
          channel: "email",
          toAddress: account.email!,
          templateCode: "password_reset",
          variables: {
            name: account.username,
            username: account.username,
            reset_url: resetUrl,
            expires_minutes: expiresMinutes,
            institution_name: institutionName,
          },
          relatedEntity: "user_account",
          relatedId: account.userId,
        },
        tx,
      );
      resetOutboxId = outboxId;

      await recordAudit(
        {
          userId: account.userId,
          action: "auth.password_reset_requested",
          entityName: "user_account",
          entityId: account.userId,
          ip,
          newValue: { outboxId },
        },
        tx,
      );
    });

    await dispatchOutboxIds([resetOutboxId]);
  }

  redirect("/forgot-password?sent=1");
}

const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, "Invalid reset token"),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
  confirmPassword: z.string().min(1, "Confirm your new password"),
});

export async function resetPasswordAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const parsed = resetPasswordSchema.safeParse({
    token,
    newPassword: formData.get("newPassword"),
    confirmPassword: formData.get("confirmPassword"),
  });

  if (!parsed.success) {
    redirect(
      `/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(
        parsed.error.issues[0]?.message ?? "Invalid password reset details.",
      )}`,
    );
  }

  if (parsed.data.newPassword !== parsed.data.confirmPassword) {
    redirect(
      `/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(
        "Passwords do not match.",
      )}`,
    );
  }

  const tokenHash = hashResetToken(parsed.data.token);
  const rows = await db
    .select()
    .from(userAccount)
    .where(
      and(
        eq(userAccount.passwordResetToken, tokenHash),
        eq(userAccount.status, "active"),
      ),
    )
    .limit(1);

  const account = rows[0];
  if (!account || !account.resetExpiresAt) {
    redirect(
      `/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(
        "This reset link is invalid or has already been used.",
      )}`,
    );
  }

  const expiry = parseMysqlUtcDatetime(account.resetExpiresAt);
  if (Number.isNaN(expiry.getTime()) || expiry.getTime() < Date.now()) {
    redirect(
      `/reset-password?token=${encodeURIComponent(token)}&error=${encodeURIComponent(
        "This reset link has expired. Please request a new one.",
      )}`,
    );
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  const ip = await getRequestIp();

  await withTransaction(async (tx) => {
    await tx
      .update(userAccount)
      .set({
        passwordHash,
        mustChangePassword: 0,
        passwordResetToken: null,
        resetExpiresAt: null,
      })
      .where(eq(userAccount.userId, account.userId));

    await recordAudit(
      {
        userId: account.userId,
        action: "auth.password_reset_completed",
        entityName: "user_account",
        entityId: account.userId,
        ip,
      },
      tx,
    );
  });

  redirect(
    "/login?message=" +
      encodeURIComponent("Your password has been reset. You can now sign in."),
  );
}

export async function logoutAction(): Promise<void> {
  const user = await getSessionUser();
  if (user) {
    await recordAudit({
      userId: user.userId,
      action: "auth.logout",
      entityName: "user_account",
      entityId: user.userId,
    });
  }
  await destroySession();
  redirect("/login");
}
