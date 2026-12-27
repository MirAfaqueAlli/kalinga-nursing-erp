import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";
import { findFileLinks } from "@/lib/file-access";
import { canReadFile, parseFileKey } from "@/lib/file-access-rules";
import { readStoredFile } from "@/lib/storage";

function notFound() {
  return NextResponse.json({ error: "File not found" }, { status: 404 });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { key } = await context.params;
  const parsed = parseFileKey(key);
  if (!parsed) return notFound();

  // Folder-wide readers skip the record lookup. A refusal is a 404, the same as
  // a missing file, so the response never confirms that a file name exists.
  const allowed =
    canReadFile(user, parsed.subdir, []) ||
    canReadFile(user, parsed.subdir, await findFileLinks(parsed.subdir, parsed.url, user));
  if (!allowed) return notFound();

  const loaded = await readStoredFile(key);
  if (!loaded) return notFound();

  return new NextResponse(new Uint8Array(loaded.buffer), {
    status: 200,
    headers: {
      "Content-Type": loaded.contentType,
      // Word and PowerPoint can't be shown by a browser: they are downloaded under the name the link gives.
      "Content-Disposition": loaded.contentType === "application/octet-stream" ? "attachment" : "inline",
      // Access is per user: don't leave a copy for the next person on a shared browser.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
