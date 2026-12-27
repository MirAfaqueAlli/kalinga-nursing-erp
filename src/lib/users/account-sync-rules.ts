/** Pure rules for keeping a login in step with its staff or student record. */

/** Admission gives this role; it is never given or taken away on the Users page. */
export const STUDENT_ROLE_NAME = "Student";

/** Student statuses that end access. Passed-out students keep it for results and certificates. */
export const STUDENT_STATUSES_WITHOUT_LOGIN: readonly string[] = ["dropped"];

export function studentKeepsLogin(status: string | null | undefined): boolean {
  return !STUDENT_STATUSES_WITHOUT_LOGIN.includes(String(status ?? "").toLowerCase());
}

export type LoginSyncResult = "on" | "off" | "unchanged" | "kept_last_admin" | "no_login";

export type EmailSyncResult = "updated" | "unchanged" | "taken" | "no_login";

/** A short note for the success message after a record change touched its login. */
export function loginSyncNote(active: LoginSyncResult, email: EmailSyncResult): string {
  const parts: string[] = [];
  if (active === "off") parts.push("Their login is now switched off.");
  if (active === "on") parts.push("Their login is switched on again.");
  if (active === "kept_last_admin") parts.push("Their login stays on: it is the last active Super Admin.");
  if (email === "updated") parts.push("Login email updated to match.");
  if (email === "taken") parts.push("The login email was not changed: another login already uses that address.");
  return parts.length ? ` ${parts.join(" ")}` : "";
}
