/**
 * Pure helpers for the Outbox: hiding secrets in message text and naming what
 * a message was about.
 */

export const SECRET_MASK = "••••••";

/**
 * Hides one-time secrets in a message: temporary passwords, one-time codes and
 * the token in sign-in or password-reset links. Everything else is kept.
 */
export function redactSecrets(body: string): string {
  return body
    .replace(
      /^([ \t]*(?:temporary[ \t]+|new[ \t]+|initial[ \t]+)?(?:password|passcode|otp|one[- ]time[ \t]+(?:password|code))[ \t]*[:=][ \t]*)(\S.*)$/gim,
      `$1${SECRET_MASK}`,
    )
    .replace(/([?&](?:token|code|otp|key)=)[^\s&#]+/gi, `$1${SECRET_MASK}`);
}

/** True when the message holds something redactSecrets would hide. */
export function hasSecrets(body: string): boolean {
  return redactSecrets(body) !== body;
}

const RELATED: Readonly<Record<string, { label: string; href?: (id: string) => string }>> = {
  user_account: { label: "Login account" },
  test_email: { label: "Test email" },
  receipt: { label: "Fee receipt", href: (id) => `/fees/receipts/${id}` },
  fee_reminder: { label: "Fee reminder" },
  fee_reminder_manual: { label: "Fee reminder (sent by hand)" },
  application_document: { label: "Admission document" },
  assignment: { label: "Assignment" },
  assignment_submission: { label: "Assignment submission" },
  attendance_shortage: { label: "Attendance shortage" },
  certificate_request: { label: "Certificate request" },
  clinical_rotation: { label: "Clinical rotation", href: (id) => `/clinical/rotations/${id}` },
  disciplinary_action: { label: "Disciplinary action" },
  grievance: { label: "Grievance", href: (id) => `/grievances/${id}` },
  result: { label: "Exam result" },
  exam: { label: "Exam" },
  staff_leave: { label: "Staff leave" },
  student_leave_request: { label: "Student leave" },
  substitution: { label: "Class substitution" },
};

/** What a message was about, in words, with a link where the app has a page for it. */
export function relatedLabel(
  entity: string | null | undefined,
  id: string | number | null | undefined,
): { label: string; href: string | null } | null {
  if (!entity) return null;
  const known = RELATED[entity];
  const idText = id == null || id === "" ? "" : String(id);
  const name = known?.label ?? entity.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return {
    label: idText && entity !== "test_email" ? `${name} #${idText}` : name,
    href: known?.href && /^\d+$/.test(idText) ? known.href(idText) : null,
  };
}

/** The email setup in words, for the status line on the Outbox page. */
export function describeEmailSetup(cfg: {
  driver: string | null | undefined;
  host: string | null | undefined;
  from: string | null | undefined;
}): { ok: boolean; text: string } {
  if (cfg.driver === "mock") {
    return {
      ok: false,
      text: "Test mode: emails are marked sent but nothing actually leaves the server (SMTP_DRIVER=mock).",
    };
  }
  if (!cfg.host) {
    return { ok: false, text: "Email is not set up: no mail server (SMTP_HOST) is configured, so every email fails." };
  }
  const from = (cfg.from ?? "").trim();
  return { ok: true, text: `Emails are sent through ${cfg.host}${from ? ` from ${from}` : ""}.` };
}

/** A delivery error in plain words; unknown errors are shown as they came. */
export function friendlyOutboxError(error: string | null | undefined): string | null {
  if (!error) return null;
  const e = error.toLowerCase();
  if (e.includes("smtp_host is not configured")) return "Email was not set up when this was tried.";
  if (e.includes("sms provider not configured")) return "Text messages (SMS) are not connected yet, so this is waiting.";
  if (/\b535\b|invalid login|username and password not accepted|authentication/.test(e)) {
    return `The mail server refused the email account's login. (${error})`;
  }
  if (/etimedout|econnrefused|enotfound|getaddrinfo|socket|connection/.test(e)) {
    return `Couldn't reach the mail server. (${error})`;
  }
  if (/\b55[0-4]\b|recipient|mailbox unavailable|no such user/.test(e)) {
    return `The address was refused; check it is spelled right. (${error})`;
  }
  return error;
}

export { formatDbTimeIst } from "@/lib/db-time";
