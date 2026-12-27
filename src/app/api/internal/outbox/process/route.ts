import { timingSafeEqual } from "node:crypto";

import { requireApiPermission } from "@/lib/auth";
import { env } from "@/lib/env";
import { processOutbox } from "@/lib/messaging/outbox";

export const dynamic = "force-dynamic";

function verifyCronSecret(provided: string | null): boolean {
  const expected = env.OUTBOX_CRON_SECRET;
  if (!expected || !provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  const cronHeader = request.headers.get("x-cron-secret");
  if (!verifyCronSecret(cronHeader)) {
    const auth = await requireApiPermission("core.outbox.manage");
    if (!auth.ok) return auth.response;
  }

  let limit = 25;
  try {
    const body = (await request.json()) as { limit?: unknown };
    if (typeof body?.limit === "number" && body.limit > 0 && body.limit <= 200) {
      limit = Math.floor(body.limit);
    }
  } catch {
    // empty body is valid
  }

  const summary = await processOutbox({ limit });
  return Response.json({ status: "ok", ...summary });
}
