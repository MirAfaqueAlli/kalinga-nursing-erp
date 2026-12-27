import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getFormHeader, getFormResults } from "@/lib/feedback";
import { isFinished, resultSheet } from "@/lib/feedback-rules";
import { getCollegeName } from "@/lib/receipts";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The results of a closed form as an Excel file. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, "feedback.result.view")) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const form = /^\d{1,9}$/.test(id) ? await getFormHeader(Number(id)) : null;
  if (!form || !isFinished(form.phase)) return new Response("Not found", { status: 404 });
  const [college, { blocks, questions }] = await Promise.all([getCollegeName(), getFormResults(form)]);
  const file = writeXlsx(resultSheet({ college, title: form.title, about: form.formType, audience: `${form.batchName ?? "All students"}, ${form.ayLabel}`, blocks, questions }));
  await recordAudit({ userId: user.userId, action: "feedback.result.export", entityName: "feedback_form", entityId: form.formId });
  return new Response(new Uint8Array(file), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="feedback-${form.formId}.xlsx"`, "Cache-Control": "no-store" },
  });
}
