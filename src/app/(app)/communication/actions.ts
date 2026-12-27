"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import { announcement, announcementTarget } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isDuplicate } from "@/lib/db-errors";
import { getMaster } from "@/lib/masters";
import {
  NOTICE_PRIORITIES,
  chooseNoticeNumber,
  istDateEndToUtcSql,
  kindGetsAutoNumber,
  istLocalToUtcSql,
  normaliseTargets,
  noticeStatus,
  parseTargetValues,
  targetsFromForm,
  utcNowSql,
  validateSchedule,
} from "@/lib/notice-rules";
import {
  NOTICE_KIND_MASTER,
  allocateNoticeNumberIfDue,
  getNoticeNumberingConfig,
  markAllNoticesReadFor,
} from "@/lib/notices";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";

const MANAGE_PATH = "/communication/manage";
const MANAGE_TABS = new Set(["live", "scheduled", "draft", "ended"]);

/** Manage notices on the tab the action was taken from, so a row action doesn't jump back to "All". */
function manageReturnPath(formData: FormData): string {
  const tab = String(formData.get("returnTab") ?? "");
  return MANAGE_TABS.has(tab) ? `${MANAGE_PATH}?status=${tab}` : MANAGE_PATH;
}

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}

function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}

function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function revalidateNotices() {
  revalidatePath("/communication", "layout");
  revalidatePath("/dashboard");
}

const noticeSchema = z.object({
  annId: z.coerce.number().int().positive().optional(),
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(255),
  body: z.string().trim().max(20000).optional(),
  noticeNo: z.string().trim().max(50).optional(),
  kind: z.string().trim().min(1, "Choose a kind."),
  priority: z.enum(NOTICE_PRIORITIES),
  isPinned: z.boolean(),
  publishMode: z.enum(["draft", "now", "schedule"]),
  publishAtLocal: z.string().trim().optional(),
  expiresOn: z.string().trim().optional(),
  removeAttachment: z.boolean(),
});

/** Create or edit a notice. Saving as a draft needs `add`; publishing or editing a published notice needs `publish`. */
export async function saveNotice(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "communication.notice.add",
    "communication.notice.publish",
  ]);
  const canPublish = hasPermission(session, "communication.notice.publish");

  const rawId = String(formData.get("annId") ?? "").trim();
  const formPath = rawId ? `${MANAGE_PATH}/${rawId}` : `${MANAGE_PATH}/new`;

  const parsed = noticeSchema.safeParse({
    annId: rawId || undefined,
    title: formData.get("title") ?? "",
    body: formData.get("body") ?? "",
    noticeNo: formData.get("noticeNo") ?? "",
    kind: formData.get("kind") ?? "",
    priority: formData.get("priority") ?? "normal",
    isPinned: formData.get("isPinned") === "1",
    publishMode: formData.get("publishMode") ?? "draft",
    publishAtLocal: formData.get("publishAtLocal") ?? "",
    expiresOn: formData.get("expiresOn") ?? "",
    removeAttachment: formData.get("removeAttachment") === "1",
  });
  if (!parsed.success) err(formPath, parsed.error.issues[0]?.message ?? "Check the form.");
  const data = parsed.data;

  const targetValues = formData.getAll("target").map(String);
  const audienceMode = formData.get("audience");
  const targets =
    typeof audienceMode === "string"
      ? targetsFromForm(audienceMode, targetValues)
      : normaliseTargets(parseTargetValues(targetValues));
  if (!targets) err(formPath, "Tick at least one group, or choose “Everyone”.");

  const nowSql = utcNowSql();
  let publishAt: string | null = null;
  if (data.publishMode === "now") publishAt = nowSql;
  if (data.publishMode === "schedule") {
    publishAt = data.publishAtLocal ? istLocalToUtcSql(data.publishAtLocal) : null;
    if (!publishAt) err(formPath, "Enter a valid publish date and time.");
    if (publishAt <= nowSql) err(formPath, "A scheduled time must be in the future. Use “Publish now” instead.");
  }
  let expiresAt: string | null = null;
  if (data.expiresOn) {
    expiresAt = istDateEndToUtcSql(data.expiresOn);
    if (!expiresAt) err(formPath, "Enter a valid end date.");
    if (expiresAt <= nowSql) err(formPath, "The end date has already passed.");
  }
  const scheduleError = validateSchedule({ publishAt, expiresAt });
  if (scheduleError) err(formPath, scheduleError);
  if (publishAt && !canPublish) {
    err(formPath, "You can save drafts only. Someone with publish permission must publish it.");
  }

  let previous: typeof announcement.$inferSelect | undefined;
  let previousTargets: Array<{ type: string; refId: number | null }> = [];
  if (data.annId) {
    [previous] = await db.select().from(announcement).where(eq(announcement.annId, data.annId)).limit(1);
    if (!previous) err(MANAGE_PATH, "That notice no longer exists.");
    if (noticeStatus(previous, nowSql) !== "draft" && !canPublish) {
      err(formPath, "Only someone with publish permission can edit a published notice.");
    }
    previousTargets = (
      await db
        .select({ type: announcementTarget.targetType, refId: announcementTarget.targetRefId })
        .from(announcementTarget)
        .where(eq(announcementTarget.annId, data.annId))
    ).map((t) => ({ type: t.type, refId: t.refId ?? null }));
  }

  // An inactive kind is allowed only when the notice already uses it.
  const kinds = await getMaster(NOTICE_KIND_MASTER, { includeInactive: true });
  if (!kinds.some((k) => k.code === data.kind && (k.isActive || k.code === previous?.kind))) {
    err(formPath, "Choose a valid kind.");
  }

  let attachmentUrl = previous?.attachmentUrl ?? null;
  if (data.removeAttachment) attachmentUrl = null;
  const file = formData.get("attachment");
  if (isUploadFile(file)) {
    try {
      attachmentUrl = await saveUploadedFile({
        file,
        subdir: "notices",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      err(formPath, e instanceof Error ? e.message : "Upload failed.");
    }
  }

  const numbering = await getNoticeNumberingConfig();

  // Editing a published notice keeps its publish time unless the form changes the schedule.
  const keepPublished =
    previous && previous.publishAt && previous.publishAt <= nowSql && data.publishMode === "now";
  const values = {
    title: data.title,
    body: data.body || null,
    noticeNo: chooseNoticeNumber({
      typed: data.noticeNo,
      previous: previous?.noticeNo,
      autoNumbered: kindGetsAutoNumber(numbering.mode, data.kind),
    }),
    kind: data.kind,
    priority: data.priority,
    isPinned: data.isPinned ? 1 : 0,
    attachmentUrl,
    publishAt: keepPublished ? previous!.publishAt : publishAt,
    expiresAt,
  };

  let annId = data.annId ?? 0;
  let saveError: string | null = null;
  try {
    await withTransaction(async (tx) => {
      // A circular gets the next number as it is first published or scheduled.
      const autoNo = await allocateNoticeNumberIfDue(tx, values, numbering);
      if (autoNo) values.noticeNo = autoNo;
      if (previous) {
        await tx
          .update(announcement)
          .set({
            ...values,
            // Whoever publishes a draft becomes its publisher.
            ...(previous.publishAt === null && values.publishAt ? { publishedBy: session.userId } : {}),
          })
          .where(eq(announcement.annId, previous.annId));
        await tx.delete(announcementTarget).where(eq(announcementTarget.annId, previous.annId));
      } else {
        const [res] = await tx.insert(announcement).values({ ...values, publishedBy: session.userId });
        annId = Number(res.insertId);
      }
      await tx.insert(announcementTarget).values(
        targets.map((t) => ({ annId, targetType: t.type, targetRefId: t.refId })),
      );
      await recordAudit(
        {
          userId: session.userId,
          action: previous ? "notice.update" : "notice.create",
          entityName: "announcement",
          entityId: annId,
          oldValue: previous ? { ...previous, targets: previousTargets } : undefined,
          newValue: { ...values, targets },
        },
        tx,
      );
    });
  } catch (e) {
    saveError = isDuplicate(e) ? "That notice number is already used." : "Could not save the notice.";
    if (!isDuplicate(e)) console.error("saveNotice failed", e);
  }
  if (saveError) err(formPath, saveError);

  revalidateNotices();
  const state = values.publishAt
    ? values.publishAt > nowSql
      ? "scheduled"
      : "published"
    : "saved as a draft";
  ok(MANAGE_PATH, `Notice “${data.title}” ${state}${values.noticeNo ? ` as ${values.noticeNo}` : ""}.`);
}

async function loadForChange(annId: number) {
  const [row] = await db.select().from(announcement).where(eq(announcement.annId, annId)).limit(1);
  if (!row) err(MANAGE_PATH, "That notice no longer exists.");
  return row;
}

export async function publishNoticeNow(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["communication.notice.publish"]);
  const back = manageReturnPath(formData);
  const row = await loadForChange(Number(formData.get("annId")));
  const nowSql = utcNowSql();
  const status = noticeStatus(row, nowSql);
  if (status === "live") ok(back, "That notice is already live.");
  if (status === "ended") err(back, "That notice has ended. Edit it to set a new end date first.");
  const numbering = await getNoticeNumberingConfig();
  let noticeNo = row.noticeNo;
  await withTransaction(async (tx) => {
    const autoNo = await allocateNoticeNumberIfDue(tx, { kind: row.kind, noticeNo: row.noticeNo, publishAt: nowSql }, numbering);
    if (autoNo) noticeNo = autoNo;
    await tx
      .update(announcement)
      .set({
        publishAt: nowSql,
        ...(autoNo ? { noticeNo: autoNo } : {}),
        ...(row.publishAt === null ? { publishedBy: session.userId } : {}),
      })
      .where(eq(announcement.annId, row.annId));
    await recordAudit(
      {
        userId: session.userId,
        action: "notice.publish",
        entityName: "announcement",
        entityId: row.annId,
        oldValue: { publishAt: row.publishAt, noticeNo: row.noticeNo },
        newValue: { publishAt: nowSql, noticeNo },
      },
      tx,
    );
  });
  revalidateNotices();
  ok(back, `“${row.title}” is now live${noticeNo && noticeNo !== row.noticeNo ? ` as ${noticeNo}` : ""}.`);
}

/** Ends a notice now. It stays on record (and in the management list) as ended. */
export async function withdrawNotice(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["communication.notice.publish"]);
  const back = manageReturnPath(formData);
  const row = await loadForChange(Number(formData.get("annId")));
  const nowSql = utcNowSql();
  const status = noticeStatus(row, nowSql);
  if (status === "ended") ok(back, "That notice has already ended.");
  if (status === "draft") err(back, "A draft isn't published, so there is nothing to withdraw.");
  await db.update(announcement).set({ expiresAt: nowSql }).where(eq(announcement.annId, row.annId));
  await recordAudit({
    userId: session.userId,
    action: "notice.withdraw",
    entityName: "announcement",
    entityId: row.annId,
    oldValue: { expiresAt: row.expiresAt },
    newValue: { expiresAt: nowSql },
  });
  revalidateNotices();
  ok(back, `“${row.title}” was withdrawn.`);
}

export async function toggleNoticePin(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["communication.notice.publish"]);
  const back = manageReturnPath(formData);
  const row = await loadForChange(Number(formData.get("annId")));
  const next = row.isPinned === 1 ? 0 : 1;
  await db.update(announcement).set({ isPinned: next }).where(eq(announcement.annId, row.annId));
  await recordAudit({
    userId: session.userId,
    action: next ? "notice.pin" : "notice.unpin",
    entityName: "announcement",
    entityId: row.annId,
    oldValue: { isPinned: row.isPinned },
    newValue: { isPinned: next },
  });
  revalidateNotices();
  ok(back, next ? `“${row.title}” is pinned.` : `“${row.title}” is unpinned.`);
}

export async function markAllNoticesRead(): Promise<void> {
  const session = await requireAuth();
  await markAllNoticesReadFor(session.userId);
  revalidateNotices();
  ok("/communication", "All notices marked as read.");
}
