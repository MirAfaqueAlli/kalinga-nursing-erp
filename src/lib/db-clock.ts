import { sql } from "drizzle-orm";

import { db } from "@/db";

let dbOffsetCache: number | null = null;

/** How many minutes the database clock is ahead of UTC (330 on a server set to IST). */
export async function dbClockOffsetMinutes(): Promise<number> {
  if (dbOffsetCache != null) return dbOffsetCache;
  const [rows] = (await db.execute(
    sql`SELECT TIMESTAMPDIFF(MINUTE, UTC_TIMESTAMP(), NOW()) AS m`,
  )) as unknown as [Array<{ m: number | string }>];
  const m = Math.round(Number(rows?.[0]?.m ?? 0) / 15) * 15;
  dbOffsetCache = Number.isFinite(m) ? m : 0;
  return dbOffsetCache;
}
