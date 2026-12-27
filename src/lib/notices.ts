import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  announcement,
  announcementTarget,
  batch,
  billingSequence,
  enrollment,
  notification,
  programme,
  role,
  section,
  staff,
  student,
  userAccount,
  userRole,
} from "@/db/schema";
import { formatReceiptNumber } from "@/lib/billing-math";
import { getBatchStates } from "@/lib/batch-states";
import { isOpenBatch } from "@/lib/batch-rules";
import { getMaster } from "@/lib/masters";
import { getSetting } from "@/lib/settings";
import { getCurrentAcademicYear } from "@/lib/structure";
import {
  countAudience,
  kindGetsAutoNumber,
  noticeNumbering,
  type NoticeNumbering,
  isNoticeForAudience,
  isNoticeTargetType,
  noticeStatus,
  sortNotices,
  utcNowSql,
  type NoticeAudience,
  type NoticeStatus,
  type NoticeTarget,
} from "@/lib/notice-rules";

/** Master type holding notice kinds (circular, exam, holiday, …). */
export const NOTICE_KIND_MASTER = "notice_kind";
/** `notification.channel` for an in-app read receipt. */
export const IN_APP_CHANNEL = "in_app";
/** How many recent live notices are considered for a user's list and unread count. */
const RECENT_LIMIT = 300;

export type NoticeDTO = {
  annId: number;
  noticeNo: string | null;
  kind: string;
  kindLabel: string;
  title: string;
  body: string | null;
  priority: string;
  isPinned: boolean;
  attachmentUrl: string | null;
  publishAt: string | null;
  expiresAt: string | null;
  publishedBy: number;
  publishedByName: string | null;
  targets: NoticeTarget[];
  status: NoticeStatus;
};

export type UserNoticeDTO = NoticeDTO & { readAt: string | null };

const noticeColumns = {
  annId: announcement.annId,
  noticeNo: announcement.noticeNo,
  kind: announcement.kind,
  title: announcement.title,
  body: announcement.body,
  priority: announcement.priority,
  isPinned: announcement.isPinned,
  attachmentUrl: announcement.attachmentUrl,
  publishAt: announcement.publishAt,
  expiresAt: announcement.expiresAt,
  publishedBy: announcement.publishedBy,
  publishedByName: userAccount.username,
};

type NoticeRow = {
  annId: number;
  noticeNo: string | null;
  kind: string;
  title: string;
  body: string | null;
  priority: string | null;
  isPinned: number;
  attachmentUrl: string | null;
  publishAt: string | null;
  expiresAt: string | null;
  publishedBy: number;
  publishedByName: string | null;
};

async function kindLabels(): Promise<Map<string, string>> {
  const kinds = await getMaster(NOTICE_KIND_MASTER, { includeInactive: true });
  return new Map(kinds.map((k) => [k.code, k.label]));
}

async function targetsFor(annIds: number[]): Promise<Map<number, NoticeTarget[]>> {
  const map = new Map<number, NoticeTarget[]>();
  if (annIds.length === 0) return map;
  const rows = await db
    .select({
      annId: announcementTarget.annId,
      type: announcementTarget.targetType,
      refId: announcementTarget.targetRefId,
    })
    .from(announcementTarget)
    .where(inArray(announcementTarget.annId, annIds));
  for (const r of rows) {
    if (!isNoticeTargetType(r.type)) continue;
    const list = map.get(r.annId) ?? [];
    list.push({ type: r.type, refId: r.refId ?? null });
    map.set(r.annId, list);
  }
  return map;
}

function toDTO(
  row: NoticeRow,
  targets: NoticeTarget[],
  labels: Map<string, string>,
  nowSql: string,
): NoticeDTO {
  return {
    ...row,
    kindLabel: labels.get(row.kind) ?? row.kind,
    priority: row.priority ?? "normal",
    isPinned: row.isPinned === 1,
    targets,
    status: noticeStatus(row, nowSql),
  };
}

/** The signed-in user's roles, staff/student status and current class, for matching targets. */
export async function getNoticeAudience(userId: number): Promise<NoticeAudience> {
  const [roleRows, staffRows, classRows] = await Promise.all([
    db
      .select({ roleId: userRole.roleId })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.roleId))
      .where(and(eq(userRole.userId, userId), eq(role.isActive, 1))),
    db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, userId)).limit(1),
    db
      .select({
        studentId: student.studentId,
        batchId: enrollment.batchId,
        sectionId: enrollment.sectionId,
        programmeId: batch.programmeId,
        enrollmentStatus: enrollment.status,
      })
      .from(student)
      .leftJoin(enrollment, eq(enrollment.studentId, student.studentId))
      .leftJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(eq(student.userId, userId)),
  ]);

  const active = classRows.filter((r) => r.enrollmentStatus === "active");
  const ids = (values: Array<number | null>) =>
    [...new Set(values.filter((v): v is number => v !== null))];
  return {
    isStaff: staffRows.length > 0,
    isStudent: classRows.length > 0,
    roleIds: ids(roleRows.map((r) => r.roleId)),
    programmeIds: ids(active.map((r) => r.programmeId)),
    batchIds: ids(active.map((r) => r.batchId)),
    sectionIds: ids(active.map((r) => r.sectionId)),
  };
}

/** Live notices meant for this user, pinned first, with their read time. */
export async function listNoticesForUser(
  userId: number,
  options: { kind?: string } = {},
): Promise<UserNoticeDTO[]> {
  const nowSql = utcNowSql();
  const [audience, rows, labels] = await Promise.all([
    getNoticeAudience(userId),
    db
      .select(noticeColumns)
      .from(announcement)
      .leftJoin(userAccount, eq(announcement.publishedBy, userAccount.userId))
      .where(
        and(
          isNotNull(announcement.publishAt),
          lte(announcement.publishAt, nowSql),
          sql`(${announcement.expiresAt} IS NULL OR ${announcement.expiresAt} > ${nowSql})`,
          options.kind ? eq(announcement.kind, options.kind) : undefined,
        ),
      )
      .orderBy(desc(announcement.publishAt))
      .limit(RECENT_LIMIT),
    kindLabels(),
  ]);

  const targets = await targetsFor(rows.map((r) => r.annId));
  const visible = rows.filter((r) => isNoticeForAudience(targets.get(r.annId) ?? [], audience));
  const reads = await readTimes(userId, visible.map((r) => r.annId));

  return sortNotices(
    visible.map((r) => ({
      ...toDTO(r, targets.get(r.annId) ?? [], labels, nowSql),
      readAt: reads.get(r.annId) ?? null,
    })),
  );
}

async function readTimes(userId: number, annIds: number[]): Promise<Map<number, string>> {
  const map = new Map<number, string>();
  if (annIds.length === 0) return map;
  const rows = await db
    .select({ annId: notification.annId, readAt: notification.readAt })
    .from(notification)
    .where(
      and(
        eq(notification.userId, userId),
        eq(notification.channel, IN_APP_CHANNEL),
        inArray(notification.annId, annIds),
        isNotNull(notification.readAt),
      ),
    );
  for (const r of rows) {
    if (r.annId !== null && r.readAt) map.set(r.annId, r.readAt);
  }
  return map;
}

export async function countUnreadNotices(userId: number): Promise<number> {
  const notices = await listNoticesForUser(userId);
  return notices.filter((n) => !n.readAt).length;
}

/**
 * One notice for a reader. Returns null unless it is live and meant for them,
 * or `canManage` is set (managers may open any notice, including drafts).
 */
export async function getNoticeForUser(
  annId: number,
  userId: number,
  canManage: boolean,
): Promise<UserNoticeDTO | null> {
  const nowSql = utcNowSql();
  const [rows, labels] = await Promise.all([
    db
      .select(noticeColumns)
      .from(announcement)
      .leftJoin(userAccount, eq(announcement.publishedBy, userAccount.userId))
      .where(eq(announcement.annId, annId))
      .limit(1),
    kindLabels(),
  ]);
  const row = rows[0];
  if (!row) return null;
  const targets = (await targetsFor([annId])).get(annId) ?? [];
  const dto = toDTO(row, targets, labels, nowSql);

  if (!canManage) {
    if (dto.status !== "live") return null;
    if (!isNoticeForAudience(targets, await getNoticeAudience(userId))) return null;
  }
  const reads = await readTimes(userId, [annId]);
  return { ...dto, readAt: reads.get(annId) ?? null };
}

/** Records that the user has read a notice (once). */
export async function markNoticeRead(userId: number, annId: number): Promise<void> {
  const existing = await db
    .select({ notifId: notification.notifId, readAt: notification.readAt })
    .from(notification)
    .where(
      and(
        eq(notification.userId, userId),
        eq(notification.annId, annId),
        eq(notification.channel, IN_APP_CHANNEL),
      ),
    )
    .limit(1);
  const nowSql = utcNowSql();
  if (existing.length === 0) {
    await db.insert(notification).values({
      userId,
      annId,
      channel: IN_APP_CHANNEL,
      sentAt: nowSql,
      readAt: nowSql,
    });
  } else if (!existing[0].readAt) {
    await db
      .update(notification)
      .set({ readAt: nowSql })
      .where(eq(notification.notifId, existing[0].notifId));
  }
}

/** Marks every notice the user can see as read. */
export async function markAllNoticesReadFor(userId: number): Promise<void> {
  const notices = await listNoticesForUser(userId);
  for (const n of notices) {
    if (!n.readAt) await markNoticeRead(userId, n.annId);
  }
}

/**
 * Who every active login is, for counting how many people a notice reaches.
 * Same rules as `getNoticeAudience`, loaded in bulk.
 */
export async function getAllNoticeAudiences(): Promise<NoticeAudience[]> {
  const [users, roleRows, staffRows, classRows] = await Promise.all([
    db.select({ userId: userAccount.userId }).from(userAccount).where(eq(userAccount.status, "active")),
    db
      .select({ userId: userRole.userId, roleId: userRole.roleId })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.roleId))
      .where(eq(role.isActive, 1)),
    db.select({ userId: staff.userId }).from(staff).where(isNotNull(staff.userId)),
    db
      .select({
        userId: student.userId,
        batchId: enrollment.batchId,
        sectionId: enrollment.sectionId,
        programmeId: batch.programmeId,
        enrollmentStatus: enrollment.status,
      })
      .from(student)
      .leftJoin(enrollment, eq(enrollment.studentId, student.studentId))
      .leftJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(isNotNull(student.userId)),
  ]);

  const byUser = new Map<
    number,
    { isStaff: boolean; isStudent: boolean; roleIds: Set<number>; programmeIds: Set<number>; batchIds: Set<number>; sectionIds: Set<number> }
  >();
  for (const u of users) {
    byUser.set(u.userId, {
      isStaff: false,
      isStudent: false,
      roleIds: new Set(),
      programmeIds: new Set(),
      batchIds: new Set(),
      sectionIds: new Set(),
    });
  }
  for (const r of roleRows) byUser.get(r.userId)?.roleIds.add(r.roleId);
  for (const r of staffRows) {
    const u = r.userId === null ? undefined : byUser.get(r.userId);
    if (u) u.isStaff = true;
  }
  for (const r of classRows) {
    const u = r.userId === null ? undefined : byUser.get(r.userId);
    if (!u) continue;
    u.isStudent = true;
    if (r.enrollmentStatus !== "active") continue;
    if (r.programmeId !== null) u.programmeIds.add(r.programmeId);
    if (r.batchId !== null) u.batchIds.add(r.batchId);
    if (r.sectionId !== null) u.sectionIds.add(r.sectionId);
  }
  return [...byUser.values()].map((u) => ({
    isStaff: u.isStaff,
    isStudent: u.isStudent,
    roleIds: [...u.roleIds],
    programmeIds: [...u.programmeIds],
    batchIds: [...u.batchIds],
    sectionIds: [...u.sectionIds],
  }));
}

/** `audienceCount`: active logins the notice is meant for; `readCount`: how many have opened it. */
export type ManagedNoticeDTO = NoticeDTO & { readCount: number; audienceCount: number };

/** Every notice, newest first, for the management page. */
export async function listNoticesForManage(
  filters: { status?: NoticeStatus; kind?: string } = {},
): Promise<ManagedNoticeDTO[]> {
  const nowSql = utcNowSql();
  const [rows, labels] = await Promise.all([
    db
      .select(noticeColumns)
      .from(announcement)
      .leftJoin(userAccount, eq(announcement.publishedBy, userAccount.userId))
      .where(filters.kind ? eq(announcement.kind, filters.kind) : undefined)
      .orderBy(desc(announcement.annId))
      .limit(500),
    kindLabels(),
  ]);
  const ids = rows.map((r) => r.annId);
  const [targets, readers, readRows] = await Promise.all([
    targetsFor(ids),
    getAllNoticeAudiences(),
    ids.length
      ? db
          .select({ annId: notification.annId, n: sql<number>`COUNT(DISTINCT ${notification.userId})` })
          .from(notification)
          .where(
            and(
              inArray(notification.annId, ids),
              eq(notification.channel, IN_APP_CHANNEL),
              isNotNull(notification.readAt),
            ),
          )
          .groupBy(notification.annId)
      : Promise.resolve([]),
  ]);
  const readCounts = new Map(readRows.map((r) => [r.annId, Number(r.n)]));

  return rows
    .map((r) => {
      const t = targets.get(r.annId) ?? [];
      return {
        ...toDTO(r, t, labels, nowSql),
        readCount: readCounts.get(r.annId) ?? 0,
        audienceCount: countAudience(t, readers),
      };
    })
    .filter((n) => !filters.status || n.status === filters.status);
}

export type NoticeTargetOptions = {
  programmes: Array<{ id: number; name: string }>;
  /** `closed`: passed out or switched off. Known by name in old notices, not offered for new ones. */
  batches: Array<{ id: number; name: string; programmeName: string; closed: boolean }>;
  sections: Array<{ id: number; name: string; batchName: string; closed: boolean }>;
  roles: Array<{ id: number; name: string }>;
};

/** Choices for the audience picker, and the names behind the audience of earlier notices. */
export async function getNoticeTargetOptions(): Promise<NoticeTargetOptions> {
  const [programmes, batches, sections, roles, states] = await Promise.all([
    db
      .select({ id: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select({ id: batch.batchId, name: batch.name, programmeName: programme.name })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .orderBy(asc(programme.name), desc(batch.startYear)),
    db
      .select({
        id: section.sectionId,
        name: section.name,
        batchName: batch.name,
        batchId: section.batchId,
        isActive: section.isActive,
      })
      .from(section)
      .innerJoin(batch, eq(section.batchId, batch.batchId))
      .orderBy(asc(batch.name), asc(section.name)),
    db
      .select({ id: role.roleId, name: role.name })
      .from(role)
      .where(eq(role.isActive, 1))
      .orderBy(asc(role.name)),
    getBatchStates(),
  ]);
  const closed = (batchId: number) => !isOpenBatch(states.get(batchId)?.state);
  return {
    programmes,
    batches: batches.map((b) => ({ ...b, closed: closed(b.id) })),
    sections: sections.map(({ batchId, isActive, ...s }) => ({ ...s, closed: isActive !== 1 || closed(batchId) })),
    roles,
  };
}

/** Plain-language audience, e.g. "All students · GNM 2025 batch". */
export function describeTargets(targets: readonly NoticeTarget[], options: NoticeTargetOptions): string {
  if (targets.length === 0 || targets.some((t) => t.type === "all")) return "Everyone";
  const name = (list: Array<{ id: number; name: string }>, id: number | null, what: string) =>
    list.find((x) => x.id === id)?.name ?? `${what} #${id}`;
  return targets
    .map((t) => {
      switch (t.type) {
        case "staff":
          return "All staff";
        case "students":
          return "All students";
        case "programme":
          return `${name(options.programmes, t.refId, "Programme")} students`;
        case "batch":
          return `${name(options.batches, t.refId, "Batch")} batch`;
        case "section": {
          const sec = options.sections.find((s) => s.id === t.refId);
          return sec ? `${sec.batchName} · Section ${sec.name}` : `Section #${t.refId}`;
        }
        case "role":
          return `${name(options.roles, t.refId, "Role")} role`;
        default:
          return t.type;
      }
    })
    .join(" · ");
}

// ---- Circular numbers ----------------------------------------------------------

const DEFAULT_NOTICE_NO_PATTERN = "CIR/{AY}/{SEQ3}";

export type NoticeNumberingConfig = {
  mode: NoticeNumbering;
  pattern: string;
  ayId: number | null;
  ayLabel: string;
};

export async function getNoticeNumberingConfig(): Promise<NoticeNumberingConfig> {
  const [mode, pattern, ay] = await Promise.all([
    getSetting<string>("notices.auto_number", "circular"),
    getSetting<string>("numbering.notice_no_pattern", DEFAULT_NOTICE_NO_PATTERN),
    getCurrentAcademicYear(),
  ]);
  return {
    mode: noticeNumbering(mode),
    pattern: String(pattern || DEFAULT_NOTICE_NO_PATTERN),
    ayId: ay?.ayId ?? null,
    ayLabel: ay?.label ?? String(new Date().getUTCFullYear()),
  };
}

/** The count restarts each academic year; it lives in the shared sequence table. */
function noticeSeqKey(config: NoticeNumberingConfig): string {
  return `notice_no:${config.ayId ?? "none"}`;
}

function formatNoticeNumber(config: NoticeNumberingConfig, seq: number): string {
  const year = Number(config.ayLabel.match(/\d{4}/)?.[0] ?? new Date().getUTCFullYear());
  return formatReceiptNumber(config.pattern, { ayLabel: config.ayLabel, seq, year });
}

/** What the next circular number will be, for the form's hint. Nothing is reserved. */
export async function previewNextNoticeNumber(config: NoticeNumberingConfig): Promise<string | null> {
  if (config.mode === "none") return null;
  const [row] = await db
    .select({ lastSeq: billingSequence.lastSeq })
    .from(billingSequence)
    .where(eq(billingSequence.seqKey, noticeSeqKey(config)))
    .limit(1);
  return formatNoticeNumber(config, (row?.lastSeq ?? 0) + 1);
}

/**
 * The number a notice should get as it is first published or scheduled: null when
 * it already has one, isn't published, or its kind isn't numbered. Allocated inside
 * the caller's transaction (the sequence row is locked), skipping numbers typed by hand.
 */
export async function allocateNoticeNumberIfDue(
  tx: Tx,
  notice: { kind: string; noticeNo: string | null; publishAt: string | null },
  config: NoticeNumberingConfig,
): Promise<string | null> {
  if (notice.noticeNo || !notice.publishAt || !kindGetsAutoNumber(config.mode, notice.kind)) return null;
  const seqKey = noticeSeqKey(config);
  await tx.execute(
    sql`INSERT IGNORE INTO billing_sequence (seq_key, ay_id, last_seq) VALUES (${seqKey}, ${config.ayId}, 0)`,
  );
  const locked = await tx.execute(sql`SELECT last_seq FROM billing_sequence WHERE seq_key = ${seqKey} FOR UPDATE`);
  let seq = Number((locked[0] as unknown as Array<{ last_seq: number }>)[0]?.last_seq ?? 0);
  let candidate: string;
  for (;;) {
    candidate = formatNoticeNumber(config, ++seq);
    const taken = await tx
      .select({ annId: announcement.annId })
      .from(announcement)
      .where(eq(announcement.noticeNo, candidate))
      .limit(1);
    if (taken.length === 0) break;
  }
  await tx.update(billingSequence).set({ lastSeq: seq }).where(eq(billingSequence.seqKey, seqKey));
  return candidate;
}
