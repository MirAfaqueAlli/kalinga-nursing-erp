import { eq } from "drizzle-orm";

import { db } from "@/db";
import { staff, student } from "@/db/schema";

/** The person's name: their staff or student record, else the login name. */
export async function displayNameFor(userId: number, username: string): Promise<string> {
  const [s] = await db.select({ name: staff.name }).from(staff).where(eq(staff.userId, userId)).limit(1);
  if (s?.name) return s.name;
  const [st] = await db.select({ name: student.name }).from(student).where(eq(student.userId, userId)).limit(1);
  return st?.name || username;
}

/** Up to two initials for an avatar. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}
