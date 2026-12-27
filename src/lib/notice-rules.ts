/**
 * Pure rules for notices (no database access). Data access lives in
 * lib/notices.ts; unit-tested in __tests__/notice-rules.test.ts.
 *
 * Notices use the existing `announcement` table without new columns:
 *   - draft      publish_at IS NULL
 *   - scheduled  publish_at in the future
 *   - live       published and not yet expired
 *   - ended      expires_at has passed (withdrawing sets expires_at to now)
 * Datetimes are stored as UTC `YYYY-MM-DD HH:MM:SS` strings, like the rest of
 * the app, and shown in IST.
 */

export const NOTICE_TARGET_TYPES = [
  "all",
  "staff",
  "students",
  "programme",
  "batch",
  "section",
  "role",
] as const;

export type NoticeTargetType = (typeof NOTICE_TARGET_TYPES)[number];

/** Target types that point at a row (programme, batch, section, role id). */
export const REF_TARGET_TYPES = ["programme", "batch", "section", "role"] as const;

export type NoticeTarget = { type: NoticeTargetType; refId: number | null };

export const NOTICE_PRIORITIES = ["normal", "important", "urgent"] as const;
export type NoticePriority = (typeof NOTICE_PRIORITIES)[number];

export type NoticeStatus = "draft" | "scheduled" | "live" | "ended";

/** Who the signed-in user is, for matching notice targets. */
export type NoticeAudience = {
  isStaff: boolean;
  isStudent: boolean;
  roleIds: readonly number[];
  programmeIds: readonly number[];
  batchIds: readonly number[];
  sectionIds: readonly number[];
};

export function isNoticeTargetType(value: string): value is NoticeTargetType {
  return (NOTICE_TARGET_TYPES as readonly string[]).includes(value);
}

export function isNoticePriority(value: string): value is NoticePriority {
  return (NOTICE_PRIORITIES as readonly string[]).includes(value);
}

/** UTC now as stored in the database. */
export function utcNowSql(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}

export function noticeStatus(
  notice: { publishAt: string | null; expiresAt: string | null },
  nowSql: string,
): NoticeStatus {
  if (!notice.publishAt) return "draft";
  if (notice.expiresAt && notice.expiresAt <= nowSql) return "ended";
  if (notice.publishAt > nowSql) return "scheduled";
  return "live";
}

/**
 * Whether a published notice is meant for this user. A notice with no targets
 * (older rows) is for everyone.
 */
export function isNoticeForAudience(
  targets: readonly NoticeTarget[],
  who: NoticeAudience,
): boolean {
  if (targets.length === 0) return true;
  return targets.some((t) => {
    switch (t.type) {
      case "all":
        return true;
      case "staff":
        return who.isStaff;
      case "students":
        return who.isStudent;
      case "programme":
        return t.refId !== null && who.programmeIds.includes(t.refId);
      case "batch":
        return t.refId !== null && who.batchIds.includes(t.refId);
      case "section":
        return t.refId !== null && who.sectionIds.includes(t.refId);
      case "role":
        return t.refId !== null && who.roleIds.includes(t.refId);
      default:
        return false;
    }
  });
}

/**
 * Normalises the audience picked on the form: drops duplicates and unknown
 * types, and collapses everything to a single "all" when "all" is chosen.
 * Returns null when nothing valid was chosen.
 */
export function normaliseTargets(raw: readonly NoticeTarget[]): NoticeTarget[] | null {
  const seen = new Set<string>();
  const out: NoticeTarget[] = [];
  for (const t of raw) {
    if (!isNoticeTargetType(t.type)) continue;
    const needsRef = (REF_TARGET_TYPES as readonly string[]).includes(t.type);
    const refId = needsRef ? t.refId : null;
    if (needsRef && (refId === null || !Number.isInteger(refId) || refId <= 0)) continue;
    const key = `${t.type}:${refId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ type: t.type, refId });
  }
  if (out.some((t) => t.type === "all")) return [{ type: "all", refId: null }];
  return out.length > 0 ? out : null;
}

/** Checkbox values from the audience picker: `all`, `staff`, `students`, or `<type>:<id>`. */
export function parseTargetValues(values: readonly string[]): NoticeTarget[] {
  const out: NoticeTarget[] = [];
  for (const raw of values) {
    const [type, ref] = String(raw).trim().split(":");
    if (!isNoticeTargetType(type)) continue;
    out.push({ type, refId: ref === undefined ? null : Number(ref) });
  }
  return out;
}

/** The checkbox value for a target, the inverse of `parseTargetValues`. */
export function targetValue(t: NoticeTarget): string {
  return t.refId === null ? t.type : `${t.type}:${t.refId}`;
}

/** How the form's "Who is it for?" choice is shown: everyone, or a picked set of groups. */
export type AudienceMode = "everyone" | "groups";

export function audienceModeFor(targets: readonly NoticeTarget[]): AudienceMode {
  return targets.length === 0 || targets.some((t) => t.type === "all") ? "everyone" : "groups";
}

/**
 * Targets from the form. "everyone" ignores any ticked groups (they may still be
 * ticked while hidden); "groups" needs at least one group and never means everyone.
 */
export function targetsFromForm(mode: string, values: readonly string[]): NoticeTarget[] | null {
  if (mode !== "groups") return [{ type: "all", refId: null }];
  return normaliseTargets(parseTargetValues(values).filter((t) => t.type !== "all"));
}

/** A batch's picker label without repeating the programme its name already contains. */
export function batchOptionLabel(batchName: string, programmeName: string): string {
  return batchName.toLowerCase().includes(programmeName.toLowerCase())
    ? batchName
    : `${batchName} · ${programmeName}`;
}

/** How many of these readers a notice with these targets reaches. */
export function countAudience(
  targets: readonly NoticeTarget[],
  readers: readonly NoticeAudience[],
): number {
  let n = 0;
  for (const r of readers) if (isNoticeForAudience(targets, r)) n++;
  return n;
}

/** `notices.auto_number`: which notices get the next circular number automatically. */
export type NoticeNumbering = "circular" | "all" | "none";

export function noticeNumbering(value: unknown): NoticeNumbering {
  return value === "all" || value === "none" ? value : "circular";
}

/** Whether a notice of this kind gets a number automatically under this setting. */
export function kindGetsAutoNumber(mode: NoticeNumbering, kind: string): boolean {
  return mode === "all" || (mode === "circular" && kind === "circular");
}

/**
 * The number to save from the form. A typed number always wins (so it can be edited).
 * Clearing the box removes the number, except on a kind that is numbered automatically:
 * that keeps its current number rather than silently getting a new one.
 */
export function chooseNoticeNumber(params: {
  typed: string | null | undefined;
  previous: string | null | undefined;
  autoNumbered: boolean;
}): string | null {
  const typed = (params.typed ?? "").trim();
  if (typed) return typed;
  return params.autoNumbered ? (params.previous ?? null) : null;
}

/** Pinned first, then newest publish time, then newest id. */
export function sortNotices<T extends { annId: number; isPinned: boolean; publishAt: string | null }>(
  rows: readonly T[],
): T[] {
  return [...rows].sort(
    (a, b) =>
      Number(b.isPinned) - Number(a.isPinned) ||
      (b.publishAt ?? "").localeCompare(a.publishAt ?? "") ||
      b.annId - a.annId,
  );
}

const IST_OFFSET_MINUTES = 5 * 60 + 30;

/** `YYYY-MM-DDTHH:MM` typed in IST (a datetime-local input) → UTC SQL string. */
export function istLocalToUtcSql(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const ms = Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MINUTES * 60_000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return null;
  // Reject impossible dates such as 2026-02-31 that Date.UTC would roll over.
  const check = new Date(ms + IST_OFFSET_MINUTES * 60_000);
  if (check.getUTCDate() !== d || check.getUTCMonth() !== mo - 1) return null;
  return utcNowSql(date);
}

/** An IST calendar date `YYYY-MM-DD` → UTC SQL string for the end of that day. */
export function istDateEndToUtcSql(value: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})$/.exec(value.trim());
  if (!m) return null;
  const start = istLocalToUtcSql(`${m[1]}T23:59`);
  return start ? start.replace(/:00$/, ":59") : null;
}

/** UTC SQL string → IST parts for display and for pre-filling form inputs. */
export function utcSqlToIst(value: string | null): {
  date: string;
  time: string;
  local: string;
} | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const ist = new Date(Date.UTC(y, mo - 1, d, h, mi) + IST_OFFSET_MINUTES * 60_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}`;
  const time = `${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}`;
  return { date, time, local: `${date}T${time}` };
}

/** `dd/mm/yyyy, hh:mm` in IST. */
export function formatIstDateTime(value: string | null): string {
  const ist = utcSqlToIst(value);
  if (!ist) return "—";
  const [y, mo, d] = ist.date.split("-");
  return `${d}/${mo}/${y}, ${ist.time}`;
}

/**
 * Checks the schedule chosen on the form. `publishAt` null means draft.
 * Returns an error message or null.
 */
export function validateSchedule(params: {
  publishAt: string | null;
  expiresAt: string | null;
}): string | null {
  const { publishAt, expiresAt } = params;
  if (expiresAt && publishAt && expiresAt <= publishAt) {
    return "The end date must be after the publish time.";
  }
  return null;
}
