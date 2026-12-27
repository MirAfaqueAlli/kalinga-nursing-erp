import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { env } from "@/lib/env";

const COOKIE_NAME = "erp_student_creds";

export type StudentHandoffCreds = {
  studentId: number;
  studentName: string;
  username: string;
  tempPassword: string;
  expiresAt: number;
};

function sign(payloadB64: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(payloadB64).digest("base64url");
}

export async function setStudentHandoffCreds(
  data: Omit<StudentHandoffCreds, "expiresAt">,
): Promise<void> {
  const payload: StudentHandoffCreds = {
    ...data,
    expiresAt: Date.now() + 180_000, // 3 minutes
  };
  const b64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = sign(b64);
  const store = await cookies();
  store.set(COOKIE_NAME, `${b64}.${sig}`, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 180,
  });
}

export async function readStudentHandoffCreds(
  studentId: number,
): Promise<StudentHandoffCreds | null> {
  const store = await cookies();
  const raw = store.get(COOKIE_NAME)?.value;
  if (!raw) return null;

  const [b64, sig] = raw.split(".");
  if (!b64 || !sig) return null;

  const expected = sign(b64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(b64, "base64url").toString("utf8"),
    ) as StudentHandoffCreds;
    if (parsed.studentId !== studentId || Date.now() > parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearStudentHandoffCreds(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
