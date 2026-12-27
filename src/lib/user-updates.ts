/**
 * Personal updates: one-off messages for one person in the top-bar bell
 * (results, receipts, leave decisions…), kept
 * until read. Stored in `user_update` (migration 56). Until that migration is
 * applied, sending does nothing and the bell simply shows no updates.
 *
 * Live to-dos (counts of waiting work) are not stored; see notification-center.
 */
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/db";
import { userUpdate } from "@/db/schema";
import { isPendingMigration } from "@/lib/db-errors";

type Runner = Pick<typeof db, "select" | "insert" | "update">;

export type UpdateInput = {
  /** What happened, e.g. "leave.approved"; picks the bell icon. */
  kind: string;
  title: string;
  body?: string | null;
  /** In-app path the update opens. */
  link?: string | null;
};

export type BellUpdate = {
  updateId: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  /** UTC ("YYYY-MM-DD HH:MM:SS"). */
  createdAt: string;
  read: boolean;
};

function nowUtcSql(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function clip(value: string | null | undefined, max: number): string | null {
  const v = (value ?? "").trim();
  return v ? v.slice(0, max) : null;
}

/**
 * Send one update to each person (duplicates and empty ids dropped). Returns
 * false when the table isn't there yet (migration 56 pending): the caller's
 * own work has already been saved and should not fail because of this.
 */
export async function sendUpdate(
  userIds: Array<number | null | undefined>,
  update: UpdateInput,
  runner: Runner = db,
): Promise<boolean> {
  const ids = [...new Set(userIds.filter((id): id is number => Number.isInteger(id) && (id as number) > 0))];
  if (ids.length === 0) return true;
  const title = clip(update.title, 200) ?? "Update";
  try {
    await runner.insert(userUpdate).values(
      ids.map((userId) => ({
        userId,
        kind: update.kind.slice(0, 40),
        title,
        body: clip(update.body, 500),
        link: clip(update.link, 255),
        createdAt: nowUtcSql(),
      })),
    );
    return true;
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

/**
 * Like `sendUpdate`, for news that may come many times in a row ("your
 * timetable changed"): who hasn't read the same one yet keeps that one, moved
 * to the top, instead of getting another.
 */
export async function sendUpdateOnce(userIds: Array<number | null | undefined>, update: UpdateInput): Promise<boolean> {
  const ids = [...new Set(userIds.filter((id): id is number => Number.isInteger(id) && (id as number) > 0))];
  if (ids.length === 0) return true;
  try {
    const body = clip(update.body, 500);
    const link = clip(update.link, 255);
    const waiting = await db
      .select({ updateId: userUpdate.updateId, userId: userUpdate.userId })
      .from(userUpdate)
      .where(
        and(
          inArray(userUpdate.userId, ids),
          eq(userUpdate.kind, update.kind.slice(0, 40)),
          body === null ? isNull(userUpdate.body) : eq(userUpdate.body, body),
          link === null ? isNull(userUpdate.link) : eq(userUpdate.link, link),
          isNull(userUpdate.readAt),
        ),
      );
    if (waiting.length > 0) {
      await db
        .update(userUpdate)
        .set({ createdAt: nowUtcSql() })
        .where(inArray(userUpdate.updateId, waiting.map((x) => x.updateId)));
    }
    const has = new Set(waiting.map((x) => x.userId));
    return sendUpdate(ids.filter((id) => !has.has(id)), update);
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

/** The person's latest updates (newest first) and how many are unread. */
export async function listMyUpdates(
  userId: number,
  limit = 10,
): Promise<{ updates: BellUpdate[]; unread: number }> {
  try {
    const [rows, [unread]] = await Promise.all([
      db
        .select({
          updateId: userUpdate.updateId,
          kind: userUpdate.kind,
          title: userUpdate.title,
          body: userUpdate.body,
          link: userUpdate.link,
          createdAt: userUpdate.createdAt,
          readAt: userUpdate.readAt,
        })
        .from(userUpdate)
        .where(eq(userUpdate.userId, userId))
        .orderBy(desc(userUpdate.createdAt), desc(userUpdate.updateId))
        .limit(limit),
      db
        .select({ n: count() })
        .from(userUpdate)
        .where(and(eq(userUpdate.userId, userId), isNull(userUpdate.readAt))),
    ]);
    return {
      updates: rows.map(({ readAt, ...r }) => ({ ...r, read: readAt !== null })),
      unread: Number(unread?.n ?? 0),
    };
  } catch (e) {
    if (isPendingMigration(e)) return { updates: [], unread: 0 };
    throw e;
  }
}

/** Mark some of the person's own updates read (others' ids are ignored). */
export async function markUpdatesRead(userId: number, updateIds: number[]): Promise<void> {
  const ids = updateIds.filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return;
  try {
    await db
      .update(userUpdate)
      .set({ readAt: nowUtcSql() })
      .where(and(eq(userUpdate.userId, userId), inArray(userUpdate.updateId, ids), isNull(userUpdate.readAt)));
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
}

/** Mark all of the person's updates read. */
export async function markAllUpdatesRead(userId: number): Promise<void> {
  try {
    await db
      .update(userUpdate)
      .set({ readAt: nowUtcSql() })
      .where(and(eq(userUpdate.userId, userId), isNull(userUpdate.readAt)));
  } catch (e) {
    if (!isPendingMigration(e)) throw e;
  }
}
