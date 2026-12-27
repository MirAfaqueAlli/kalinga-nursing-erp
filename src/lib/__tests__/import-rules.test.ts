import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deflateRawSync } from "node:zlib";

import {
  normaliseBloodGroup,
  normaliseGender,
  normaliseMobile,
  parseDateCell,
  parseYesNo,
  prepareStaffRows,
  prepareStudentRows,
  readRecords,
  type StaffImportContext,
  type StudentImportContext,
  summariseRows,
} from "../import/import-rules";
import { parseCsv, readSpreadsheet, readXlsx, SpreadsheetError, toCsvLine } from "../import/spreadsheet";

describe("parseCsv", () => {
  it("handles quotes, commas, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFFname,address\r\n"Sahoo, P","Plot ""12"""\r\nDas,\n');
    assert.deepEqual(rows, [["name", "address"], ["Sahoo, P", 'Plot "12"'], ["Das", ""]]);
  });
  it("reads semicolon files", () => {
    assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  });
  it("round-trips through toCsvLine", () => {
    const line = toCsvLine(["a,b", 'say "hi"', "plain"]);
    assert.deepEqual(parseCsv(line), [["a,b", 'say "hi"', "plain"]]);
  });
});

/** Builds a minimal .xlsx (zip) with deflated entries. */
function makeXlsx(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(content, "utf8"));
    const nameBuf = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

describe("readXlsx", () => {
  it("reads shared strings, inline strings, numbers and gaps", () => {
    const buf = makeXlsx({
      "xl/workbook.xml": '<workbook><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml": "<sst><si><t>name</t></si><si><r><t>Priya</t></r><r><t xml:space=\"preserve\"> &amp; Co</t></r></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>dob</t></is></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3"><v>38426</v></c></row></sheetData></worksheet>',
    });
    assert.deepEqual(readXlsx(buf), [["name", "", "dob"], [], ["Priya & Co", "", "38426"]]);
    assert.deepEqual(readSpreadsheet("Students.XLSX", buf)[0], ["name", "", "dob"]);
  });
  it("rejects files that are not spreadsheets", () => {
    assert.throws(() => readSpreadsheet("a.xlsx", Buffer.from("not a zip at all, sorry")), SpreadsheetError);
    assert.throws(() => readSpreadsheet("a.xls", Buffer.from("x")), /Old Excel/);
    assert.throws(() => readSpreadsheet("a.pdf", Buffer.from("x")), SpreadsheetError);
  });
});

describe("cell readers", () => {
  it("reads dates in several forms", () => {
    assert.equal(parseDateCell("14/03/2005"), "2005-03-14");
    assert.equal(parseDateCell("1-8-2024"), "2024-08-01");
    assert.equal(parseDateCell("2024-08-01"), "2024-08-01");
    assert.equal(parseDateCell("38425"), "2005-03-14"); // Excel date number
    assert.equal(parseDateCell("38353"), "2005-01-01");
    assert.equal(parseDateCell("31/02/2005"), "invalid");
    assert.equal(parseDateCell("March 2005"), "invalid");
    assert.equal(parseDateCell(""), null);
  });
  it("reads yes/no, gender, phones and blood groups", () => {
    assert.equal(parseYesNo("Yes"), true);
    assert.equal(parseYesNo(""), false);
    assert.equal(parseYesNo("maybe"), "invalid");
    assert.equal(normaliseGender("f"), "Female");
    assert.equal(normaliseGender("X"), "invalid");
    assert.equal(normaliseMobile("+91 98765-43210"), "9876543210");
    assert.equal(normaliseMobile("9876543210.0"), "9876543210");
    assert.equal(normaliseMobile("12345"), "invalid");
    assert.equal(normaliseBloodGroup("b +ve"), "B+");
    assert.equal(normaliseBloodGroup("AB negative"), "AB-");
  });
});

describe("readRecords", () => {
  it("maps headers loosely, skips blank rows and reports missing columns", () => {
    const res = readRecords("students", [
      [],
      ["Admission No.", "Student Name", "Programme", "Batch", "Year", "Hobby"],
      ["A1", "  Priya   Sahoo ", "BSC Nursing", "2024", "2", "music"],
      ["", "", "", "", "", ""],
      ["A2", "Rita", "GNM", "2025", "1", ""],
    ]);
    assert.deepEqual(res.missingColumns, []);
    assert.deepEqual(res.unknownColumns, ["Hobby"]);
    assert.equal(res.records.length, 2);
    assert.equal(res.records[0].line, 3);
    assert.equal(res.records[0].values.name, "Priya Sahoo");
    assert.equal(res.records[1].line, 5);
    assert.deepEqual(readRecords("staff", [["name"]]).missingColumns, ["employee_code", "department", "designation", "staff_type"]);
  });
});

const sctx: StudentImportContext = {
  programmes: [
    { programmeId: 24, name: "BSC Nursing", durationYears: 4 },
    { programmeId: 44, name: "GNM", durationYears: 3 },
  ],
  batches: [
    { batchId: 35, programmeId: 24, name: "BSC Nursing 2024-2028", startYear: 2024, isActive: true },
    { batchId: 36, programmeId: 24, name: "BSC Nursing 2024-2028", startYear: 2024, isActive: false },
    { batchId: 40, programmeId: 44, name: "GNM 2025-2028", startYear: 2025, isActive: false },
    { batchId: 41, programmeId: 44, name: "GNM 2022-2025", startYear: 2022, isActive: false, isOver: true },
  ],
  sections: [{ sectionId: 7, batchId: 35, name: "A", isActive: true }],
  categories: [{ valueId: 1, code: "obc", label: "OBC" }],
  bloodGroups: [{ valueId: 2, code: "b_pos", label: "B+" }],
  religions: [{ valueId: 3, code: "hindu", label: "Hindu" }],
  relations: [{ valueId: 4, code: "father", label: "Father" }],
  existingAdmissionNos: new Set(["old/1"]),
  existingRolls: new Set(["35|r-9"]),
  loginEmails: new Set(["taken@x.in"]),
};

const srow = (line: number, values: Record<string, string>) => ({
  line,
  values: { admission_no: `A${line}`, name: `Student ${line}`, programme: "B.Sc. Nursing", batch: "2024", year_no: "2", ...values },
});

describe("prepareStudentRows", () => {
  it("accepts a good row and resolves names to ids", () => {
    const [r] = prepareStudentRows(
      [srow(2, { section: "a", category: "obc", blood_group: "B positive", religion: "hindu", guardian_name: "Ramesh", guardian_relation: "father", hosteller: "yes", dob: "14/03/2005", email: "p@x.in" })],
      sctx,
      { createLogins: true },
    );
    assert.equal(r.status, "ready", r.errors.join("; "));
    assert.equal(r.data!.programmeId, 24);
    assert.equal(r.data!.batchId, 35);
    assert.equal(r.data!.sectionId, 7);
    assert.equal(r.data!.categoryId, 1);
    assert.equal(r.data!.bloodGroup, "B+");
    assert.equal(r.data!.guardian!.relationId, 4);
    assert.equal(r.data!.isHosteller, true);
    assert.equal(r.data!.dob, "2005-03-14");
    assert.equal(r.data!.createLogin, true);
  });

  it("skips admission numbers already in the ERP", () => {
    const [r] = prepareStudentRows([srow(2, { admission_no: "OLD/1" })], sctx, { createLogins: false });
    assert.equal(r.status, "skip");
  });

  it("explains bad programmes, closed batches and years out of range", () => {
    const rows = prepareStudentRows(
      [
        srow(2, { programme: "ANM" }),
        srow(3, { programme: "GNM", batch: "2025" }),
        srow(4, { year_no: "5" }),
        srow(5, { batch: "2030" }),
        srow(6, { programme: "GNM", batch: "2022" }),
      ],
      sctx,
      { createLogins: false },
    );
    assert.match(rows[0].errors.join(), /Programme “ANM” not found/);
    assert.match(rows[1].errors.join(), /switched off/);
    assert.match(rows[2].errors.join(), /not valid for BSC Nursing \(1–4\)/);
    assert.match(rows[3].errors.join(), /Create it in Admissions/);
    assert.match(rows[4].errors.join(), /course of batch “2022” is over/);
    assert.ok(rows.every((r) => r.status === "error"));
  });

  it("catches duplicates within the file and taken roll numbers", () => {
    const rows = prepareStudentRows(
      [srow(2, { admission_no: "X", roll_no: "R-1" }), srow(3, { admission_no: "x", roll_no: "r-1" }), srow(4, { roll_no: "R-9" })],
      sctx,
      { createLogins: false },
    );
    assert.equal(rows[0].status, "ready");
    assert.match(rows[1].errors.join(), /appears twice/);
    assert.match(rows[2].errors.join(), /already used in this batch/);
  });

  it("makes no login without a free email", () => {
    const rows = prepareStudentRows(
      [srow(2, {}), srow(3, { email: "taken@x.in" }), srow(4, { email: "a@x.in" }), srow(5, { email: "A@x.in" })],
      sctx,
      { createLogins: true },
    );
    assert.deepEqual(rows.map((r) => r.data?.createLogin), [false, false, true, false]);
    assert.ok(rows.every((r) => r.status === "ready"));
  });

  it("reports bad simple values", () => {
    const [r] = prepareStudentRows(
      [srow(2, { gender: "x", dob: "31/02/2005", phone: "123", pin: "75", hosteller: "maybe", guardian_phone: "9876543210" })],
      sctx,
      { createLogins: false },
    );
    assert.equal(r.status, "error");
    assert.equal(r.errors.length, 6);
    assert.equal(summariseRows([r]).error, 1);
  });
});

const tctx: StaffImportContext = {
  departments: [{ deptId: 3, name: "Medical-Surgical Nursing" }],
  designations: [{ designationId: 6, title: "Assistant Professor" }],
  staffTypes: [
    { valueId: 10, code: "teaching", label: "Teaching Faculty" },
    { valueId: 11, code: "non_teaching", label: "Non-Teaching" },
  ],
  grantableRoles: [{ roleId: 3, name: "Faculty" }],
  allRoleNames: ["Faculty", "Super Admin", "Student"],
  existingEmployeeCodes: new Set(["e-1"]),
  loginEmails: new Set(),
};

const trow = (line: number, values: Record<string, string>) => ({
  line,
  values: {
    employee_code: `E${line}`,
    name: `Staff ${line}`,
    department: "medical surgical nursing",
    designation: "Assistant Professor",
    staff_type: "teaching",
    ...values,
  },
});

describe("prepareStaffRows", () => {
  it("accepts a good row with a login role", () => {
    const [r] = prepareStaffRows([trow(2, { email: "s@x.in", login_role: "faculty", experience_years: "12 years" })], tctx, { createLogins: true });
    assert.equal(r.status, "ready", r.errors.join("; "));
    assert.equal(r.data!.deptId, 3);
    assert.equal(r.data!.staffTypeCode, "teaching");
    assert.equal(r.data!.loginRoleId, 3);
    assert.equal(r.data!.experienceYears, 12);
  });

  it("refuses roles that may not be given", () => {
    const rows = prepareStaffRows(
      [trow(2, { email: "a@x.in", login_role: "Super Admin" }), trow(3, { email: "b@x.in", login_role: "Dean" })],
      tctx,
      { createLogins: true },
    );
    assert.match(rows[0].errors.join(), /cannot give/);
    assert.match(rows[1].errors.join(), /not found/);
  });

  it("ignores login_role when logins are not being made", () => {
    const [r] = prepareStaffRows([trow(2, { email: "a@x.in", login_role: "Dean" })], tctx, { createLogins: false });
    assert.equal(r.status, "ready");
    assert.equal(r.data!.loginRoleId, null);
  });

  it("skips existing codes and explains unknown values", () => {
    const rows = prepareStaffRows([trow(2, { employee_code: "E-1" }), trow(3, { designation: "Dean", staff_type: "Cook" })], tctx, {
      createLogins: false,
    });
    assert.equal(rows[0].status, "skip");
    assert.match(rows[1].errors.join(), /Designation “Dean” not found/);
    assert.match(rows[1].errors.join(), /Staff type “Cook” not found/);
  });
});
