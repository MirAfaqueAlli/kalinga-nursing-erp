/** When an email that wasn't sent is tried again by itself. No database access. */

/**
 * Minutes after the email was written at which it may be tried again, by the number of
 * tries made so far. The last one is after more than a day, because a mail account that
 * reached its daily limit (Gmail) sends again only then.
 */
const TRY_AT = [10, 10, 60, 4 * 60, 12 * 60, 30 * 60] as const;
/** Older ones are left to a person: the news in them may be out of date. */
export const TRY_FOR_DAYS = 2;
export const MOST_TRIES = TRY_AT.length;

/** An email that is no use later than this many minutes after it was written. */
const NO_USE_AFTER: Readonly<Record<string, number>> = {
  // The link in it works for 60 minutes.
  password_reset: 45,
};

/**
 * What went wrong:
 * - "address": this email can't arrive, trying again changes nothing;
 * - "server": the mail server or our account there, so other emails would fail too;
 * - "other": this email, for the moment.
 */
export function failureKind(error: string | null | undefined): "address" | "server" | "other" {
  const e = (error ?? "").toLowerCase();
  if (/daily user sending|sending limit|quota exceeded|rate limit|too many (messages|emails|login)|\b4\.7\.0\b|\b5\.4\.5\b/.test(e)) return "server";
  if (/smtp_host is not configured|etimedout|econn|esocket|enotfound|eai_again|getaddrinfo|epipe|socket|connection|greeting never|timed? ?out|certificate|\b(53[0458]|421|454)[ -]|invalid login|missing credentials|username and password not accepted/.test(e)) {
    return "server";
  }
  if (/no recipients defined|invalid recipient|invalid address/.test(e)) return "address";
  const code = /(?:^|[\s:])([45])\d\d[ -]/.exec(e)?.[1];
  return code === "5" ? "address" : "other";
}

export type TriedEmail = {
  status: string;
  attempts: number;
  templateCode: string | null;
  error: string | null;
  /** Minutes since it was written. */
  age: number;
};

/** The ERP still tries this one by itself, now or later. */
export function triesAgain(m: TriedEmail): boolean {
  if (m.status !== "failed" && m.status !== "queued") return false;
  if (m.attempts >= MOST_TRIES || m.age >= TRY_FOR_DAYS * 24 * 60) return false;
  const useful = m.templateCode ? NO_USE_AFTER[m.templateCode] : undefined;
  if (useful !== undefined && Math.max(m.age, TRY_AT[m.attempts]) >= useful) return false;
  return m.status === "queued" || failureKind(m.error) !== "address";
}

/** ... and its time has come. */
export const isDueAgain = (m: TriedEmail): boolean => triesAgain(m) && m.age >= TRY_AT[m.attempts];
