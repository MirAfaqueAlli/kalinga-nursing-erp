import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import {
  DOCUMENT_MIME_TYPES,
  IMAGE_MIME_TYPES,
  isUploadFile,
  saveUploadedFile,
} from "@/lib/storage";

const ALLOWED_SUBDIRS = new Set([
  "applications",
  "student-photos",
  "student-docs",
  "health-reports",
  "staff-photos",
  "qualifications",
  "leave-docs",
  "misc",
]);

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const permitted =
    user.isSuper ||
    hasAnyPermission(user, [
      "student.application.add",
      "student.application.edit",
      "student.admit",
      "student.profile.edit",
      "student.self.view",
      "staff.profile.add",
      "staff.profile.edit",
      "staff.profile.edit.department",
      "staff.self.view",
      "staff.leave.add",
    ]);

  if (!permitted) {
    return NextResponse.json({ error: "Permission denied" }, { status: 403 });
  }

  const form = await request.formData();
  const file = form.get("file");
  const rawSubdir = String(form.get("subdir") ?? "misc");
  const mode = String(form.get("mode") ?? "document");

  if (!isUploadFile(file)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }
  if (!ALLOWED_SUBDIRS.has(rawSubdir)) {
    return NextResponse.json({ error: "Invalid upload folder" }, { status: 400 });
  }

  try {
    const url = await saveUploadedFile({
      file,
      subdir: rawSubdir as
        | "staff-photos"
        | "qualifications"
        | "leave-docs"
        | "applications"
        | "student-photos"
        | "student-docs"
        | "health-reports"
        | "misc",
      allowedMimeTypes: mode === "image" ? IMAGE_MIME_TYPES : DOCUMENT_MIME_TYPES,
    });
    return NextResponse.json({ url });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Upload failed" },
      { status: 400 },
    );
  }
}
