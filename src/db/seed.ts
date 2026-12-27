import { config } from "dotenv";

config({ path: ".env.local" });

import { randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import mysql from "mysql2/promise";
import type { RowDataPacket } from "mysql2";

import {
  SEED_MASTER_TYPES,
  SEED_MESSAGE_TEMPLATES,
  SEED_SYSTEM_SETTINGS,
} from "../lib/c1-defaults";
import {
  ALL_PERMISSIONS,
  PERMISSION_DESCRIPTIONS,
  ROLE_DESCRIPTIONS,
  ROLE_NAMES,
  ROLE_PERMISSIONS,
} from "../lib/permissions";

async function lastInsertId(conn: mysql.PoolConnection): Promise<number> {
  const [rows] = await conn.query<RowDataPacket[]>("SELECT LAST_INSERT_ID() AS id");
  return Number(rows[0].id);
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (check .env.local)");

  const institutionName = process.env.INSTITUTION_NAME ?? "Default Nursing College";
  const adminUsername = process.env.SEED_ADMIN_USERNAME ?? "admin";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "";
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";

  // As in src/db/index.ts: a new MySQL login can sign in without TLS only on the same computer.
  const address = new URL(url);
  const local = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(address.hostname);
  const asked = address.searchParams.get("allowPublicKeyRetrieval");
  const pool = mysql.createPool({ uri: url, allowPublicKeyRetrieval: asked === "true" || (local && asked !== "false") });
  const conn = await pool.getConnection();

  try {
    // The code is public, so the first login never gets a password written in it.
    const [admins] = await conn.query<RowDataPacket[]>("SELECT user_id FROM user_account WHERE username = ? LIMIT 1", [adminUsername]);
    if (admins.length === 0 && (adminPassword.length < 10 || adminPassword === "CHANGE_ME")) {
      throw new Error("Choose a password of at least 10 characters for the first login: SEED_ADMIN_PASSWORD in .env.local.");
    }

    // Single-college ERP: reuse the existing institution even if an admin renamed it
    // (matching by INSTITUTION_NAME would create a duplicate institution, departments,
    // and a second "current" academic year). Only insert when the table is empty.
    let [instRows] = await conn.query<RowDataPacket[]>(
      "SELECT institution_id FROM institution ORDER BY institution_id LIMIT 1",
    );
    if (instRows.length === 0) {
      await conn.query("INSERT INTO institution (name) VALUES (?)", [institutionName]);
      [instRows] = await conn.query<RowDataPacket[]>(
        "SELECT institution_id FROM institution ORDER BY institution_id LIMIT 1",
      );
    }
    const institutionId = Number(instRows[0].institution_id);

    const DEPARTMENTS = [
      "Medical-Surgical Nursing",
      "Obstetrics & Gynaecology",
      "Paediatric Nursing",
      "Community Health Nursing",
      "Mental Health Nursing",
      "Fundamentals of Nursing",
    ];
    for (const name of DEPARTMENTS) {
      await conn.query(
        "INSERT INTO department (institution_id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE dept_id = LAST_INSERT_ID(dept_id)",
        [institutionId, name],
      );
    }

    const [ayRows] = await conn.query<RowDataPacket[]>(
      "SELECT ay_id FROM academic_year WHERE institution_id = ? LIMIT 1",
      [institutionId],
    );
    if (ayRows.length === 0) {
      const defaultYear = process.env.DEFAULT_ACADEMIC_YEAR ?? "2026-27";
      await conn.query(
        "INSERT INTO academic_year (institution_id, label, is_current) VALUES (?, ?, 1)",
        [institutionId, defaultYear],
      );
    }

    const roleIds = new Map<string, number>();
    for (const name of ROLE_NAMES) {
      const isSuper = name === "Super Admin" ? 1 : 0;
      const description = ROLE_DESCRIPTIONS[name] ?? null;
      await conn.query(
        `INSERT INTO role (name, description, is_super, is_active)
         VALUES (?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE
           role_id = LAST_INSERT_ID(role_id),
           is_super = VALUES(is_super),
           description = COALESCE(role.description, VALUES(description))`,
        [name, description, isSuper],
      );
      roleIds.set(name, await lastInsertId(conn));
    }

    const DESIGNATIONS: Array<[string, string]> = [
      ["Principal", "leadership"],
      ["Professor", "teaching"],
      ["Associate Professor", "teaching"],
      ["Assistant Professor", "teaching"],
      ["Lecturer", "teaching"],
      ["Tutor", "teaching"],
      ["Clinical Instructor", "clinical"],
    ];
    for (const [title, category] of DESIGNATIONS) {
      await conn.query(
        "INSERT INTO designation (title, category) VALUES (?, ?) ON DUPLICATE KEY UPDATE designation_id = LAST_INSERT_ID(designation_id)",
        [title, category],
      );
    }

    const LEAVE_TYPES: Array<[string, number]> = [
      ["Casual Leave", 12],
      ["Sick Leave", 10],
      ["Earned Leave", 15],
      ["Maternity Leave", 180],
      ["Compensatory Off", 0],
    ];
    for (const [name, days] of LEAVE_TYPES) {
      await conn.query(
        "INSERT INTO leave_type (name, days_per_year) VALUES (?, ?) ON DUPLICATE KEY UPDATE leave_type_id = LAST_INSERT_ID(leave_type_id)",
        [name, days],
      );
    }

    const permIds = new Map<string, number>();
    for (const code of ALL_PERMISSIONS) {
      const moduleName = code.split(".")[0];
      const description = PERMISSION_DESCRIPTIONS[code] ?? code;
      await conn.query(
        `INSERT INTO permission (code, module, description)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           permission_id = LAST_INSERT_ID(permission_id),
           module = VALUES(module),
           description = COALESCE(permission.description, VALUES(description))`,
        [code, moduleName, description],
      );
      permIds.set(code, await lastInsertId(conn));
    }

    for (const [roleName, perms] of Object.entries(ROLE_PERMISSIONS)) {
      const roleId = roleIds.get(roleName);
      if (!roleId) continue;
      for (const code of perms) {
        const permId = permIds.get(code);
        if (!permId) continue;
        await conn.query(
          "INSERT IGNORE INTO role_permission (role_id, permission_id) VALUES (?, ?)",
          [roleId, permId],
        );
      }
    }

    // Seed C1 master types & values (editable; never overwrite existing label/active edits)
    for (const mt of SEED_MASTER_TYPES) {
      await conn.query(
        `INSERT INTO master_type (code, name, description, is_system)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           master_type_id = LAST_INSERT_ID(master_type_id),
           is_system = VALUES(is_system)`,
        [mt.code, mt.name, mt.description, mt.isSystem ? 1 : 0],
      );
      const masterTypeId = await lastInsertId(conn);
      for (const mv of mt.values) {
        await conn.query(
          `INSERT INTO master_value (master_type_id, code, label, sort_order, is_active, extra)
           VALUES (?, ?, ?, ?, 1, ?)
           ON DUPLICATE KEY UPDATE value_id = value_id`,
          [
            masterTypeId,
            mv.code,
            mv.label,
            mv.sortOrder,
            mv.extra ? JSON.stringify(mv.extra) : null,
          ],
        );
      }
    }

    // Backfill course_type_id where legacy course_type exists
    await conn.query(
      `UPDATE course c
       INNER JOIN master_type mt ON mt.code = 'course_type'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND (
           LOWER(mv.code) = LOWER(REPLACE(TRIM(c.course_type), ' ', '_'))
           OR LOWER(mv.label) = LOWER(TRIM(c.course_type))
         )
       SET c.course_type_id = mv.value_id
       WHERE c.course_type IS NOT NULL AND c.course_type_id IS NULL`,
    );

    // Backfill staff.staff_type_id and leave_type.applies_to_id for C4
    await conn.query(
      `UPDATE staff s
       INNER JOIN master_type mt ON mt.code = 'staff_type'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND (
           LOWER(mv.code) = LOWER(REPLACE(TRIM(s.staff_type), ' ', '_'))
           OR LOWER(mv.label) = LOWER(TRIM(s.staff_type))
         )
       SET s.staff_type_id = mv.value_id
       WHERE s.staff_type IS NOT NULL AND s.staff_type_id IS NULL`,
    );

    await conn.query(
      `UPDATE leave_type lt
       INNER JOIN master_type mt ON mt.code = 'leave_applies_to'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND LOWER(mv.code) = LOWER(TRIM(lt.applies_to))
       SET lt.applies_to_id = mv.value_id
       WHERE lt.applies_to_id IS NULL`,
    );

    // Backfill C5 student & enrollment master FKs cleanly if rows exist
    await conn.query(
      `UPDATE student s
       INNER JOIN master_type mt ON mt.code = 'gender'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND (LOWER(mv.code) = LOWER(TRIM(s.gender)) OR LOWER(mv.label) = LOWER(TRIM(s.gender)))
       SET s.gender_id = mv.value_id
       WHERE s.gender IS NOT NULL AND s.gender_id IS NULL`,
    );
    await conn.query(
      `UPDATE student s
       INNER JOIN master_type mt ON mt.code = 'category'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND (LOWER(mv.code) = LOWER(TRIM(s.category)) OR LOWER(mv.label) = LOWER(TRIM(s.category)))
       SET s.category_id = mv.value_id
       WHERE s.category IS NOT NULL AND s.category_id IS NULL`,
    );
    await conn.query(
      `UPDATE enrollment e
       INNER JOIN master_type mt ON mt.code = 'enrollment_status'
       INNER JOIN master_value mv
         ON mv.master_type_id = mt.master_type_id
         AND LOWER(mv.code) = LOWER(TRIM(e.status))
       SET e.status_id = mv.value_id
       WHERE e.status_id IS NULL`,
    );

    // Seed default C6 student leave types ONLY when none exist for students yet,
    // so admin edits or deactivations are preserved cleanly across re-runs.
    const [studentLeaveTypeRows] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM leave_type WHERE applies_to IN ('student', 'both')",
    );
    if (Number(studentLeaveTypeRows[0]?.cnt ?? 0) === 0) {
      await conn.query(
        `UPDATE leave_type lt
         INNER JOIN master_type mt ON mt.code = 'leave_applies_to'
         INNER JOIN master_value mv
           ON mv.master_type_id = mt.master_type_id AND mv.code = 'both'
         SET lt.applies_to = 'both', lt.applies_to_id = mv.value_id
         WHERE lt.name = 'Sick Leave'`,
      );
      const STUDENT_LEAVE_TYPES: Array<[string, number]> = [
        ["Annual Leave", 12],
        ["Others", 5],
      ];
      for (const [name, days] of STUDENT_LEAVE_TYPES) {
        await conn.query(
          `INSERT INTO leave_type (name, days_per_year, applies_to, applies_to_id, is_active)
           SELECT ?, ?, 'student', mv.value_id, 1
           FROM master_type mt
           INNER JOIN master_value mv
             ON mv.master_type_id = mt.master_type_id AND mv.code = 'student'
           WHERE mt.code = 'leave_applies_to'
           ON DUPLICATE KEY UPDATE leave_type_id = LAST_INSERT_ID(leave_type_id)`,
          [name, days],
        );
      }
    }

    // Backfill certificate_request.cert_type_id for C6 cleanly if table is upgraded
    try {
      await conn.query(
        `UPDATE certificate_request cr
         INNER JOIN master_type mt ON mt.code = 'cert_type'
         INNER JOIN master_value mv
           ON mv.master_type_id = mt.master_type_id
           AND (
             LOWER(mv.code) = LOWER(TRIM(cr.cert_type))
             OR LOWER(mv.label) = LOWER(TRIM(cr.cert_type))
           )
         SET cr.cert_type_id = mv.value_id
         WHERE cr.cert_type IS NOT NULL AND cr.cert_type_id IS NULL`,
      );
    } catch {
      // Ignore if 21_c6_student_leave_docbook.sql has not been applied yet
    }

    // Seed C3 curriculum exam_type, grade_scale, division_rule ONLY when empty
    // so admin edits or deactivations are preserved across re-runs.
    const [examTypeCountRows] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM exam_type",
    );
    if (Number(examTypeCountRows[0]?.cnt ?? 0) === 0) {
      const EXAM_TYPES: Array<[string, number]> = [
        ["Internal Assessment", 25],
        ["Unit Test", 10],
        ["Model Exam", 15],
        ["University / Council Theory", 50],
        ["University / Council Practical", 50],
      ];
      for (const [name, weightage] of EXAM_TYPES) {
        await conn.query(
          "INSERT INTO exam_type (name, weightage, is_active) VALUES (?, ?, 1)",
          [name, weightage],
        );
      }
    }

    const [gradeCountRows] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM grade_scale",
    );
    if (Number(gradeCountRows[0]?.cnt ?? 0) === 0) {
      const GRADE_BANDS: Array<[number, number, string, number]> = [
        [90, 100, "O", 10],
        [80, 89.99, "A+", 9],
        [75, 79.99, "A", 8],
        [60, 74.99, "B+", 7],
        [50, 59.99, "B", 6],
        [40, 49.99, "C", 5],
        [0, 39.99, "F", 0],
      ];
      for (const [minPct, maxPct, grade, gradePoint] of GRADE_BANDS) {
        await conn.query(
          "INSERT INTO grade_scale (min_pct, max_pct, grade, grade_point, is_active) VALUES (?, ?, ?, ?, 1)",
          [minPct, maxPct, grade, gradePoint],
        );
      }
    }

    const [divisionCountRows] = await conn.query<RowDataPacket[]>(
      "SELECT COUNT(*) AS cnt FROM division_rule",
    );
    if (Number(divisionCountRows[0]?.cnt ?? 0) === 0) {
      const DIVISIONS: Array<[number, string]> = [
        [75, "Distinction"],
        [60, "First Division"],
        [50, "Second Division"],
        [40, "Pass Class"],
      ];
      for (const [minPct, label] of DIVISIONS) {
        await conn.query(
          "INSERT INTO division_rule (min_pct, label, is_active) VALUES (?, ?, 1)",
          [minPct, label],
        );
      }
    }

    // Seed C10 payment plans & initial fee heads ONLY when empty
    // so admin edits, custom plans, or deactivations are preserved cleanly across re-runs.
    try {
      const [planCntRows] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM payment_plan",
      );
      if (Number(planCntRows[0]?.cnt ?? 0) === 0) {
        const PLANS: Array<[string, number, number]> = [
          ["Monthly", 1, 12],
          ["Quarterly", 3, 4],
          ["Half-yearly", 6, 2],
          ["Yearly", 12, 1],
        ];
        for (const [name, monthsPerInstallment, installmentsPerYear] of PLANS) {
          await conn.query(
            "INSERT INTO payment_plan (name, months_per_installment, installments_per_year, is_active) VALUES (?, ?, ?, 1)",
            [name, monthsPerInstallment, installmentsPerYear],
          );
        }
      }

      const [headCntRows] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM fee_head",
      );
      if (Number(headCntRows[0]?.cnt ?? 0) === 0) {
        const HEADS: Array<[string, "all" | "hostellers" | "day_scholars", number]> = [
          ["Tuition Fee", "all", 0],
          ["Examination Fee", "all", 0],
          ["Laboratory Fee", "all", 0],
          ["Library Fee", "all", 0],
          ["Hostel Fee", "hostellers", 0],
          ["Uniform Fee", "all", 0],
          ["Caution Deposit", "all", 1],
          ["Disciplinary Fine", "all", 0],
          ["Training Fee", "all", 0],
        ];
        for (const [name, appliesTo, isRefundable] of HEADS) {
          await conn.query(
            "INSERT INTO fee_head (name, applies_to, is_refundable, is_active) VALUES (?, ?, ?, 1)",
            [name, appliesTo, isRefundable],
          );
        }
      }
    } catch {
      // Ignore if 27_c10_fee_setup.sql has not been applied yet
    }

    // Seed C12 starter fee reminder rules ONLY when reminder_rule is empty
    try {
      const [remCntRows] = await conn.query<RowDataPacket[]>(
        "SELECT COUNT(*) AS cnt FROM reminder_rule",
      );
      if (Number(remCntRows[0]?.cnt ?? 0) === 0) {
        const RULES: Array<[string, number, string[], string[], string]> = [
          [
            "7 Days Before Due Date",
            -7,
            ["email"],
            ["student", "guardian_primary"],
            "fee_reminder_upcoming",
          ],
          [
            "3 Days Before Due Date",
            -3,
            ["email", "sms"],
            ["student", "guardian_primary"],
            "fee_reminder_upcoming",
          ],
          [
            "On Due Date",
            0,
            ["email", "sms"],
            ["student", "guardian_primary"],
            "fee_reminder_upcoming",
          ],
          [
            "3 Days Overdue",
            3,
            ["email", "sms"],
            ["student", "guardian_primary"],
            "fee_reminder_overdue",
          ],
          [
            "15 Days Overdue (All Guardians)",
            15,
            ["email", "sms"],
            ["student", "guardian_all"],
            "fee_reminder_overdue",
          ],
        ];
        for (const [name, daysOffset, channels, recipientTypes, templateCode] of RULES) {
          await conn.query(
            `INSERT INTO reminder_rule (name, days_offset, channels, recipient_types, template_code, is_active)
             VALUES (?, ?, ?, ?, ?, 1)`,
            [
              name,
              daysOffset,
              JSON.stringify(channels),
              JSON.stringify(recipientTypes),
              templateCode,
            ],
          );
        }
      }
    } catch {
      // Ignore if 29_c12_fee_reminders.sql has not been applied yet
    }

    // Seed C1 system settings (never overwrite admin edits)
    for (const setting of SEED_SYSTEM_SETTINGS) {
      await conn.query(
        `INSERT INTO system_setting (\`key\`, value, description, module)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_id = setting_id`,
        [
          setting.key,
          JSON.stringify(setting.value),
          setting.description,
          setting.module,
        ],
      );
    }

    // Seed C1 message templates (never overwrite admin edits)
    for (const tpl of SEED_MESSAGE_TEMPLATES) {
      await conn.query(
        `INSERT INTO message_template (code, channel, subject, body, is_active)
         VALUES (?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE template_id = template_id`,
        [tpl.code, tpl.channel, tpl.subject, tpl.body],
      );
    }

    const passwordHash = bcrypt.hashSync(adminPassword || randomBytes(24).toString("hex"), 10);
    await conn.query(
      "INSERT INTO user_account (username, password_hash, email, status) VALUES (?, ?, ?, 'active') ON DUPLICATE KEY UPDATE user_id = LAST_INSERT_ID(user_id)",
      [adminUsername, passwordHash, adminEmail],
    );
    const adminUserId = await lastInsertId(conn);

    const adminRoleId = roleIds.get("Super Admin");
    if (adminRoleId) {
      await conn.query(
        "INSERT IGNORE INTO user_role (user_id, role_id) VALUES (?, ?)",
        [adminUserId, adminRoleId],
      );
    }

    console.log("Seed complete:");
    console.log("  institution      : id", institutionId);
    console.log("  roles            :", ROLE_NAMES.join(", "));
    console.log("  permissions      :", ALL_PERMISSIONS.length, "codes");
    console.log("  master types     :", SEED_MASTER_TYPES.length, "types");
    console.log("  system settings  :", SEED_SYSTEM_SETTINGS.length, "keys");
    console.log("  msg templates    :", SEED_MESSAGE_TEMPLATES.length, "templates");
    console.log("  admin user       :", adminUsername, "(id", adminUserId + ")");
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
