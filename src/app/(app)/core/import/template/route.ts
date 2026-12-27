import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { columnsFor } from "@/lib/import/import-rules";
import { toCsvLine } from "@/lib/import/spreadsheet";

export const dynamic = "force-dynamic";

/**
 * A blank CSV with the right column headers. It opens in Excel; save it as
 * .xlsx or CSV after filling it in.
 */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, "core.import.manage")) return new Response("Forbidden", { status: 403 });

  const kind = new URL(request.url).searchParams.get("kind") === "staff" ? "staff" : "students";
  const header = toCsvLine(columnsFor(kind).map((c) => c.header));
  // BOM so Excel reads the file as UTF-8.
  const body = `\uFEFF${header}\r\n`;

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${kind}-import-template.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
