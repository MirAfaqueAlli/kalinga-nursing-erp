import { eq } from "drizzle-orm";

import { db } from "@/db";
import { student } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { getReceiptPrintData } from "@/lib/billing";
import { loadLetterheadLogo } from "@/lib/letterhead";
import { receiptPdf } from "@/lib/receipt-pdf";
import { RECEIPTS_VIEW } from "@/lib/receipts";

export const dynamic = "force-dynamic";

/** The receipt to keep or send. The original is only the first print at the office, so this says "Copy". */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSessionUser();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const office = hasAnyPermission(session, RECEIPTS_VIEW);
  if (!office && !hasPermission(session, "student.self.view")) return new Response("Forbidden", { status: 403 });

  const receiptId = Number((await params).id);
  const data = Number.isSafeInteger(receiptId) && receiptId > 0 ? await getReceiptPrintData(receiptId) : null;
  if (!data) return new Response("Receipt not found", { status: 404 });
  if (!office) {
    const [own] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, session.userId)).limit(1);
    if (own?.studentId !== data.student.studentId) return new Response("Forbidden", { status: 403 });
  }

  const pdf = receiptPdf(data, await loadLetterheadLogo(data.institution.logoUrl), office ? "COPY" : "STUDENT'S COPY");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="receipt-${data.receiptNo.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
