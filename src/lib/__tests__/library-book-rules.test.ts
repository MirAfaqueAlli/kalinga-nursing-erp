import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { readXlsx } from "../import/spreadsheet";
import {
  type BookFacts, bookKey, classInNumber, classRank, type CopyFacts, expandAccessionRange, planRegister, rangeText, readAccessions, readClasses, readPrice, readRegister,
  readRegisterFilter,
  type RegisterCopy, registerLines, registerSheet, runningNumber,
} from "../library-book-rules";
import { writeXlsx } from "../xlsx-write";

const known = {
  classes: [
    { categoryId: 1, classNo: "I", name: "Anatomy" },
    { categoryId: 2, classNo: "46", name: "Pathology" },
    { categoryId: 3, classNo: null, name: "Gifts" },
  ],
  subjects: [{ courseId: 7, code: "BSN102" }, { courseId: 8, code: "GNM 101" }],
  today: "2026-12-28",
};
const HEAD = ["Date", "Accession Number", "Copies", "Author", "Title", "Ed.", "Place & Publisher", "Year", "Class No.", "Cost", "Withdrawal No.", "ISBN", "Subjects"];
const row = (x: Partial<Record<(typeof HEAD)[number], string>>) => HEAD.map((h) => x[h] ?? "");
const read = (...rows: string[][]) => {
  const r = readRegister([["Register"], HEAD, ...rows], known);
  assert.ok(r.ok);
  return r;
};
const problem = (x: Parameters<typeof row>[0]) => read(row({ "Accession Number": "1/I/1", Title: "A book", ...x })).problems[0]?.text ?? "";

describe("accession numbers", () => {
  it("count on both numbers of the college's way", () => {
    assert.deepEqual(expandAccessionRange("91/46/1419", 3), ["91/46/1419", "92/46/1420", "93/46/1421"]);
    assert.deepEqual(expandAccessionRange("023/I/244", 2), ["023/I/244", "024/I/245"]);
  });
  it("count on the end of any other", () => {
    assert.deepEqual(expandAccessionRange("LIB-0098", 3), ["LIB-0098", "LIB-0099", "LIB-0100"]);
    assert.deepEqual(expandAccessionRange("C/46", 2), ["C/46", "C/47"]);
    assert.deepEqual(expandAccessionRange("REF-A", 1), ["REF-A"]);
    assert.deepEqual(expandAccessionRange("59 / I / 59", 1), ["59/I/59"]);
    for (const [no, n] of [["REF-A", 2], ["bad!", 1], ["1", 501], ["1", 0]] as const) assert.equal(expandAccessionRange(no, n), null);
  });
  it("know their class and running number", () => {
    assert.equal(classInNumber("91/46/1419"), "46");
    assert.equal(classInNumber("C/46"), null);
    assert.equal(runningNumber("91/46/1419"), 1419);
    assert.equal(runningNumber("REF-A"), null);
  });
  it("read a range as the register writes it", () => {
    const r = readAccessions("59/I/59 to 105/I/105", null);
    assert.ok("numbers" in r);
    assert.equal(r.numbers.length, 47);
    assert.equal(rangeText(r.numbers), "59/I/59 to 105/I/105");
    assert.deepEqual(readAccessions("C-67", null), { numbers: ["C-67"] });
    assert.deepEqual(readAccessions("C-67 - C-68", 2), { numbers: ["C-67", "C-68"] });
    assert.match((readAccessions("59/I/59 to 105/I/106", null) as { error: string }).error, /fit together/);
    assert.match((readAccessions("105/I/105 to 59/I/59", null) as { error: string }).error, /fit together/);
    assert.match((readAccessions("1/I/1 to 3/I/3", 4) as { error: string }).error, /3 copies, not 4/);
    assert.match((readAccessions("REF-A", 2) as { error: string }).error, /doesn't end/);
  });
});

describe("classes typed in lines", () => {
  it("are read with number and name", () => {
    assert.deepEqual(readClasses("I Anatomy\n\n 46.  Pathology\nXV - Sociology"), {
      classes: [{ classNo: "I", name: "Anatomy" }, { classNo: "46", name: "Pathology" }, { classNo: "XV", name: "Sociology" }],
    });
    for (const t of ["", "Anatomy", "I Anatomy\ni Surgery", "I Anatomy\nII anatomy"]) assert.ok("error" in readClasses(t), t);
  });
});

describe("the order of classes", () => {
  it("reads Roman and other numbers", () => {
    const list = ["46", "C", null, "XV", "IX", "V", "LLB", "II", "XIV"];
    assert.deepEqual(list.toSorted((a, b) => classRank(a) - classRank(b)), ["II", "V", "IX", "XIV", "XV", "46", "C", "LLB", null]);
  });
});

describe("the register from Excel", () => {
  it("takes the class from the number, and same-as-above marks", () => {
    const r = read(
      row({ Date: "05/10/1998", "Accession Number": "59/I/59 to 61/I/61", Author: "Chaurasia", Title: "Human Anatomy", "Ed.": "3rd", Year: "1995", Cost: "Rs. 1,250/-", Subjects: "bsn102, GNM101" }),
      row({ Date: "do", "Accession Number": "1/46/62", Author: "-do-", Title: '"' }),
    );
    assert.deepEqual(r.problems, []);
    const [a, b] = r.rows;
    assert.deepEqual([a.numbers.length, a.categoryId, a.book.publicationYear, a.copy.price, a.copy.acquiredOn, a.subjectIds], [3, 1, 1995, 1250, "1998-10-05", [7, 8]]);
    assert.deepEqual([b.categoryId, b.book.author, b.book.title, b.book.edition, b.copy.acquiredOn], [2, "Chaurasia", "Human Anatomy", null, "1998-10-05"]);
  });
  it("names what is wrong in a row", () => {
    assert.equal(problem({}), "");
    assert.match(problem({ Title: "" }), /title is missing/);
    assert.match(problem({ "Accession Number": "" }), /accession number is missing/);
    assert.match(problem({ "Accession Number": "1/XX/1" }), /Class XX is not in the list/);
    assert.match(problem({ "Accession Number": "C-67" }), /class is missing/);
    assert.equal(problem({ "Accession Number": "C-67", "Class No.": "gifts" }), "");
    assert.match(problem({ Year: "19995" }), /no year/);
    assert.match(problem({ Date: "1998" }), /05\/10\/1998/);
    assert.match(problem({ Date: "01/01/2027" }), /Date/);
    assert.match(problem({ Cost: "free" }), /no amount/);
    assert.match(problem({ Copies: "two" }), /must be a number/);
    assert.match(problem({ ISBN: "9780306406158" }), /ISBN/);
    assert.match(problem({ Subjects: "ABC1" }), /ABC1/);
  });
  it("finds a number used twice, and one that Excel made a date of", () => {
    const r = read(row({ "Accession Number": "1/I/1 to 3/I/3", Title: "First" }), row({ "Accession Number": "3/i/3", Title: "Second" }), row({ "Accession Number": "38630", Title: "Third", "Class No.": "I" }));
    assert.deepEqual(r.problems.map((p) => p.row), [4, 5]);
    assert.match(r.problems[0].text, /row 3 too/);
    assert.match(r.problems[1].text, /made a date/);
  });
  it("says when it is no register", () => {
    for (const sheet of [[], [["Name", "Title"]], [["Accession No."], ["1"]], [HEAD, row({})]]) assert.equal(readRegister(sheet, known).ok, false);
  });
  it("reads amounts", () => {
    for (const [t, n] of [["", null], ["45/-", 45], ["₹ 1,200.50", 1200.5], ["Rs.10", 10], ["x", "invalid"], ["-5", "invalid"], ["9999999", "invalid"]] as const) assert.equal(readPrice(t), n);
  });
});

describe("what an upload would do", () => {
  const rows = read(
    row({ "Accession Number": "1/I/1 to 2/I/2", Title: "Human Anatomy", Author: "B. D. Chaurasia" }),
    row({ "Accession Number": "1/46/3", Title: "Pathology" }),
    row({ "Accession Number": "3/I/4", Title: "Human anatomy.", Author: "BD Chaurasia", "Place & Publisher": "Delhi" }),
  ).rows;
  it("puts rows of one book together", () => {
    const p = planRegister(rows, { titleOf: new Map(), books: new Map() });
    assert.deepEqual([p.books.length, p.copies, p.skipped], [2, 4, 0]);
    assert.equal(p.books[0].facts.publisher, "Delhi");
  });
  it("leaves out what is saved, and finds a number of another book", () => {
    const have = { titleOf: new Map([["1/i/1", "Human Anatomy"], ["1/46/3", "Surgery"]]), books: new Map([[bookKey(rows[0].book), 5]]) };
    const p = planRegister(rows, have);
    assert.deepEqual([p.books.length, p.books[0].bookId, p.copies, p.skipped], [1, 5, 2, 1]);
    assert.match(p.problems[0].text, /“Surgery”/);
  });
});

describe("the register, written", () => {
  const book: BookFacts = { title: "Human Anatomy", author: "Chaurasia", edition: "3rd", volume: null, publisher: "Delhi, CBS", publicationYear: 1995, pages: "245", isbn: null, callNo: "611" };
  const copy: CopyFacts = { acquiredOn: "1998-10-05", source: "Complimentary", billNo: "5/10/2005", billDate: null, price: 45.5, withdrawn: false, withdrawalNo: null, withdrawnOn: null, rackLocation: "A1", isReference: true, remarks: null };
  const c = (accessionNo: string, more: Partial<RegisterCopy> = {}): RegisterCopy => ({ ...copy, accessionNo, bookId: 1, classNo: "I", lost: false, subjects: "BSN102", book, ...more });
  it("puts copies bought together in one line", () => {
    const lines = registerLines([c("1/I/1"), c("2/I/2"), c("3/I/3", { withdrawn: true, withdrawalNo: "4" }), c("4/I/4"), c("5/I/6"), c("6/I/7", { bookId: 2 })]);
    assert.deepEqual(lines.map((l) => rangeText(l.numbers)), ["1/I/1 to 2/I/2", "3/I/3", "4/I/4", "5/I/6", "6/I/7"]);
  });
  it("comes back the same from Excel", () => {
    const lines = registerLines([c("1/I/1"), c("2/I/2"), c("3/I/3", { withdrawn: true, withdrawalNo: "4" })]);
    const back = readRegister(readXlsx(writeXlsx(registerSheet(lines))), known);
    assert.ok(back.ok);
    assert.deepEqual(back.problems, []);
    assert.deepEqual(back.rows[0], { row: 2, numbers: ["1/I/1", "2/I/2"], categoryId: 1, book, copy, subjectIds: [7] });
    assert.equal(back.rows[1].copy.withdrawn, true);
  });
});

it("the register filter takes whole numbers and nothing else", () => {
  assert.deepEqual(readRegisterFilter({ classId: "4", from: "59", to: " 105 " }), { categoryId: 4, from: 59, to: 105 });
  assert.deepEqual(readRegisterFilter({ classId: "x", from: "-1", to: "1e9" }), { categoryId: null, from: null, to: null });
  assert.deepEqual(readRegisterFilter({}), { categoryId: null, from: null, to: null });
});
