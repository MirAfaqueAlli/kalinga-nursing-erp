import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { requireApiPermission } from "@/lib/auth";

const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

function isFileLike(value: unknown): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    "type" in value &&
    "size" in value
  );
}

export async function POST(request: Request) {
  const auth = await requireApiPermission("core.institution.edit");
  if (!auth.ok) return auth.response;

  const form = await request.formData();
  const file = form.get("file");
  if (!isFileLike(file)) {
    return Response.json({ error: "No file provided" }, { status: 400 });
  }
  const ext = ALLOWED[file.type];
  if (!ext) {
    return Response.json({ error: "Only PNG, JPEG, WebP or SVG images are allowed" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "File must be under 2 MB" }, { status: 400 });
  }

  const name = `logo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const dir = path.join(process.cwd(), "public", "uploads");
  await mkdir(dir, { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(path.join(dir, name), buffer);

  return Response.json({ url: `/uploads/${name}` });
}
