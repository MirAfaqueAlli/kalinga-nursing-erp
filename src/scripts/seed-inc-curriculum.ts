/**
 * Seeds the year-wise INC curriculum for B.Sc Nursing (4 yrs) and GNM (3 yrs):
 * programmes, courses, syllabus units (paper sections / internship areas),
 * curriculum placements, recommended hours, assessment components (marks),
 * midwifery procedure requirements, two extra exam types, and the default
 * global late-fee rule.
 *
 * Sources (figures copied as printed; see docs/BUILD_LOG.md "C16a"):
 *   - B.Sc Nursing: INC Basic B.Sc Nursing (annual) course of instruction and
 *     scheme of examination, as reproduced in the Adesh University curriculum;
 *     year-1 and year-3 midwifery hours cross-checked with SGT University 2017.
 *   - GNM: INC revised GNM syllabus as reproduced in the Sharda University
 *     "Syllabus and Regulations — Diploma in General Nursing & Midwifery".
 *
 * Idempotent. Default mode only INSERTS what is missing and never changes rows
 * that already exist (admin edits are preserved). `--overwrite` also resets the
 * hours and marks of existing placements to these syllabus values.
 *
 *   npx tsx src/scripts/seed-inc-curriculum.ts            # add missing only
 *   npx tsx src/scripts/seed-inc-curriculum.ts --overwrite
 *   npx tsx src/scripts/seed-inc-curriculum.ts --dry-run  # roll back at end
 */
import { config } from "dotenv";

config({ path: ".env.local" });

import type { PoolConnection, ResultSetHeader, RowDataPacket } from "mysql2/promise";

type Hours = { theory?: number; practical?: number; clinical?: number; internship?: number };
/** [exam type name, max marks]; pass marks = ceil(max × passPct / 100). */
type Mark = [string, number];

type CourseSpec = {
  code: string;
  title: string;
  type: "theory" | "combined" | "clinical";
  /** Syllabus units: [title, hours]. Used for paper sections and internship areas. */
  units?: Array<[string, number]>;
  /** Procedure master rows: [name, category, required count]. */
  procedures?: Array<[string, string, number]>;
};

type PlacementSpec = {
  code: string;
  year: number;
  hours: Hours;
  marks: Mark[];
  passPct?: number;
};

type ProgrammeSpec = {
  key: string;
  /** Existing programme names to match (case/space/dot-insensitive). */
  matchNames: string[];
  createName: string;
  durationYears: number;
  intakeSeats: number;
  courses: CourseSpec[];
  placements: PlacementSpec[];
};

const IA = "Internal Assessment";
const IA_P = "Internal Assessment (Practical)";
const UNI_T = "University / Council Theory";
const UNI_P = "University / Council Practical";
const SCHOOL = "College / School Examination";

const theoryPaper = (ia = 25, ext = 75): Mark[] => [[IA, ia], [UNI_T, ext]];
const withPractical = (iaP: number, extP: number, theory: Mark[] = theoryPaper()): Mark[] => [
  ...theory,
  [IA_P, iaP],
  [UNI_P, extP],
];

const BSC_MIDWIFERY_REQUIREMENTS: Array<[string, string, number]> = [
  ["Antenatal examination", "Obstetrics / Midwifery", 30],
  ["Conducting normal deliveries in hospital / home / health centre", "Obstetrics / Midwifery", 20],
  ["Vaginal examination", "Obstetrics / Midwifery", 5],
  ["Episiotomy and suturing", "Obstetrics / Midwifery", 5],
  ["Neonatal resuscitation", "Obstetrics / Midwifery", 5],
  ["Assist with Caesarean section", "Obstetrics / Midwifery", 2],
  ["Witness / assist abnormal deliveries", "Obstetrics / Midwifery", 5],
  ["Postnatal cases nursed in hospital / home / health centre", "Obstetrics / Midwifery", 20],
  ["Insertion of IUD", "Obstetrics / Midwifery", 5],
];

const GNM_MIDWIFERY_REQUIREMENTS: Array<[string, string, number]> = [
  ["Conduct antenatal examinations", "Obstetrics / Midwifery", 20],
  ["Perform per vaginal (PV) examinations", "Obstetrics / Midwifery", 5],
  ["Conduct normal deliveries", "Obstetrics / Midwifery", 20],
  ["Perform and suture episiotomies", "Obstetrics / Midwifery", 5],
  ["Resuscitate newborns", "Obstetrics / Midwifery", 5],
  ["Witness abnormal deliveries", "Obstetrics / Midwifery", 5],
  ["Assist with Caesarean section", "Obstetrics / Midwifery", 2],
  ["Provide postnatal care to mothers and babies", "Obstetrics / Midwifery", 20],
  ["IUCD insertion", "Obstetrics / Midwifery", 5],
  ["Family planning counselling", "Obstetrics / Midwifery", 2],
];

const BSC: ProgrammeSpec = {
  key: "bsc",
  matchNames: ["BSC Nursing", "B.Sc Nursing", "B.Sc. Nursing", "BSc Nursing", "Basic B.Sc Nursing"],
  createName: "B.Sc Nursing",
  durationYears: 4,
  intakeSeats: 60,
  courses: [
    // Year 1 — BSN101 already exists in the live DB as the B.Sc Nursing Foundations course.
    { code: "BSN101", title: "Nursing Foundations", type: "combined" },
    {
      code: "BSN102",
      title: "Anatomy & Physiology",
      type: "theory",
      units: [
        ["Anatomy (Section A — 37 marks)", 60],
        ["Physiology (Section B — 38 marks)", 60],
      ],
    },
    {
      code: "BSN103",
      title: "Nutrition & Biochemistry",
      type: "theory",
      units: [
        ["Nutrition (Section A — 45 marks)", 60],
        ["Biochemistry (Section B — 30 marks)", 30],
      ],
    },
    { code: "BSN104", title: "Psychology", type: "theory" },
    { code: "BSN105", title: "Microbiology", type: "combined" },
    { code: "BSN106", title: "English", type: "theory" },
    { code: "BSN107", title: "Introduction to Computers", type: "theory" },
    // Year 2
    { code: "BSN201", title: "Sociology", type: "theory" },
    {
      code: "BSN202",
      title: "Pharmacology, Pathology & Genetics",
      type: "theory",
      units: [
        ["Pharmacology (Section A — 38 marks)", 45],
        ["Pathology (Section B — 25 marks)", 30],
        ["Genetics (Section B — 12 marks)", 15],
      ],
    },
    { code: "BSN203", title: "Medical-Surgical Nursing (Adult including Geriatrics) - I", type: "combined" },
    { code: "BSN204", title: "Community Health Nursing - I", type: "combined" },
    { code: "BSN205", title: "Communication & Educational Technology", type: "combined" },
    // Year 3
    { code: "BSN301", title: "Medical-Surgical Nursing (Adult including Geriatrics) - II", type: "combined" },
    { code: "BSN302", title: "Child Health Nursing", type: "combined" },
    { code: "BSN303", title: "Mental Health Nursing", type: "combined" },
    {
      code: "BSN304",
      title: "Midwifery & Obstetrical Nursing",
      type: "combined",
      procedures: BSC_MIDWIFERY_REQUIREMENTS,
    },
    // Year 4
    { code: "BSN401", title: "Community Health Nursing - II", type: "combined" },
    // Paper: Nursing Research 50 marks + Statistics 25 marks (hour split not printed).
    { code: "BSN402", title: "Nursing Research & Statistics", type: "theory" },
    { code: "BSN403", title: "Management of Nursing Services & Education", type: "combined" },
    {
      code: "BSN404",
      title: "Integrated Practice (Internship)",
      type: "clinical",
      units: [
        ["Midwifery & Obstetrical Nursing (5 weeks)", 240],
        ["Community Health Nursing - II (4 weeks)", 195],
        ["Medical Surgical Nursing — Adult & Geriatric (9 weeks)", 430],
        ["Child Health Nursing (3 weeks)", 145],
        ["Mental Health Nursing (2 weeks)", 95],
        ["Research Project (1 week)", 45],
      ],
    },
  ],
  placements: [
    { code: "BSN101", year: 1, hours: { theory: 265, practical: 200, clinical: 450 }, marks: withPractical(100, 100) },
    { code: "BSN102", year: 1, hours: { theory: 120 }, marks: theoryPaper() },
    { code: "BSN103", year: 1, hours: { theory: 90 }, marks: theoryPaper() },
    { code: "BSN104", year: 1, hours: { theory: 60 }, marks: theoryPaper() },
    { code: "BSN105", year: 1, hours: { theory: 45, practical: 15 }, marks: theoryPaper() },
    { code: "BSN106", year: 1, hours: { theory: 60 }, marks: [[IA, 25], [SCHOOL, 75]], passPct: 40 },
    { code: "BSN107", year: 1, hours: { theory: 45 }, marks: [[IA, 25], [SCHOOL, 75]] },

    { code: "BSN201", year: 2, hours: { theory: 60 }, marks: theoryPaper() },
    { code: "BSN202", year: 2, hours: { theory: 90 }, marks: theoryPaper() },
    { code: "BSN203", year: 2, hours: { theory: 210, clinical: 800 }, marks: withPractical(100, 100) },
    { code: "BSN204", year: 2, hours: { theory: 90, clinical: 135 }, marks: theoryPaper() },
    { code: "BSN205", year: 2, hours: { theory: 60, practical: 30 }, marks: theoryPaper() },

    { code: "BSN301", year: 3, hours: { theory: 120, clinical: 310 }, marks: withPractical(50, 50) },
    { code: "BSN302", year: 3, hours: { theory: 90, clinical: 310 }, marks: withPractical(50, 50) },
    { code: "BSN303", year: 3, hours: { theory: 90, clinical: 270 }, marks: withPractical(50, 50) },
    // Midwifery is taught in years 3 and 4 and examined at the end of year 4.
    { code: "BSN304", year: 3, hours: { theory: 90, clinical: 180 }, marks: [] },
    { code: "BSN304", year: 4, hours: { theory: 40, clinical: 220 }, marks: withPractical(50, 50) },

    { code: "BSN401", year: 4, hours: { theory: 90, clinical: 135 }, marks: withPractical(50, 50) },
    { code: "BSN402", year: 4, hours: { theory: 45 }, marks: theoryPaper() },
    { code: "BSN403", year: 4, hours: { theory: 60, practical: 30 }, marks: theoryPaper() },
    { code: "BSN404", year: 4, hours: { internship: 1150 }, marks: [] },
  ],
};

const GNM: ProgrammeSpec = {
  key: "gnm",
  matchNames: ["GNM", "General Nursing and Midwifery", "General Nursing & Midwifery"],
  createName: "GNM",
  durationYears: 3,
  intakeSeats: 60,
  courses: [
    // Year 1
    {
      code: "GNM101",
      title: "Bio Sciences",
      type: "theory",
      units: [
        ["Anatomy & Physiology (65%)", 90],
        ["Microbiology (35%)", 30],
      ],
    },
    {
      code: "GNM102",
      title: "Behavioural Sciences",
      type: "theory",
      units: [
        ["Psychology (65%)", 40],
        ["Sociology (35%)", 20],
      ],
    },
    {
      code: "GNM103",
      title: "Nursing Foundations",
      type: "combined",
      units: [
        ["Fundamentals of Nursing", 190],
        ["First Aid", 20],
      ],
    },
    {
      code: "GNM104",
      title: "Community Health Nursing - I",
      type: "combined",
      units: [
        ["CHN-I (50%)", 80],
        ["Environmental Hygiene (10%)", 30],
        ["Health Education & Communication Skills (25%)", 40],
        ["Nutrition (15%)", 30],
      ],
    },
    { code: "GNM105", title: "English", type: "theory" },
    { code: "GNM106", title: "Computer Education", type: "combined" },
    { code: "GNM107", title: "Co-curricular Activities", type: "theory" },
    // Year 2
    { code: "GNM201", title: "Medical Surgical Nursing - I", type: "combined" },
    { code: "GNM202", title: "Medical Surgical Nursing - II (Specialities)", type: "theory" },
    { code: "GNM203", title: "Mental Health Nursing", type: "combined" },
    { code: "GNM204", title: "Child Health Nursing", type: "combined" },
    { code: "GNM205", title: "Co-curricular Activities", type: "theory" },
    // Year 3 Part I
    { code: "GNM306", title: "Co-curricular Activities", type: "theory" },
    {
      code: "GNM301",
      title: "Midwifery & Gynaecological Nursing",
      type: "combined",
      procedures: GNM_MIDWIFERY_REQUIREMENTS,
    },
    { code: "GNM302", title: "Community Health Nursing - II", type: "combined" },
    // Year 3 Part II (school examination)
    {
      code: "GNM303",
      title: "Nursing Education & Introduction to Research and Statistics",
      type: "theory",
      units: [
        ["Nursing Education", 20],
        ["Introduction to Research and Statistics", 30],
      ],
    },
    {
      code: "GNM304",
      title: "Professional Trends & Adjustment, Nursing Administration & Ward Management",
      type: "theory",
      units: [
        ["Professional Trends & Adjustments", 30],
        ["Nursing Administration & Ward Management", 40],
      ],
    },
    {
      code: "GNM307",
      title: "Internship: Medical Surgical Nursing",
      type: "clinical",
      units: [["Medical Surgical Nursing (6 weeks)", 258]],
    },
    {
      code: "GNM308",
      title: "Internship: Community Health Nursing",
      type: "clinical",
      units: [["Community Health Nursing (6 weeks)", 258]],
    },
    {
      code: "GNM309",
      title: "Internship: Child Health Nursing",
      type: "clinical",
      units: [["Child Health Nursing (2 weeks)", 86]],
    },
    {
      code: "GNM310",
      title: "Internship: Midwifery & Gynaecology Nursing",
      type: "clinical",
      units: [["Midwifery & Gynaecology Nursing (8 weeks)", 344]],
    },
    {
      code: "GNM311",
      title: "Internship: Mental Health Nursing",
      type: "clinical",
      units: [["Mental Health Nursing (2 weeks)", 86]],
    },
  ],
  placements: [
    { code: "GNM101", year: 1, hours: { theory: 120 }, marks: theoryPaper() },
    { code: "GNM102", year: 1, hours: { theory: 60 }, marks: theoryPaper() },
    { code: "GNM103", year: 1, hours: { theory: 210, practical: 200, clinical: 680 }, marks: withPractical(50, 50) },
    { code: "GNM104", year: 1, hours: { theory: 180, clinical: 320 }, marks: theoryPaper() },
    { code: "GNM105", year: 1, hours: { theory: 30 }, marks: [] },
    { code: "GNM106", year: 1, hours: { theory: 15, practical: 15 }, marks: [] },
    // Co-curricular hours as on the college's own student record.
    { code: "GNM107", year: 1, hours: { theory: 10 }, marks: [] },
    // Clinical 800 h (20 weeks) is printed once for MSN-I and MSN-II together; recorded on MSN-I,
    // which also carries the single "Practical-I Medical Surgical Nursing" exam.
    { code: "GNM201", year: 2, hours: { theory: 120, clinical: 800 }, marks: withPractical(50, 50) },
    { code: "GNM202", year: 2, hours: { theory: 120 }, marks: theoryPaper() },
    // Mental Health practical: 50 internal + 50 council, as on the college's own student record.
    { code: "GNM203", year: 2, hours: { theory: 70, clinical: 320 }, marks: withPractical(50, 50) },
    { code: "GNM204", year: 2, hours: { theory: 70, clinical: 320 }, marks: withPractical(50, 50) },
    { code: "GNM205", year: 2, hours: { theory: 20 }, marks: [] },

    { code: "GNM301", year: 3, hours: { theory: 140, clinical: 560 }, marks: withPractical(50, 50) },
    { code: "GNM302", year: 3, hours: { theory: 90, clinical: 160 }, marks: withPractical(50, 50) },
    { code: "GNM306", year: 3, hours: { theory: 12 }, marks: [] },
    { code: "GNM303", year: 3, hours: { theory: 50 }, marks: [[IA, 50], [SCHOOL, 50]] },
    { code: "GNM304", year: 3, hours: { theory: 70 }, marks: [[IA, 50], [SCHOOL, 50]] },
    // The internship by clinical area, with the hours of the college's own student record (24 weeks).
    { code: "GNM307", year: 3, hours: { internship: 258 }, marks: [] },
    { code: "GNM308", year: 3, hours: { internship: 258 }, marks: [] },
    { code: "GNM309", year: 3, hours: { internship: 86 }, marks: [] },
    { code: "GNM310", year: 3, hours: { internship: 344 }, marks: [] },
    { code: "GNM311", year: 3, hours: { internship: 86 }, marks: [] },
  ],
};

const NEW_EXAM_TYPES = [IA_P, SCHOOL];
const LATE_FEE = { afterDays: 15, finePerDay: "10.00", maxFine: "500.00" };

const normaliseName = (s: string) => s.toLowerCase().replace(/[.\s&-]+/g, "");

type Counts = Record<string, number>;

async function main() {
  const overwrite = process.argv.includes("--overwrite");
  const dryRun = process.argv.includes("--dry-run");
  const { pool } = await import("../db");
  const conn: PoolConnection = await pool.getConnection();
  const counts: Counts = {};
  const bump = (k: string, n = 1) => (counts[k] = (counts[k] ?? 0) + n);

  const q = async <T extends RowDataPacket[]>(sql: string, params: unknown[] = []) =>
    (await conn.query<T>(sql, params))[0];
  const exec = async (sql: string, params: unknown[] = []) =>
    (await conn.query<ResultSetHeader>(sql, params))[0];

  try {
    await conn.beginTransaction();

    // --- Lookups ------------------------------------------------------------
    const masterRows = await q<RowDataPacket[]>(
      `SELECT mt.code AS type_code, mv.code, mv.value_id
         FROM master_value mv JOIN master_type mt ON mt.master_type_id = mv.master_type_id
        WHERE mt.code IN ('hour_component', 'course_type')`,
    );
    const master = (type: string, code: string): number => {
      const row = masterRows.find((r) => r.type_code === type && r.code === code);
      if (!row) throw new Error(`Missing master value ${type}.${code} — run npm run db:seed first.`);
      return Number(row.value_id);
    };

    const procCols = await q<RowDataPacket[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'procedure_master'`,
    );
    const procHasSort = procCols.some((c) => c.COLUMN_NAME === "sort_order");

    // --- Exam types -----------------------------------------------------------
    for (const name of NEW_EXAM_TYPES) {
      const found = await q<RowDataPacket[]>("SELECT exam_type_id FROM exam_type WHERE name = ?", [name]);
      if (found.length === 0) {
        await exec("INSERT INTO exam_type (name, weightage, is_active) VALUES (?, NULL, 1)", [name]);
        bump("exam_types_created");
      }
    }
    const examTypes = await q<RowDataPacket[]>("SELECT exam_type_id, name FROM exam_type");
    const examTypeId = (name: string): number => {
      const row = examTypes.find((r) => r.name === name);
      if (!row) throw new Error(`Exam type '${name}' not found.`);
      return Number(row.exam_type_id);
    };

    // Programmes need a department; reuse the department of the existing B.Sc programme.
    const programmes = await q<RowDataPacket[]>("SELECT programme_id, name, dept_id FROM programme");
    const fallbackDept =
      programmes[0]?.dept_id ??
      (await q<RowDataPacket[]>("SELECT dept_id FROM department WHERE is_active = 1 ORDER BY dept_id LIMIT 1"))[0]
        ?.dept_id;
    if (!fallbackDept) throw new Error("No department exists — create departments first.");

    for (const spec of [BSC, GNM]) {
      // --- Programme ------------------------------------------------------------
      const wanted = new Set(spec.matchNames.map(normaliseName));
      let prog = programmes.find((p) => wanted.has(normaliseName(String(p.name))));
      if (!prog) {
        const res = await exec(
          `INSERT INTO programme (dept_id, name, duration_years, total_semesters, intake_seats, is_active)
           VALUES (?, ?, ?, 0, ?, 1)`,
          [fallbackDept, spec.createName, spec.durationYears, spec.intakeSeats],
        );
        prog = { programme_id: res.insertId, name: spec.createName } as RowDataPacket;
        programmes.push(prog);
        bump(`programme_created:${spec.createName}`);
      }
      const programmeId = Number(prog.programme_id);

      // --- Courses + syllabus units + procedures ------------------------------------
      const courseIds = new Map<string, number>();
      for (const c of spec.courses) {
        const existing = await q<RowDataPacket[]>("SELECT course_id FROM course WHERE code = ?", [c.code]);
        let courseId: number;
        if (existing.length > 0) {
          courseId = Number(existing[0].course_id);
        } else {
          const res = await exec(
            `INSERT INTO course (code, title, course_type, course_type_id, is_active)
             VALUES (?, ?, ?, ?, 1)`,
            [c.code, c.title, c.type, master("course_type", c.type)],
          );
          courseId = res.insertId;
          bump("courses_created");
        }
        courseIds.set(c.code, courseId);

        if (c.units?.length) {
          const unitRows = await q<RowDataPacket[]>(
            "SELECT unit_id FROM syllabus_unit WHERE course_id = ? LIMIT 1",
            [courseId],
          );
          // Only seed units for courses that have none (never touches admin-entered units).
          if (unitRows.length === 0) {
            let n = 1;
            for (const [title, hours] of c.units) {
              await exec(
                "INSERT INTO syllabus_unit (course_id, unit_no, title, hours, is_active) VALUES (?, ?, ?, ?, 1)",
                [courseId, n++, title, hours],
              );
              bump("syllabus_units_created");
            }
          }
        }

        let order = 10;
        for (const [name, category, required] of c.procedures ?? []) {
          const found = await q<RowDataPacket[]>(
            "SELECT procedure_id FROM procedure_master WHERE course_id = ? AND name = ?",
            [courseId, name],
          );
          if (found.length === 0) {
            if (procHasSort) {
              await exec(
                `INSERT INTO procedure_master (course_id, name, category, required_count, sort_order)
                 VALUES (?, ?, ?, ?, ?)`,
                [courseId, name, category, required, order],
              );
            } else {
              await exec(
                "INSERT INTO procedure_master (course_id, name, category, required_count) VALUES (?, ?, ?, ?)",
                [courseId, name, category, required],
              );
            }
            bump("procedures_created");
          } else if (overwrite) {
            await exec("UPDATE procedure_master SET category = ?, required_count = ? WHERE procedure_id = ?", [
              category,
              required,
              found[0].procedure_id,
            ]);
            bump("procedures_updated");
          }
          order += 10;
        }
      }

      // --- Placements, hours, marks ---------------------------------------------------
      let sort = 0;
      let prevYear = 0;
      for (const p of spec.placements) {
        sort = p.year === prevYear ? sort + 10 : 10;
        prevYear = p.year;
        const courseId = courseIds.get(p.code)!;

        const ccRows = await q<RowDataPacket[]>(
          `SELECT cc_id FROM curriculum_course
            WHERE programme_id = ? AND course_id = ? AND year_no = ? AND semester_no IS NULL`,
          [programmeId, courseId, p.year],
        );
        let ccId: number;
        let isNewPlacement = false;
        if (ccRows.length > 0) {
          ccId = Number(ccRows[0].cc_id);
        } else {
          const res = await exec(
            `INSERT INTO curriculum_course (programme_id, course_id, year_no, semester_no, is_elective, sort_order, is_active)
             VALUES (?, ?, ?, NULL, 0, ?, 1)`,
            [programmeId, courseId, p.year, sort],
          );
          ccId = res.insertId;
          isNewPlacement = true;
          bump("placements_created");
        }

        for (const [component, hours] of Object.entries(p.hours) as Array<[keyof Hours, number]>) {
          const componentId = master("hour_component", component);
          const found = await q<RowDataPacket[]>(
            "SELECT id, recommended_hours FROM curriculum_hours WHERE cc_id = ? AND component_id = ?",
            [ccId, componentId],
          );
          if (found.length === 0) {
            await exec(
              "INSERT INTO curriculum_hours (cc_id, component_id, recommended_hours) VALUES (?, ?, ?)",
              [ccId, componentId, hours],
            );
            bump("hours_rows_created");
          } else if ((overwrite || isNewPlacement) && Number(found[0].recommended_hours) !== hours) {
            await exec("UPDATE curriculum_hours SET recommended_hours = ? WHERE id = ?", [hours, found[0].id]);
            bump("hours_rows_updated");
          }
        }

        let markOrder = 10;
        for (const [typeName, max] of p.marks) {
          const pass = Math.ceil((max * (p.passPct ?? 50)) / 100);
          const typeId = examTypeId(typeName);
          const found = await q<RowDataPacket[]>(
            "SELECT component_id, max_marks, pass_marks, is_active FROM assessment_component WHERE cc_id = ? AND exam_type_id = ?",
            [ccId, typeId],
          );
          if (found.length === 0) {
            await exec(
              `INSERT INTO assessment_component (cc_id, exam_type_id, max_marks, pass_marks, sort_order, is_active)
               VALUES (?, ?, ?, ?, ?, 1)`,
              [ccId, typeId, max, pass, markOrder],
            );
            bump("assessment_rows_created");
          } else if (overwrite) {
            const row = found[0];
            if (Number(row.max_marks) !== max || Number(row.pass_marks) !== pass || Number(row.is_active) !== 1) {
              await exec(
                "UPDATE assessment_component SET max_marks = ?, pass_marks = ?, sort_order = ?, is_active = 1 WHERE component_id = ?",
                [max, pass, markOrder, row.component_id],
              );
              bump("assessment_rows_updated");
            }
          }
          markOrder += 10;
        }
      }
    }

    // --- Default global late-fee rule -------------------------------------------------
    const lateRules = await q<RowDataPacket[]>(
      "SELECT rule_id FROM late_fee_rule WHERE head_id IS NULL AND is_active = 1 LIMIT 1",
    );
    if (lateRules.length === 0) {
      await exec(
        "INSERT INTO late_fee_rule (head_id, after_days, fine_per_day, max_fine, is_active) VALUES (NULL, ?, ?, ?, 1)",
        [LATE_FEE.afterDays, LATE_FEE.finePerDay, LATE_FEE.maxFine],
      );
      bump("late_fee_rules_created");
    }

    if (Object.keys(counts).length > 0) {
      await exec(
        "INSERT INTO audit_log (user_id, action, entity_name, entity_id, new_value) VALUES (NULL, ?, ?, NULL, ?)",
        [
          "seed.inc_curriculum",
          "curriculum",
          JSON.stringify({ overwrite, programmes: ["B.Sc Nursing", "GNM"], counts }),
        ],
      );
    }

    if (dryRun) {
      await conn.rollback();
      console.log("DRY RUN — rolled back.");
    } else {
      await conn.commit();
    }
    console.log(`INC curriculum seed ${dryRun ? "(dry run) " : ""}complete${overwrite ? " (overwrite)" : ""}:`);
    for (const [k, v] of Object.entries(counts).sort()) console.log(`  ${k.padEnd(36)} ${v}`);
    if (Object.keys(counts).length === 0) console.log("  nothing to do — already seeded");
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
