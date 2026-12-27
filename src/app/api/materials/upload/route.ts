import { NextResponse } from "next/server";

import { getSessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { findPlanSubject } from "@/lib/lesson-plans";
import { endingToStore, fileProblem, MOST_MB } from "@/lib/material-rules";
import { mayChangeMaterials } from "@/lib/materials";
import { isUploadFile, storeFile } from "@/lib/storage";

const refuse = (error: string, status = 400) => NextResponse.json({ error }, { status });

/**
 * Keeps one file of a study material and returns its address. The material
 * itself is saved afterwards by `addMaterials` or `changeMaterial`. Not a server
 * action: those are limited to 6 MB for the whole ERP.
 */
export async function POST(request: Request) {
  const session = await getSessionUser();
  if (!session) return refuse("Sign in again.", 401);
  if (!hasPermission(session, "assignments.material.add")) return refuse("You can't add study materials.", 403);
  if (Number(request.headers.get("content-length") ?? 0) > (MOST_MB + 1) * 1024 * 1024) return refuse(`This file is larger than ${MOST_MB} MB.`, 413);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const subject = await findPlanSubject(Number(form?.get("offeringId")));
  if (!subject || !(await mayChangeMaterials(session, subject))) return refuse("Only a teacher of this subject can add materials.", 403);
  if (!isUploadFile(file)) return refuse("This file is empty.");
  const problem = fileProblem(file);
  if (problem) return refuse(problem);
  const content = Buffer.from(await file.arrayBuffer());
  const ending = endingToStore(file.name, content.subarray(0, 1024));
  if (!ending) return refuse("This file can't be read. Save it again and choose it once more.");
  const url = await storeFile({ subdir: "study-materials", ending, content });
  return NextResponse.json({ url, name: file.name.slice(-255), size: file.size });
}
