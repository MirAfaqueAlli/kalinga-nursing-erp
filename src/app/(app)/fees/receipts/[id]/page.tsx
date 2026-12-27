import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";

import { ReceiptView } from "@/components/fees/receipt-view";
import { db } from "@/db";
import { student } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { getReceiptPrintData } from "@/lib/billing";
import { todayCollegeIso } from "@/lib/fees";
import { receiptRights, RECEIPTS_PATH, RECEIPTS_VIEW } from "@/lib/receipts";

export const dynamic = "force-dynamic";

/** One receipt as it is printed; the office can also cancel it here. */
export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp, session] = await Promise.all([params, searchParams, requireAnyPermission([...RECEIPTS_VIEW, "student.self.view"])]);
  const receiptId = Number(id);
  if (!Number.isSafeInteger(receiptId) || receiptId <= 0) notFound();
  const receipt = await getReceiptPrintData(receiptId);
  if (!receipt) notFound();

  const office = hasAnyPermission(session, RECEIPTS_VIEW);
  if (!office) {
    const [own] = await db.select({ studentId: student.studentId }).from(student).where(eq(student.userId, session.userId)).limit(1);
    if (own?.studentId !== receipt.student.studentId) redirect("/403");
  }
  const collects = hasPermission(session, "fees.payment.collect");
  const rights = office
    ? await receiptRights(receipt, { userId: session.userId, collects, approves: hasPermission(session, "fees.refund.approve") })
    : { cancel: false, chequeBack: false, why: null };

  return (
    <ReceiptView
      receipt={receipt}
      office={office}
      backHref={office ? RECEIPTS_PATH : "/fees/my"}
      nextHref={collects && sp.autoprint === "1" ? "/fees/counter" : null}
      autoPrint={office && sp.autoprint === "1"}
      notice={typeof sp.notice === "string" ? sp.notice : undefined}
      rights={rights}
      today={todayCollegeIso()}
    />
  );
}
