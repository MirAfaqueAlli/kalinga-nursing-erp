import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    batch,
    department,
    designation,
    institution,
    programme,
    section,
  } = await import("../db/schema");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const {
    getBatchesForProgramme,
    getCollegeStructureTree,
    getCurrentAcademicYear,
    getSections,
  } = await import("../lib/structure");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let sectionId: number | null = null;

  try {
    // 1. Check all new C2 columns exist in live MySQL
    await db
      .select({
        website: institution.website,
        logoUrl: institution.logoUrl,
      })
      .from(institution)
      .limit(1);
    await db.select({ isActive: designation.isActive }).from(designation).limit(1);

    // 2. Sync new C2 permissions
    await syncPermissionsToDb({ force: true });

    // 3. Verify getCurrentAcademicYear()
    const currentAy = await getCurrentAcademicYear();
    assert.ok(currentAy, "Expected a current academic year seeded");

    const instRows = await db.select().from(institution).limit(1);
    const instId = instRows[0]?.institutionId;
    assert.ok(instId, "Expected seeded institution");

    // 4. Create temp dept -> programme -> batch -> section
    const dRes = await db.insert(department).values({
      institutionId: instId,
      name: `C2 Verify Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(dRes[0].insertId);

    const pRes = await db.insert(programme).values({
      deptId,
      name: `C2 Verify Prog ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 40,
      isActive: 1,
    });
    progId = Number(pRes[0].insertId);

    const bRes = await db.insert(batch).values({
      programmeId: progId,
      name: `C2 Verify Prog ${suffix} 2026-2030`,
      startYear: 2026,
      endYear: 2030,
      isActive: 1,
    });
    batchId = Number(bRes[0].insertId);

    const sRes = await db.insert(section).values({
      batchId,
      name: "A",
      capacity: 30,
      isActive: 1,
    });
    sectionId = Number(sRes[0].insertId);

    // Verify getBatchesForProgramme & getSections (active filtering)
    assert.equal((await getBatchesForProgramme(progId)).length, 1);
    assert.equal((await getSections(batchId)).length, 1);

    await db.update(section).set({ isActive: 0 }).where(eq(section.sectionId, sectionId));
    assert.equal((await getSections(batchId)).length, 0);
    assert.equal((await getSections(batchId, { includeInactive: true })).length, 1);

    const tree = await getCollegeStructureTree();
    assert.ok(tree.departments.some((d) => d.deptId === deptId));

    console.log("C2 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (sectionId) await db.delete(section).where(eq(section.sectionId, sectionId));
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C2 LIVE DB AUDIT FAILED:", err);
  process.exit(1);
});
