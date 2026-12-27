"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { withTransaction, type Tx } from "@/db";
import { courseOffering, studyMaterial } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { nowIndia } from "@/lib/class-cover";
import { isPendingMigration } from "@/lib/db-errors";
import { parseFileKey } from "@/lib/file-access-rules";
import { getStaffByUserId } from "@/lib/leave";
import { findPlanSubject, type PlanSubject } from "@/lib/lesson-plans";
import { MOST_AT_ONCE, NOTE_LENGTH, readLink, TITLE_LENGTH, toCopy } from "@/lib/material-rules";
import {
  listMaterials,
  listSubjectStudents,
  MATERIALS_PATH,
  MATERIALS_PENDING,
  materialsPath,
  mayChangeMaterials,
  MY_MATERIALS_PATH,
} from "@/lib/materials";
import { readStoredFile } from "@/lib/storage";
import { listSyllabusUnits } from "@/lib/syllabus-units";
import { sendUpdateOnce } from "@/lib/user-updates";

type Result = { error: string } | null;
/** Why nothing was saved, in words for the person. */
class Refused extends Error {}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const withNotice = (path: string, notice: string) => `${path}?${new URLSearchParams({ notice })}`;

function refresh() {
  revalidatePath(MATERIALS_PATH, "layout");
  revalidatePath(MY_MATERIALS_PATH, "layout");
  revalidatePath("/academics/lesson-plans", "layout");
}

/** Checks who may change the materials of a subject and runs the change with the subject locked. */
async function changeMaterials(
  offeringId: number,
  change: (tx: Tx, x: PlanSubject, by: { userId: number; staffId: number | null }) => Promise<void>,
): Promise<Result> {
  const session = await requirePermission("assignments.material.add");
  const [x, me] = await Promise.all([findPlanSubject(offeringId), getStaffByUserId(session.userId)]);
  if (!x) return { error: "This subject was not found." };
  if (!(await mayChangeMaterials(session, x))) {
    return {
      error:
        x.endDate && x.endDate < nowIndia().date
          ? `${x.ayLabel} is over; its materials stay as they were.`
          : "Only a teacher of this subject can change its materials.",
    };
  }
  try {
    await withTransaction(async (tx) => {
      await tx.select({ id: courseOffering.offeringId }).from(courseOffering).where(eq(courseOffering.offeringId, offeringId)).for("update");
      await change(tx, x, { userId: session.userId, staffId: me?.staffId ?? null });
    });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    if (isPendingMigration(e)) return { error: MATERIALS_PENDING };
    throw e;
  }
  refresh();
  return null;
}

/** One message in the bell of the batch's students; an unread one of the same subject moves up instead. */
async function tellStudents(offeringId: number) {
  const x = await findPlanSubject(offeringId);
  if (!x) return;
  await sendUpdateOnce(await listSubjectStudents(x), {
    kind: "material.added",
    title: "New study material",
    body: x.title,
    link: `${MY_MATERIALS_PATH}/${offeringId}`,
  });
}

const id = z.number().int().positive();
const title = z.string().trim().min(1, "Give every material a title.").max(TITLE_LENGTH, "A title is too long.");
const storedFile = z.object({ url: z.string().max(500), name: z.string().max(255), size: z.number().int().positive() });

/** A file kept by the upload route, still there. */
async function checkFile(file: z.infer<typeof storedFile>) {
  const parsed = parseFileKey(file.url.replace(/^\/api\/files\//, "").split("/"));
  if (parsed?.subdir !== "study-materials" || parsed.url !== file.url || !(await readStoredFile(file.url.split("/").slice(3)))) {
    throw new Refused(`“${file.name}” did not arrive. Choose it again.`);
  }
}

async function checkUnit(tx: Tx, x: PlanSubject, unitId: number | null) {
  if (unitId === null) return;
  const { units } = await listSyllabusUnits([x.courseId], {}, tx);
  if (!units.some((u) => u.unitId === unitId)) throw new Refused("This unit is not in the syllabus of the subject any more.");
}

const adding = z.object({
  offeringId: id,
  unitId: id.nullable(),
  items: z
    .array(z.union([z.object({ title, file: storedFile }), z.object({ title, link: z.string().max(600) })]))
    .min(1, "Choose a file or add a link.")
    .max(MOST_AT_ONCE, `Add at most ${MOST_AT_ONCE} at once.`),
});

export async function addMaterials(payload: z.infer<typeof adding>): Promise<Result> {
  const parsed = adding.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { offeringId, unitId, items } = parsed.data;
  const failed = await changeMaterials(offeringId, async (tx, x, by) => {
    await checkUnit(tx, x, unitId);
    // One time for all, so that they stay in the order they were given.
    const [[{ now }]] = (await tx.execute(sql`SELECT CAST(NOW() AS CHAR) AS now`)) as unknown as [[{ now: string }]];
    for (const item of items) {
      let place: Pick<typeof studyMaterial.$inferInsert, "fileUrl" | "fileName" | "fileSize" | "linkUrl">;
      if ("file" in item) {
        await checkFile(item.file);
        place = { fileUrl: item.file.url, fileName: item.file.name, fileSize: item.file.size };
      } else {
        const linkUrl = readLink(item.link);
        if (!linkUrl) throw new Refused(`“${item.link}” is not a web address.`);
        place = { linkUrl };
      }
      const [res] = await tx
        .insert(studyMaterial)
        .values({ offeringId, unitId, title: item.title, ...place, uploadedBy: by.staffId, createdBy: by.userId, createdAt: now });
      await recordAudit(
        {
          userId: by.userId,
          action: "study_material.create",
          entityName: "study_material",
          entityId: Number(res.insertId),
          newValue: { offeringId, unitId, title: item.title, ...place },
        },
        tx,
      );
    }
  });
  if (failed) return failed;
  await tellStudents(offeringId);
  redirect(withNotice(materialsPath(offeringId), `${plural(items.length, "material")} added.`));
}

const changing = z.object({
  materialId: id,
  offeringId: id,
  unitId: id.nullable(),
  title,
  note: z.string().trim().max(NOTE_LENGTH, "The note is too long."),
  /** Another file in place of the present one. */
  file: storedFile.nullable(),
  link: z.string().max(600).nullable(),
});

export async function changeMaterial(payload: z.infer<typeof changing>): Promise<Result> {
  const parsed = changing.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { materialId, offeringId, unitId, note, file, link } = parsed.data;
  const failed = await changeMaterials(offeringId, async (tx, x, by) => {
    const [old] = await tx.select().from(studyMaterial).where(eq(studyMaterial.materialId, materialId)).limit(1);
    if (!old || old.offeringId !== offeringId) throw new Refused("This material was not found.");
    if (old.unitId !== unitId) await checkUnit(tx, x, unitId);
    const next: Partial<typeof studyMaterial.$inferInsert> = { unitId, title: parsed.data.title, description: note || null };
    if (old.linkUrl !== null) {
      const linkUrl = readLink(link ?? "");
      if (!linkUrl) throw new Refused("Enter the web address, such as https://youtu.be/…");
      next.linkUrl = linkUrl;
    } else if (file) {
      await checkFile(file);
      Object.assign(next, { fileUrl: file.url, fileName: file.name, fileSize: file.size });
    }
    await tx.update(studyMaterial).set(next).where(eq(studyMaterial.materialId, materialId));
    await recordAudit(
      {
        userId: by.userId,
        action: "study_material.update",
        entityName: "study_material",
        entityId: materialId,
        oldValue: Object.fromEntries(Object.keys(next).map((k) => [k, old[k as keyof typeof old]])),
        newValue: next,
      },
      tx,
    );
  });
  if (failed) return failed;
  redirect(withNotice(materialsPath(offeringId), "Material saved."));
}

/** Students no longer see a material that is switched off; it can be brought back. */
export async function switchMaterial(payload: { materialId: number; offeringId: number; on: boolean }): Promise<Result> {
  const parsed = z.object({ materialId: id, offeringId: id, on: z.boolean() }).safeParse(payload);
  if (!parsed.success) return { error: "Open the page again." };
  const { materialId, offeringId, on } = parsed.data;
  const failed = await changeMaterials(offeringId, async (tx, _x, by) => {
    const [old] = await tx
      .select({ offeringId: studyMaterial.offeringId, isActive: studyMaterial.isActive })
      .from(studyMaterial)
      .where(eq(studyMaterial.materialId, materialId))
      .limit(1);
    if (!old || old.offeringId !== offeringId) throw new Refused("This material was not found.");
    await tx.update(studyMaterial).set({ isActive: on ? 1 : 0 }).where(eq(studyMaterial.materialId, materialId));
    await recordAudit(
      {
        userId: by.userId,
        action: on ? "study_material.reactivate" : "study_material.deactivate",
        entityName: "study_material",
        entityId: materialId,
        oldValue: { isActive: old.isActive },
        newValue: { isActive: on ? 1 : 0 },
      },
      tx,
    );
  });
  if (failed) return failed;
  redirect(withNotice(materialsPath(offeringId), on ? "Students see the material again." : "Students no longer see the material."));
}

/** Everything another batch has of this subject and this one doesn't; the files themselves are shared. */
export async function copyMaterials(_prev: Result, formData: FormData): Promise<Result> {
  const offeringId = Number(formData.get("offeringId"));
  const fromId = Number(formData.get("fromId"));
  if (!Number.isInteger(fromId) || fromId <= 0) return { error: "Choose the batch to copy from." };
  let copied = 0;
  const failed = await changeMaterials(offeringId, async (tx, x, by) => {
    const from = await findPlanSubject(fromId, tx);
    if (!from || from.courseId !== x.courseId || fromId === offeringId) throw new Refused("These materials are of another subject.");
    const [theirs, own, { units }] = await Promise.all([
      listMaterials([fromId], {}, tx),
      listMaterials([offeringId], { includeInactive: true }, tx),
      listSyllabusUnits([x.courseId], {}, tx),
    ]);
    if (!theirs.ready) throw new Refused(MATERIALS_PENDING);
    // The oldest first, so they keep their order.
    const rows = toCopy(theirs.materials, own.materials).reverse();
    if (rows.length === 0) throw new Refused("This batch has all of them already.");
    const inUse = new Set(units.map((u) => u.unitId));
    await tx.insert(studyMaterial).values(
      rows.map((r) => ({
        offeringId,
        unitId: r.unitId !== null && inUse.has(r.unitId) ? r.unitId : null,
        title: r.title,
        description: r.note,
        fileUrl: r.fileUrl,
        linkUrl: r.linkUrl,
        fileName: r.fileName,
        fileSize: r.fileSize,
        uploadedBy: by.staffId,
        createdBy: by.userId,
      })),
    );
    copied = rows.length;
    await recordAudit(
      {
        userId: by.userId,
        action: "study_material.copy",
        entityName: "course_offering",
        entityId: offeringId,
        newValue: { fromOfferingId: fromId, materials: rows.map((r) => r.materialId) },
      },
      tx,
    );
  });
  if (failed) return failed;
  await tellStudents(offeringId);
  redirect(withNotice(materialsPath(offeringId), `${plural(copied, "material")} copied.`));
}
