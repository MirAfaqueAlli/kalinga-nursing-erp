import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { env } from "@/lib/env";
import type { FileSubdir } from "@/lib/file-access-rules";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export const IMAGE_MIME_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const DOCUMENT_MIME_TYPES: Record<string, string> = {
  ...IMAGE_MIME_TYPES,
  "application/pdf": "pdf",
};

export function isUploadFile(value: unknown): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    "arrayBuffer" in value &&
    "type" in value &&
    "size" in value &&
    typeof (value as File).size === "number" &&
    (value as File).size > 0
  );
}

/**
 * Persists an uploaded file outside `public/` inside `env.UPLOAD_DIR` and returns
 * a relative API URL (`/api/files/<subdir>/<filename>`) served behind auth.
 * A new folder needs read rules in `lib/file-access-rules.ts` (enforced by the type).
 */
export async function saveUploadedFile(params: {
  file: File;
  subdir: FileSubdir;
  allowedMimeTypes?: Record<string, string>;
  maxBytes?: number;
}): Promise<string> {
  const allowed = params.allowedMimeTypes ?? DOCUMENT_MIME_TYPES;
  const maxBytes = params.maxBytes ?? MAX_UPLOAD_BYTES;

  const ext = allowed[params.file.type];
  if (!ext) {
    throw new Error(
      `Unsupported file type (${params.file.type || "unknown"}). Allowed: ${Object.values(allowed).join(", ").toUpperCase()}.`,
    );
  }
  if (params.file.size > maxBytes) {
    throw new Error(`File size must not exceed ${Math.round(maxBytes / (1024 * 1024))} MB.`);
  }

  return storeFile({ subdir: params.subdir, ending: ext, content: Buffer.from(await params.file.arrayBuffer()) });
}

/** Writes checked content under a new name and returns the address it is served at. */
export async function storeFile(params: {
  subdir: FileSubdir;
  ending: string;
  content: Buffer;
  /** Leave the time out of the name, e.g. for a grievance whose writer hides their name. */
  withoutTime?: boolean;
}): Promise<string> {
  const rootDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.UPLOAD_DIR);
  const safeSubdir = params.subdir.replace(/[^a-z0-9_-]/gi, "");
  const destDir = path.join(/*turbopackIgnore: true*/ rootDir, safeSubdir);
  await mkdir(destDir, { recursive: true });

  const fileName = `${params.withoutTime ? randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}.${params.ending}`;
  const fullPath = path.join(destDir, fileName);
  await writeFile(fullPath, params.content);

  return `/api/files/${safeSubdir}/${fileName}`;
}

export async function readStoredFile(segments: string[]): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  if (segments.length < 2) return null;
  for (const seg of segments) {
    if (!/^[a-z0-9._-]+$/i.test(seg) || seg.includes("..")) {
      return null;
    }
  }

  const rootDir = path.resolve(/*turbopackIgnore: true*/ process.cwd(), env.UPLOAD_DIR);
  const resolved = path.resolve(/*turbopackIgnore: true*/ rootDir, ...segments);
  if (!resolved.startsWith(rootDir + path.sep)) {
    return null;
  }

  try {
    const buffer = await readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const contentType =
      ext === ".pdf"
        ? "application/pdf"
        : ext === ".png"
          ? "image/png"
          : ext === ".jpg" || ext === ".jpeg"
            ? "image/jpeg"
            : ext === ".webp"
              ? "image/webp"
              : "application/octet-stream";

    return { buffer, contentType };
  } catch {
    return null;
  }
}
