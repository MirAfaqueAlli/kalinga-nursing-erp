import { NextResponse } from "next/server";

import { readScanImage } from "@/lib/attendance-sheets";
import { getSessionUser } from "@/lib/auth";

/** The photo of a scanned attendance sheet, for people who may take or correct that class's register. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const { id } = await context.params;
  const scanId = Number(id);
  if (!Number.isInteger(scanId) || scanId <= 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const image = await readScanImage(scanId, user).catch(() => null);
  // A refusal looks the same as a missing scan.
  if (!image) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(image), {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
