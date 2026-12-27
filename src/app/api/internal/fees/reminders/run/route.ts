import { timingSafeEqual } from "node:crypto";

import { requireApiPermission } from "@/lib/auth";
import { env } from "@/lib/env";
import { runDailyReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

function verifyCronSecret(provided: string | null): boolean {
  const expected = env.OUTBOX_CRON_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  let actorUserId: number | null = null;
  const cronHeader = request.headers.get("x-cron-secret");

  if (!verifyCronSecret(cronHeader)) {
    const auth = await requireApiPermission("fees.reminder.send");
    if (!auth.ok) return auth.response;
    actorUserId = auth.user.userId;
  }

  // Always for today, and only once a day; the ERP also does it by itself every morning.
  const result = await runDailyReminders({ actorUserId });
  return Response.json({ status: "ok", ...result });
}
