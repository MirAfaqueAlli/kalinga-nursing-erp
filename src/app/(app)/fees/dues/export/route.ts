import { asc } from "drizzle-orm";

import { db } from "@/db";
import { institution } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { DUES_VIEW, loadDues } from "@/lib/dues";
import { duesSheet, filterDues, readDuesFilter } from "@/lib/dues-rules";
import { todayCollegeIso } from "@/lib/fees";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The open list of who has to pay, as an Excel file. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, DUES_VIEW)) return new Response("Forbidden", { status: 403 });
  const today = todayCollegeIso();
  const [all, [college]] = await Promise.all([
    loadDues(today),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);
  const filter = readDuesFilter(Object.fromEntries(new URL(request.url).searchParams), all);
  const list = filterDues(all, filter, today);
  const file = writeXlsx(duesSheet({ college: college?.name ?? "", today, list }));
  await recordAudit({ userId: user.userId, action: "fees.dues.export", entityName: "student", entityId: today, newValue: { ...filter, students: list.length } });
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_TYPE,
      "Content-Disposition": `attachment; filename="dues-${today}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
