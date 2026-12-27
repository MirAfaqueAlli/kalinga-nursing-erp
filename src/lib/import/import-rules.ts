/**
 * Bulk import of existing students and staff from a spreadsheet: the columns,
 * how each cell is read, and the checks on every row. Pure (no database), so
 * the loader passes in the lookups and the result can be unit tested.
 */

export type ImportKind = "students" | "staff";

export const MAX_IMPORT_ROWS = 1000;

export type ColumnDef = {
  key: string;
  header: string;
  required: boolean;
  help: string;
  example: string;
  aliases?: string[];
};

export const STUDENT_COLUMNS: ColumnDef[] = [
  { key: "admission_no", header: "admission_no", required: true, help: "The student's existing admission number. Rows whose number is already in the ERP are skipped, so the same file can be uploaded again safely.", example: "KNC/BSC/2024/001", aliases: ["admission no", "admission number", "adm no"] },
  { key: "name", header: "name", required: true, help: "Full name.", example: "Priyanka Sahoo", aliases: ["student name", "full name"] },
  { key: "programme", header: "programme", required: true, help: "Programme name as in Core → Programmes.", example: "BSC Nursing", aliases: ["program", "course"] },
  { key: "batch", header: "batch", required: true, help: "Batch name, or its start year (e.g. 2024).", example: "2024" },
  { key: "year_no", header: "year_no", required: true, help: "Year of study now: 1, 2, 3 or 4.", example: "2", aliases: ["year", "current year", "year of study"] },
  { key: "section", header: "section", required: false, help: "Section name, if the batch has sections.", example: "A" },
  { key: "roll_no", header: "roll_no", required: false, help: "Existing roll number. Left blank, the next number is given.", example: "BSC24-01", aliases: ["roll no", "roll number"] },
  { key: "gender", header: "gender", required: false, help: "Female, Male or Other (F / M also work).", example: "Female", aliases: ["sex"] },
  { key: "dob", header: "dob", required: false, help: "Date of birth as dd/mm/yyyy.", example: "14/03/2005", aliases: ["date of birth", "birth date"] },
  { key: "category", header: "category", required: false, help: "General, OBC, SC, ST or EWS.", example: "OBC", aliases: ["caste category", "social category"] },
  { key: "blood_group", header: "blood_group", required: false, help: "A+, A-, B+, B-, AB+, AB-, O+ or O-.", example: "B+", aliases: ["blood group", "blood"] },
  { key: "religion", header: "religion", required: false, help: "Religion as listed in Masters.", example: "Hindu" },
  { key: "phone", header: "phone", required: false, help: "10-digit mobile number.", example: "9876543210", aliases: ["mobile", "mobile no", "phone no", "contact"] },
  { key: "email", header: "email", required: false, help: "Needed to create the student's login.", example: "priyanka@example.com", aliases: ["email id", "e-mail", "mail"] },
  { key: "father_name", header: "father_name", required: false, help: "", example: "Ramesh Sahoo", aliases: ["father", "father's name", "fathers name"] },
  { key: "mother_name", header: "mother_name", required: false, help: "", example: "Sabita Sahoo", aliases: ["mother", "mother's name", "mothers name"] },
  { key: "guardian_name", header: "guardian_name", required: false, help: "Main contact person.", example: "Ramesh Sahoo", aliases: ["guardian", "guardian's name"] },
  { key: "guardian_relation", header: "guardian_relation", required: false, help: "Father, Mother, Legal Guardian, Sibling and so on.", example: "Father", aliases: ["relation", "guardian relation"] },
  { key: "guardian_phone", header: "guardian_phone", required: false, help: "10-digit mobile number.", example: "9437012345", aliases: ["guardian mobile", "guardian phone no", "parent phone"] },
  { key: "address", header: "address", required: false, help: "House, street, village.", example: "Plot 12, Patia", aliases: ["permanent address", "address line"] },
  { key: "district", header: "district", required: false, help: "", example: "Khordha" },
  { key: "state", header: "state", required: false, help: "", example: "Odisha" },
  { key: "pin", header: "pin", required: false, help: "6-digit PIN code.", example: "751024", aliases: ["pincode", "pin code", "postal code"] },
  { key: "admission_date", header: "admission_date", required: false, help: "dd/mm/yyyy.", example: "01/08/2024", aliases: ["date of admission", "admitted on"] },
  { key: "council_enrollment_no", header: "registration_no", required: false, help: "Registration number, if any.", example: "", aliases: ["registration no", "reg no", "council_enrollment_no", "council no", "inc no", "snc no", "council enrollment no"] },
  { key: "hosteller", header: "hosteller", required: false, help: "Yes or No. Blank means No.", example: "Yes", aliases: ["hostel", "is hosteller"] },
];

export const STAFF_COLUMNS: ColumnDef[] = [
  { key: "employee_code", header: "employee_code", required: true, help: "The staff member's employee code. Rows whose code is already in the ERP are skipped.", example: "KNC-T-014", aliases: ["employee code", "emp code", "emp id", "staff code"] },
  { key: "name", header: "name", required: true, help: "Full name.", example: "Dr. Sasmita Nayak", aliases: ["staff name", "full name"] },
  { key: "department", header: "department", required: true, help: "Department name as in Core → Departments.", example: "Medical-Surgical Nursing", aliases: ["dept"] },
  { key: "designation", header: "designation", required: true, help: "Designation as in Staff → Designations.", example: "Associate Professor", aliases: ["post", "position"] },
  { key: "staff_type", header: "staff_type", required: true, help: "Teaching Faculty, Clinical Instructor, Non-Teaching, Administrative or Support Staff.", example: "Teaching Faculty", aliases: ["staff type", "type"] },
  { key: "gender", header: "gender", required: false, help: "Female, Male or Other.", example: "Female", aliases: ["sex"] },
  { key: "dob", header: "dob", required: false, help: "Date of birth as dd/mm/yyyy.", example: "02/11/1984", aliases: ["date of birth", "birth date"] },
  { key: "phone", header: "phone", required: false, help: "10-digit mobile number.", example: "9861012345", aliases: ["mobile", "mobile no", "phone no", "contact"] },
  { key: "email", header: "email", required: false, help: "Needed to create the staff member's login.", example: "sasmita@example.com", aliases: ["email id", "e-mail", "mail"] },
  { key: "address", header: "address", required: false, help: "", example: "Nayapalli, Bhubaneswar" },
  { key: "join_date", header: "join_date", required: false, help: "dd/mm/yyyy.", example: "15/07/2019", aliases: ["date of joining", "joining date", "doj"] },
  { key: "council_reg_no", header: "council_reg_no", required: false, help: "Nursing council registration, for teaching staff.", example: "", aliases: ["council registration no", "registration no"] },
  { key: "specialization", header: "specialization", required: false, help: "", example: "Medical-Surgical Nursing", aliases: ["speciality", "specialty"] },
  { key: "experience_years", header: "experience_years", required: false, help: "Whole years of experience before joining; years here are added by themselves.", example: "12", aliases: ["experience", "years of experience"] },
  { key: "login_role", header: "login_role", required: false, help: "Role for the login, e.g. Faculty, HOD, Accountant, Office Staff. Needed only if logins are being created.", example: "Faculty", aliases: ["role"] },
];

export function columnsFor(kind: ImportKind): ColumnDef[] {
  return kind === "students" ? STUDENT_COLUMNS : STAFF_COLUMNS;
}

/** "Admission No." → "admissionno"; matches headers and names loosely. */
function headerKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export type SheetRecord = { line: number; values: Record<string, string> };

export type SheetReadResult = {
  records: SheetRecord[];
  missingColumns: string[];
  unknownColumns: string[];
};

/**
 * Finds the header row (the first non-blank row), maps its headers to known
 * columns, and returns one record per non-blank row after it. `line` is the
 * row number as shown in Excel.
 */
export function readRecords(kind: ImportKind, rows: string[][]): SheetReadResult {
  const cols = columnsFor(kind);
  const isBlank = (r: string[]) => r.every((c) => !(c ?? "").trim());
  const headerIdx = rows.findIndex((r) => !isBlank(r));
  if (headerIdx < 0) {
    return { records: [], missingColumns: cols.filter((c) => c.required).map((c) => c.header), unknownColumns: [] };
  }

  const lookup = new Map<string, string>();
  for (const c of cols) {
    lookup.set(headerKey(c.header), c.key);
    for (const a of c.aliases ?? []) lookup.set(headerKey(a), c.key);
  }

  const index = new Map<string, number>();
  const unknownColumns: string[] = [];
  rows[headerIdx].forEach((raw, i) => {
    const h = (raw ?? "").trim();
    if (!h) return;
    const key = lookup.get(headerKey(h));
    if (key && !index.has(key)) index.set(key, i);
    else if (!key) unknownColumns.push(h);
  });

  const missingColumns = cols.filter((c) => c.required && !index.has(c.key)).map((c) => c.header);

  const records: SheetRecord[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (isBlank(row)) continue;
    const values: Record<string, string> = {};
    for (const [key, i] of index) values[key] = (row[i] ?? "").replace(/\s+/g, " ").trim();
    records.push({ line: r + 1, values });
  }
  return { records, missingColumns, unknownColumns };
}

// ---------------------------------------------------------------------------
// Cell readers
// ---------------------------------------------------------------------------

function isRealDate(y: number, m: number, d: number): boolean {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Reads a date typed as dd/mm/yyyy (also with - or .), yyyy-mm-dd, or an
 * Excel date number. Returns yyyy-mm-dd, null when blank, or "invalid".
 */
export function parseDateCell(raw: string): string | null | "invalid" {
  const v = raw.trim();
  if (!v) return null;

  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isRealDate(y, mo, d) ? iso(y, mo, d) : "invalid";
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(v);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isRealDate(y, mo, d) ? iso(y, mo, d) : "invalid";
  }
  // Excel stores dates as days since 30/12/1899.
  if (/^\d{4,5}(\.\d+)?$/.test(v)) {
    const serial = Math.floor(Number(v));
    if (serial >= 2 && serial <= 73050) {
      const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
    }
  }
  return "invalid";
}

/** yes / y / true / 1 → true; no / n / false / 0 / blank → false. */
export function parseYesNo(raw: string): boolean | "invalid" {
  const v = raw.trim().toLowerCase();
  if (!v || ["no", "n", "false", "0"].includes(v)) return false;
  if (["yes", "y", "true", "1"].includes(v)) return true;
  return "invalid";
}

export function normaliseGender(raw: string): "Female" | "Male" | "Other" | null | "invalid" {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (["f", "female", "girl", "woman"].includes(v)) return "Female";
  if (["m", "male", "boy", "man"].includes(v)) return "Male";
  if (["o", "other", "others", "transgender", "t"].includes(v)) return "Other";
  return "invalid";
}

/** Indian mobile: 10 digits starting 6–9, with optional +91 / 91 / 0. */
export function normaliseMobile(raw: string): string | null | "invalid" {
  const v = raw.replace(/[\s()-]/g, "");
  if (!v) return null;
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(v.replace(/\.0$/, ""));
  return m ? m[1] : "invalid";
}

export function normaliseEmail(raw: string): string | null | "invalid" {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 255 ? v : "invalid";
}

/** "B positive", "b +ve", "B+" → "B+". */
export function normaliseBloodGroup(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/(POSITIVE|POS|\+VE|VE\+)$/, "+")
    .replace(/(NEGATIVE|NEG|-VE|VE-)$/, "-");
}

type MasterOption = { valueId: number; code: string; label: string };

function findMaster(options: MasterOption[], raw: string): MasterOption | null {
  const k = headerKey(raw);
  return options.find((o) => headerKey(o.label) === k || headerKey(o.code) === k) ?? null;
}

// ---------------------------------------------------------------------------
// Row checks
// ---------------------------------------------------------------------------

export type RowStatus = "ready" | "skip" | "error";

export type PreparedRow<T> = {
  line: number;
  /** Admission no / employee code as typed. */
  key: string;
  name: string;
  status: RowStatus;
  errors: string[];
  notes: string[];
  data: T | null;
};

export type StudentImportData = {
  admissionNo: string;
  name: string;
  programmeId: number;
  batchId: number;
  sectionId: number | null;
  yearNo: number;
  rollNo: string | null;
  gender: string | null;
  dob: string | null;
  categoryId: number | null;
  categoryLabel: string | null;
  bloodGroupId: number | null;
  bloodGroup: string | null;
  religionId: number | null;
  phone: string | null;
  email: string | null;
  fatherName: string | null;
  motherName: string | null;
  guardian: { name: string; relationId: number | null; relation: string | null; phone: string | null } | null;
  address: { line1: string | null; district: string | null; state: string | null; pin: string | null } | null;
  admissionDate: string | null;
  councilEnrollmentNo: string | null;
  isHosteller: boolean;
  /** A login will be made (and its details emailed). */
  createLogin: boolean;
};

export type StudentImportContext = {
  programmes: Array<{ programmeId: number; name: string; durationYears: number }>;
  batches: Array<{ batchId: number; programmeId: number; name: string; startYear: number; isActive: boolean; isOver?: boolean }>;
  sections: Array<{ sectionId: number; batchId: number; name: string; isActive: boolean }>;
  categories: MasterOption[];
  bloodGroups: MasterOption[];
  religions: MasterOption[];
  relations: MasterOption[];
  /** Lower-cased admission numbers already in the ERP. */
  existingAdmissionNos: Set<string>;
  /** `${batchId}|${lower-cased roll no}` already used. */
  existingRolls: Set<string>;
  /** Lower-cased emails already used by a login. */
  loginEmails: Set<string>;
};

const MAX_LEN = { name: 255, admissionNo: 50, rollNo: 50, council: 100, address: 255, place: 100 };

function tooLong(value: string, max: number, label: string, errors: string[]) {
  if (value.length > max) errors.push(`${label} is too long (${max} characters at most).`);
}

export function prepareStudentRows(
  records: SheetRecord[],
  ctx: StudentImportContext,
  opts: { createLogins: boolean },
): PreparedRow<StudentImportData>[] {
  const seenAdmission = new Set<string>();
  const seenRoll = new Set<string>();
  const seenEmail = new Set<string>();

  return records.map(({ line, values: v }) => {
    const errors: string[] = [];
    const notes: string[] = [];
    const get = (k: string) => v[k] ?? "";
    const admissionNo = get("admission_no");
    const name = get("name");
    const row = (status: RowStatus, data: StudentImportData | null): PreparedRow<StudentImportData> => ({
      line,
      key: admissionNo,
      name,
      status,
      errors,
      notes,
      data,
    });

    if (!admissionNo) errors.push("Admission no is missing.");
    if (!name) errors.push("Name is missing.");
    tooLong(admissionNo, MAX_LEN.admissionNo, "Admission no", errors);
    tooLong(name, MAX_LEN.name, "Name", errors);

    const admKey = admissionNo.toLowerCase();
    if (admissionNo && ctx.existingAdmissionNos.has(admKey)) {
      notes.push("Already in the ERP; this row is skipped.");
      return row("skip", null);
    }
    if (admissionNo && seenAdmission.has(admKey)) {
      errors.push("This admission no appears twice in the file.");
    }
    if (admissionNo) seenAdmission.add(admKey);

    // Programme and batch
    const progRaw = get("programme");
    const prog = progRaw
      ? ctx.programmes.find((p) => headerKey(p.name) === headerKey(progRaw)) ?? null
      : null;
    if (!progRaw) errors.push("Programme is missing.");
    else if (!prog) errors.push(`Programme “${progRaw}” not found. Use: ${ctx.programmes.map((p) => p.name).join(", ")}.`);

    let batchId: number | null = null;
    const batchRaw = get("batch");
    if (!batchRaw) errors.push("Batch is missing.");
    else if (prog) {
      const inProg = ctx.batches.filter((b) => b.programmeId === prog.programmeId);
      const byYear = /^\d{4}$/.test(batchRaw);
      const matches = inProg.filter((b) =>
        byYear ? b.startYear === Number(batchRaw) : headerKey(b.name) === headerKey(batchRaw),
      );
      const active = matches.filter((b) => b.isActive);
      if (active.length === 1) batchId = active[0].batchId;
      else if (active.length > 1) errors.push(`More than one open batch matches “${batchRaw}”. Use the batch's full name.`);
      else if (matches.some((b) => b.isOver)) errors.push(`The course of batch “${batchRaw}” is over, so no student can be added.`);
      else if (matches.length > 0) errors.push(`Batch “${batchRaw}” is switched off. Switch it on in Admissions → Batches first.`);
      else errors.push(`No ${prog.name} batch “${batchRaw}”. Create it in Admissions → Batches first.`);
    }

    // Year of study
    const yearRaw = get("year_no");
    const yearNo = Number(yearRaw.replace(/^(year|yr)\s*/i, "").replace(/(st|nd|rd|th)\s*(year)?$/i, ""));
    if (!yearRaw) errors.push("Year of study is missing.");
    else if (!Number.isInteger(yearNo) || yearNo < 1 || (prog && yearNo > prog.durationYears)) {
      errors.push(`Year of study “${yearRaw}” is not valid${prog ? ` for ${prog.name} (1–${prog.durationYears})` : ""}.`);
    }

    // Section
    let sectionId: number | null = null;
    const sectionRaw = get("section");
    if (sectionRaw && batchId) {
      const sec = ctx.sections.find(
        (s) => s.batchId === batchId && s.isActive && headerKey(s.name) === headerKey(sectionRaw),
      );
      if (sec) sectionId = sec.sectionId;
      else errors.push(`Section “${sectionRaw}” not found in this batch.`);
    }

    // Roll number
    const rollNo = get("roll_no") || null;
    if (rollNo) {
      tooLong(rollNo, MAX_LEN.rollNo, "Roll no", errors);
      if (batchId) {
        const rk = `${batchId}|${rollNo.toLowerCase()}`;
        if (ctx.existingRolls.has(rk)) errors.push(`Roll no ${rollNo} is already used in this batch.`);
        else if (seenRoll.has(rk)) errors.push(`Roll no ${rollNo} appears twice in the file for this batch.`);
        seenRoll.add(rk);
      }
    } else {
      notes.push("No roll no: the next number will be given.");
    }

    // Simple fields
    const gender = normaliseGender(get("gender"));
    if (gender === "invalid") errors.push(`Gender “${get("gender")}” should be Female, Male or Other.`);

    const dob = parseDateCell(get("dob"));
    if (dob === "invalid") errors.push(`Date of birth “${get("dob")}” should be dd/mm/yyyy.`);

    const admissionDate = parseDateCell(get("admission_date"));
    if (admissionDate === "invalid") errors.push(`Admission date “${get("admission_date")}” should be dd/mm/yyyy.`);

    const catRaw = get("category");
    const cat = catRaw ? findMaster(ctx.categories, catRaw) : null;
    if (catRaw && !cat) errors.push(`Category “${catRaw}” not found. Use: ${ctx.categories.map((c) => c.label).join(", ")}.`);

    const bgRaw = get("blood_group");
    const bg = bgRaw ? ctx.bloodGroups.find((b) => b.label === normaliseBloodGroup(bgRaw)) ?? null : null;
    if (bgRaw && !bg) errors.push(`Blood group “${bgRaw}” not recognised.`);

    const relRaw = get("religion");
    const rel = relRaw ? findMaster(ctx.religions, relRaw) : null;
    if (relRaw && !rel) errors.push(`Religion “${relRaw}” not found in Masters.`);

    const phone = normaliseMobile(get("phone"));
    if (phone === "invalid") errors.push(`Phone “${get("phone")}” is not a 10-digit mobile number.`);

    const email = normaliseEmail(get("email"));
    if (email === "invalid") errors.push(`Email “${get("email")}” is not valid.`);

    // Guardian
    const gName = get("guardian_name");
    const gRelRaw = get("guardian_relation");
    const gRel = gRelRaw ? findMaster(ctx.relations, gRelRaw) : null;
    if (gRelRaw && !gRel) errors.push(`Guardian relation “${gRelRaw}” not found. Use: ${ctx.relations.map((r) => r.label).join(", ")}.`);
    const gPhone = normaliseMobile(get("guardian_phone"));
    if (gPhone === "invalid") errors.push(`Guardian phone “${get("guardian_phone")}” is not a 10-digit mobile number.`);
    if (!gName && (gRelRaw || get("guardian_phone"))) errors.push("Guardian name is missing.");

    // Address
    const pin = get("pin").replace(/\s+/g, "").replace(/\.0$/, "");
    if (pin && !/^\d{6}$/.test(pin)) errors.push(`PIN “${get("pin")}” should be 6 digits.`);
    for (const [k, label] of [["address", "Address"], ["district", "District"], ["state", "State"]] as const) {
      tooLong(get(k), k === "address" ? MAX_LEN.address : MAX_LEN.place, label, errors);
    }
    tooLong(get("council_enrollment_no"), MAX_LEN.council, "Registration no", errors);

    const hosteller = parseYesNo(get("hosteller"));
    if (hosteller === "invalid") errors.push(`Hosteller “${get("hosteller")}” should be Yes or No.`);

    // Login
    let createLogin = false;
    if (opts.createLogins) {
      if (!email || email === "invalid") {
        if (!email) notes.push("No email, so no login is made. Add one later from the student's page.");
      } else if (ctx.loginEmails.has(email)) {
        notes.push("This email is already used by another login, so no login is made.");
      } else if (seenEmail.has(email)) {
        notes.push("This email is used by an earlier row, so no login is made for this one.");
      } else {
        createLogin = true;
      }
    }
    if (email && email !== "invalid") seenEmail.add(email);

    if (errors.length > 0 || !prog || !batchId) return row("error", null);

    return row("ready", {
      admissionNo,
      name,
      programmeId: prog.programmeId,
      batchId,
      sectionId,
      yearNo,
      rollNo,
      gender: gender as StudentImportData["gender"],
      dob: dob as string | null,
      categoryId: cat?.valueId ?? null,
      categoryLabel: cat?.label ?? null,
      bloodGroupId: bg?.valueId ?? null,
      bloodGroup: bg?.label ?? null,
      religionId: rel?.valueId ?? null,
      phone: phone as string | null,
      email: email as string | null,
      fatherName: get("father_name") || null,
      motherName: get("mother_name") || null,
      guardian: gName
        ? { name: gName, relationId: gRel?.valueId ?? null, relation: gRel?.label ?? null, phone: gPhone as string | null }
        : null,
      address:
        get("address") || get("district") || get("state") || pin
          ? { line1: get("address") || null, district: get("district") || null, state: get("state") || null, pin: pin || null }
          : null,
      admissionDate: admissionDate as string | null,
      councilEnrollmentNo: get("council_enrollment_no") || null,
      isHosteller: hosteller === true,
      createLogin,
    });
  });
}

export type StaffImportData = {
  employeeCode: string;
  name: string;
  deptId: number;
  designationId: number;
  staffTypeId: number;
  staffTypeCode: string;
  gender: string | null;
  dob: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  joinDate: string | null;
  councilRegNo: string | null;
  specialization: string | null;
  experienceYears: number;
  /** Set when a login will be made with this role. */
  loginRoleId: number | null;
};

export type StaffImportContext = {
  departments: Array<{ deptId: number; name: string }>;
  designations: Array<{ designationId: number; title: string }>;
  staffTypes: MasterOption[];
  /** Roles the person importing may give (Student and Super Admin excluded). */
  grantableRoles: Array<{ roleId: number; name: string }>;
  /** All active role names, to tell "not allowed" from "not found". */
  allRoleNames: string[];
  existingEmployeeCodes: Set<string>;
  loginEmails: Set<string>;
};

const FACULTY_TYPES = new Set(["teaching", "clinical_instructor"]);

export function isFacultyStaffType(code: string): boolean {
  return FACULTY_TYPES.has(code);
}

export function prepareStaffRows(
  records: SheetRecord[],
  ctx: StaffImportContext,
  opts: { createLogins: boolean },
): PreparedRow<StaffImportData>[] {
  const seenCode = new Set<string>();
  const seenEmail = new Set<string>();

  return records.map(({ line, values: v }) => {
    const errors: string[] = [];
    const notes: string[] = [];
    const get = (k: string) => v[k] ?? "";
    const employeeCode = get("employee_code");
    const name = get("name");
    const row = (status: RowStatus, data: StaffImportData | null): PreparedRow<StaffImportData> => ({
      line,
      key: employeeCode,
      name,
      status,
      errors,
      notes,
      data,
    });

    if (!employeeCode) errors.push("Employee code is missing.");
    if (!name) errors.push("Name is missing.");
    tooLong(employeeCode, 50, "Employee code", errors);
    tooLong(name, MAX_LEN.name, "Name", errors);

    const codeKey = employeeCode.toLowerCase();
    if (employeeCode && ctx.existingEmployeeCodes.has(codeKey)) {
      notes.push("Already in the ERP; this row is skipped.");
      return row("skip", null);
    }
    if (employeeCode && seenCode.has(codeKey)) errors.push("This employee code appears twice in the file.");
    if (employeeCode) seenCode.add(codeKey);

    const deptRaw = get("department");
    const dept = deptRaw ? ctx.departments.find((d) => headerKey(d.name) === headerKey(deptRaw)) ?? null : null;
    if (!deptRaw) errors.push("Department is missing.");
    else if (!dept) errors.push(`Department “${deptRaw}” not found. Use: ${ctx.departments.map((d) => d.name).join(", ")}.`);

    const desRaw = get("designation");
    const des = desRaw ? ctx.designations.find((d) => headerKey(d.title) === headerKey(desRaw)) ?? null : null;
    if (!desRaw) errors.push("Designation is missing.");
    else if (!des) errors.push(`Designation “${desRaw}” not found. Use: ${ctx.designations.map((d) => d.title).join(", ")}.`);

    const typeRaw = get("staff_type");
    const type = typeRaw ? findMaster(ctx.staffTypes, typeRaw) : null;
    if (!typeRaw) errors.push("Staff type is missing.");
    else if (!type) errors.push(`Staff type “${typeRaw}” not found. Use: ${ctx.staffTypes.map((t) => t.label).join(", ")}.`);

    const gender = normaliseGender(get("gender"));
    if (gender === "invalid") errors.push(`Gender “${get("gender")}” should be Female, Male or Other.`);
    const dob = parseDateCell(get("dob"));
    if (dob === "invalid") errors.push(`Date of birth “${get("dob")}” should be dd/mm/yyyy.`);
    const joinDate = parseDateCell(get("join_date"));
    if (joinDate === "invalid") errors.push(`Joining date “${get("join_date")}” should be dd/mm/yyyy.`);
    const phone = normaliseMobile(get("phone"));
    if (phone === "invalid") errors.push(`Phone “${get("phone")}” is not a 10-digit mobile number.`);
    const email = normaliseEmail(get("email"));
    if (email === "invalid") errors.push(`Email “${get("email")}” is not valid.`);
    tooLong(get("address"), 500, "Address", errors);
    tooLong(get("council_reg_no"), 100, "Council reg no", errors);
    tooLong(get("specialization"), 150, "Specialization", errors);

    const expRaw = get("experience_years").replace(/\s*(years?|yrs?)$/i, "");
    const experienceYears = expRaw ? Number(expRaw) : 0;
    if (expRaw && (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 60)) {
      errors.push(`Experience “${get("experience_years")}” should be whole years (0–60).`);
    }

    let loginRoleId: number | null = null;
    const roleRaw = get("login_role");
    if (opts.createLogins) {
      if (!email || email === "invalid") {
        if (!email) notes.push("No email, so no login is made.");
      } else if (!roleRaw) {
        notes.push("No login_role given, so no login is made.");
      } else {
        const r = ctx.grantableRoles.find((g) => headerKey(g.name) === headerKey(roleRaw));
        if (!r) {
          errors.push(
            ctx.allRoleNames.some((n) => headerKey(n) === headerKey(roleRaw))
              ? `You cannot give the “${roleRaw}” role.`
              : `Role “${roleRaw}” not found. Use: ${ctx.grantableRoles.map((g) => g.name).join(", ")}.`,
          );
        } else if (ctx.loginEmails.has(email)) {
          notes.push("This email is already used by another login, so no login is made.");
        } else if (seenEmail.has(email)) {
          notes.push("This email is used by an earlier row, so no login is made for this one.");
        } else {
          loginRoleId = r.roleId;
        }
      }
    }
    if (email && email !== "invalid") seenEmail.add(email);

    if (errors.length > 0 || !dept || !des || !type) return row("error", null);

    return row("ready", {
      employeeCode,
      name,
      deptId: dept.deptId,
      designationId: des.designationId,
      staffTypeId: type.valueId,
      staffTypeCode: type.code,
      gender: gender as string | null,
      dob: dob as string | null,
      phone: phone as string | null,
      email: email as string | null,
      address: get("address") || null,
      joinDate: joinDate as string | null,
      councilRegNo: get("council_reg_no") || null,
      specialization: get("specialization") || null,
      experienceYears,
      loginRoleId,
    });
  });
}

export function summariseRows(rows: Array<{ status: RowStatus }>): Record<RowStatus, number> {
  const out: Record<RowStatus, number> = { ready: 0, skip: 0, error: 0 };
  for (const r of rows) out[r.status] += 1;
  return out;
}
