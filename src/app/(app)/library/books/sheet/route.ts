import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { registerSheet } from "@/lib/library-book-rules";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The empty accession register, to fill in with Excel. */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasPermission(user, "library.catalog.manage")) return new Response("Forbidden", { status: 403 });
  return new Response(new Uint8Array(writeXlsx(registerSheet([]))), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": 'attachment; filename="library-books.xlsx"', "Cache-Control": "no-store" },
  });
}
