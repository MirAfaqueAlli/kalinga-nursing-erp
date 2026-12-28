import { recordAudit } from "@/lib/audit";
import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { todayKolkataIso } from "@/lib/leave-rules";
import { readRegisterFilter, registerLines, registerSheet } from "@/lib/library-book-rules";
import { booksReady, listRegister } from "@/lib/library-books";
import { writeXlsx, XLSX_TYPE } from "@/lib/xlsx-write";

export const dynamic = "force-dynamic";

/** The accession register as Excel, with the columns the upload reads. */
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (!hasAnyPermission(user, ["library.catalog.view", "library.catalog.manage"])) return new Response("Forbidden", { status: 403 });
  if (!(await booksReady())) return new Response("The database update 91 has not been run yet.", { status: 503 });
  const filter = readRegisterFilter(Object.fromEntries(new URL(request.url).searchParams));
  const copies = await listRegister(filter);
  await recordAudit({ userId: user.userId, action: "library.register.export", entityName: "book_copy", newValue: { ...filter, copies: copies.length } });
  return new Response(new Uint8Array(writeXlsx(registerSheet(registerLines(copies)))), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="accession-register-${todayKolkataIso()}.xlsx"`, "Cache-Control": "no-store" },
  });
}
