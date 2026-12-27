import { timingSafeEqual } from "node:crypto";

import { requireApiPermission } from "@/lib/auth";
import { runDailyLateFees } from "@/lib/billing";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

function verifyCronSecret(provided: string | null): boolean {
  const expected = env.OUTBOX_CRON_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daily late-fee job over HTTP: `x-cron-secret` header, or a signed-in `fees.late_rule.edit` user. */
export async function POST(request: Request) {
  let actorUserId: number | null = null;
  if (!verifyCronSecret(request.headers.get("x-cron-secret"))) {
    const auth = await requireApiPermission("fees.late_rule.edit");
    if (!auth.ok) return auth.response;
    actorUserId = auth.user.userId;
  }

  let asOfDateIso: string | undefined;
  try {
    const body = (await request.json()) as { asOfDate?: unknown };
    if (typeof body?.asOfDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.asOfDate)) {
      asOfDateIso = body.asOfDate;
    }
  } catch {
    // empty body uses today's date
  }

  const summary = await runDailyLateFees({ asOfDateIso, actorUserId });
  return Response.json({ status: "ok", ...summary });
}
