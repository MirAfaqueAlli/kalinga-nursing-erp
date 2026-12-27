"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import { isIsoDate } from "@/lib/clinical-rules";
import { formatInrAmount, toPaise } from "@/lib/fee-calc";
import { SettlementError, recordSettlement } from "@/lib/settlements";

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

function rupeesToPaise(raw: string): number | null {
  const v = raw.replace(/[,₹\s]/g, "");
  if (v === "") return 0;
  return /^\d+(\.\d{1,2})?$/.test(v) ? toPaise(Number(v)) : null;
}

export async function recordSettlementAction(formData: FormData): Promise<void> {
  const user = await requirePermission("fees.settlement.manage");
  const back = (kind: "error" | "notice", message: string, id?: number): never =>
    redirect(`/fees/settlements?${new URLSearchParams({ [kind]: message, ...(id ? { id: String(id) } : {}) }).toString()}`);

  const settledOn = text(formData, "settledOn");
  if (!isIsoDate(settledOn)) return back("error", "Enter the settlement date.");
  const net = rupeesToPaise(text(formData, "netAmount"));
  if (net === null || net <= 0) return back("error", "Enter the amount credited to the bank in rupees.");

  let res: Awaited<ReturnType<typeof recordSettlement>>;
  try {
    res = await recordSettlement({
      gatewayName: text(formData, "gatewayName"),
      settlementRef: text(formData, "settlementRef"),
      settledOn,
      netPaise: net,
      csvText: text(formData, "lines"),
      note: text(formData, "note") || null,
      actorUserId: user.userId,
    });
  } catch (e) {
    if (e instanceof SettlementError) return back("error", e.message);
    throw e;
  }
  revalidatePath("/fees/settlements");
  revalidatePath("/fees");
  back(
    "notice",
    res.reconciled
      ? `Settlement reconciled: all ${res.lines} lines matched and the bank credit ties out.`
      : `Settlement saved with exceptions: ${res.matched} of ${res.lines} lines matched` +
          (res.differencePaise !== 0 ? `, bank credit differs by ${formatInrAmount(res.differencePaise / 100)}` : "") +
          ".",
    res.settlementId,
  );
}
