/**
 * C16a live DB audit: clinical setup masters + seeded INC curriculum.
 * Run after applying database/32_c16a_clinical_setup.sql and `npm run db:seed`:
 *   npx tsx src/scripts/verify-c16a.ts
 */
import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import type { RowDataPacket } from "mysql2/promise";

async function main() {
  const { pool } = await import("../db");
  const { CLINICAL_PERMISSIONS } = await import("../lib/permissions");
  const { computeMouStatus } = await import("../lib/clinical-rules");

  const q = async (sql: string, params: unknown[] = []) =>
    (await pool.query<RowDataPacket[]>(sql, params))[0];

  const suffix = randomBytes(3).toString("hex");
  let hospitalId: number | null = null;

  try {
    // 1. Migration 32 columns.
    const cols = await q(
      `SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME IN ('hospital', 'clinical_area', 'procedure_master')`,
    );
    const has = (t: string, c: string) =>
      cols.some((r) => r.TABLE_NAME === t && r.COLUMN_NAME === c);
    for (const c of ["hospital_type_id", "mou_start_date", "phone", "email", "is_active", "created_at", "updated_at", "created_by"]) {
      assert.ok(has("hospital", c), `hospital.${c} missing — apply 32_c16a_clinical_setup.sql`);
    }
    for (const c of ["is_active", "created_at", "updated_at", "created_by"]) {
      assert.ok(has("clinical_area", c), `clinical_area.${c} missing`);
    }
    for (const c of ["sort_order", "is_active", "created_at", "updated_at", "created_by"]) {
      assert.ok(has("procedure_master", c), `procedure_master.${c} missing`);
    }

    // 2. Permissions, master, setting.
    const perms = await q("SELECT code FROM permission WHERE code LIKE 'clinical.%'");
    assert.equal(perms.length, CLINICAL_PERMISSIONS.length, "all clinical.* permissions synced");
    const principalGrants = await q(
      `SELECT COUNT(*) AS n FROM role_permission rp
         JOIN role r ON r.role_id = rp.role_id
         JOIN permission p ON p.permission_id = rp.permission_id
        WHERE r.name = 'Principal' AND p.code LIKE 'clinical.%'`,
    );
    assert.equal(Number(principalGrants[0].n), CLINICAL_PERMISSIONS.length, "Principal has all clinical grants");
    const types = await q(
      `SELECT mv.value_id FROM master_value mv JOIN master_type mt ON mt.master_type_id = mv.master_type_id
        WHERE mt.code = 'hospital_type' AND mv.is_active = 1`,
    );
    assert.ok(types.length >= 1, "hospital_type master seeded");
    const setting = await q("SELECT setting_id FROM system_setting WHERE `key` = 'clinical.mou_expiry_warning_days'");
    assert.equal(setting.length, 1, "MoU warning setting seeded");

    // 3. Constraint round-trip on a throwaway hospital (removed in finally).
    const res = await pool.query<import("mysql2/promise").ResultSetHeader>(
      `INSERT INTO hospital (name, hospital_type_id, hospital_type, bed_count, mou_start_date, mou_valid_till)
       VALUES (?, ?, 'verify', 100, '2026-01-01', '2030-12-31')`,
      [`C16a Verify Hospital ${suffix}`, types[0].value_id],
    );
    hospitalId = res[0].insertId;
    await pool.query("INSERT INTO clinical_area (hospital_id, name, student_capacity) VALUES (?, 'Ward A', 10)", [hospitalId]);
    await assert.rejects(
      pool.query("INSERT INTO clinical_area (hospital_id, name, student_capacity) VALUES (?, 'Ward A', 5)", [hospitalId]),
      /Duplicate/,
      "unique area name per hospital",
    );
    assert.equal(computeMouStatus("2026-01-01", "2030-12-31", "2026-12-18", 60).status, "active");

    // 4. Seeded INC curriculum.
    const progs = await q(
      `SELECT p.name, p.total_semesters, COUNT(cc.cc_id) AS placements, COUNT(DISTINCT cc.year_no) AS years
         FROM programme p JOIN curriculum_course cc ON cc.programme_id = p.programme_id AND cc.is_active = 1
        WHERE p.programme_id IN (SELECT programme_id FROM curriculum_course cc2
                                   JOIN course c ON c.course_id = cc2.course_id
                                  WHERE c.code IN ('BSN102', 'GNM101'))
        GROUP BY p.programme_id`,
    );
    const bsc = progs.find((p) => Number(p.years) === 4);
    const gnm = progs.find((p) => Number(p.years) === 3);
    assert.ok(bsc && Number(bsc.placements) >= 21, "B.Sc Nursing has 4 years of placements");
    assert.ok(gnm && Number(gnm.placements) >= 15, "GNM has 3 years of placements");
    const procs = await q(
      `SELECT c.code, COUNT(*) AS n FROM procedure_master pm JOIN course c ON c.course_id = pm.course_id
        WHERE c.code IN ('BSN304', 'GNM301') GROUP BY c.code`,
    );
    assert.equal(procs.length, 2, "midwifery procedure requirements seeded for B.Sc and GNM");

    console.log("C16a LIVE DB AUDIT PASSED");
    console.log(`  clinical permissions : ${perms.length}`);
    console.log(`  hospital types       : ${types.length}`);
    console.log(`  B.Sc placements      : ${bsc?.placements} · GNM placements: ${gnm?.placements}`);
  } finally {
    if (hospitalId) {
      await pool.query("DELETE FROM clinical_area WHERE hospital_id = ?", [hospitalId]);
      await pool.query("DELETE FROM hospital WHERE hospital_id = ?", [hospitalId]);
    }
    await pool.end();
  }
}

main().catch((error) => {
  console.error("C16a LIVE DB AUDIT FAILED:", error instanceof Error ? error.message : error);
  process.exit(1);
});
