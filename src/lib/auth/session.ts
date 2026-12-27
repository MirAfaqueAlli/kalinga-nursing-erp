import { createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";

import { env } from "@/lib/env";

const COOKIE_NAME = "erp_session";
const REMEMBER_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
const SHORT_MAX_AGE_SECONDS = 60 * 60 * 24; // 1 day

function sign(payload: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(payload).digest("base64url");
}

type RememberMode = "short" | "default" | "long";

const MAX_AGE: Record<RememberMode, number> = {
  short: SHORT_MAX_AGE_SECONDS,
  default: DEFAULT_MAX_AGE_SECONDS,
  long: REMEMBER_MAX_AGE_SECONDS,
};

/**
 * A keyed fingerprint of the stored password hash. The cookie carries it, so
 * changing or resetting a password ends every session made with the old one.
 */
export function passwordFingerprint(passwordHash: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(`pw|${passwordHash}`).digest("base64url").slice(0, 22);
}

export function encodeSession(userId: number, passwordHash: string, remember: RememberMode = "default"): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, pw: passwordFingerprint(passwordHash), r: remember }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeSession(
  token: string,
): { userId: number; pw: string | null; remember: RememberMode } | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;

  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (typeof data.userId !== "number") return null;
    const remember: RememberMode = data.r === "short" || data.r === "long" ? data.r : "default";
    return { userId: data.userId, pw: typeof data.pw === "string" ? data.pw : null, remember };
  } catch {
    return null;
  }
}

async function writeSessionCookie(userId: number, passwordHash: string, remember: RememberMode): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, encodeSession(userId, passwordHash, remember), {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE[remember],
  });
}

export async function setSession(userId: number, passwordHash: string, rememberMe?: boolean): Promise<void> {
  await writeSessionCookie(
    userId,
    passwordHash,
    rememberMe === true ? "long" : rememberMe === false ? "short" : "default",
  );
}

/**
 * After the signed-in user changes their own password: keeps this device
 * signed in (same remember choice) while sessions elsewhere end.
 */
export async function renewSessionAfterPasswordChange(userId: number, passwordHash: string): Promise<void> {
  const token = await getSessionToken();
  const current = token ? decodeSession(token) : null;
  await writeSessionCookie(userId, passwordHash, current?.remember ?? "default");
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function getSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(COOKIE_NAME)?.value;
}
