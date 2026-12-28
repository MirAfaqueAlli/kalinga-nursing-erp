import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  chargeableDaysLate,
  computeDueDate,
  deskDateError,
  formatRupees,
  isFinedMemberType,
  isHoldExpired,
  isValidIsbn,
  issueBlockReason,
  likePattern,
  lostBookChargePaise,
  manualCopyStatusError,
  normaliseIsbn,
  overdueFinePaise,
  renewBlockReason,
  reserveBlockReason,
  resolveLoanRule,
  isDueSoon,
  monthsBefore,
  outFlags,
  outFor,
} from "../library-rules";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";

describe("loan rules", () => {
  it("uses the setting per member type and falls back to defaults", () => {
    const setting = { student: { maxBooks: 3, loanDays: 7, maxRenewals: 0 } };
    assert.deepEqual(resolveLoanRule("student", setting), { maxBooks: 3, loanDays: 7, maxRenewals: 0 });
    assert.deepEqual(resolveLoanRule("staff", setting), { maxBooks: 5, loanDays: null, maxRenewals: 2 });
    assert.deepEqual(resolveLoanRule("student", null), { maxBooks: 3, loanDays: null, maxRenewals: 1 });
    assert.deepEqual(resolveLoanRule("student", { student: { maxBooks: "x", loanDays: 0 } }), {
      maxBooks: 3,
      loanDays: null,
      maxRenewals: 1,
    });
  });

  it("lets a member's own limit override the book count", () => {
    assert.equal(resolveLoanRule("student", null, 4).maxBooks, 4);
    assert.equal(resolveLoanRule("student", null, 0).maxBooks, 3);
  });

  it("moves a due date off Sundays and closed days", () => {
    // 19 Dec 2026 is a Saturday: +14 → Sat 2 Jan 2027
    assert.equal(computeDueDate("2026-12-19", 14), "2027-01-02");
    // +8 → Sun 27 Dec → Mon 28 Dec
    assert.equal(computeDueDate("2026-12-19", 8), "2026-12-28");
    assert.equal(computeDueDate("2026-12-19", 8, new Set(["2026-12-28"])), "2026-12-29");
    assert.equal(computeDueDate("2026-12-19", null), null);
  });

  it("blocks issue for blocked, overdue or full members", () => {
    const rule = { maxBooks: 2, loanDays: 14, maxRenewals: 1 };
    const ok = { status: "active", activeLoans: 1, overdueLoans: 0 };
    const opts = { blockWhenOverdue: true };
    assert.equal(issueBlockReason(ok, rule, opts), null);
    assert.match(issueBlockReason({ ...ok, status: "blocked" }, rule, opts)!, /blocked/);
    assert.match(issueBlockReason({ ...ok, overdueLoans: 1 }, rule, opts)!, /overdue book first/);
    assert.equal(issueBlockReason({ ...ok, overdueLoans: 1 }, rule, { blockWhenOverdue: false }), null);
    assert.match(issueBlockReason({ ...ok, activeLoans: 2 }, rule, opts)!, /2 books at a time/);
  });
});

describe("renewals and reservations", () => {
  const base = { status: "issued", dueOn: "2026-12-25", renewCount: 0, maxRenewals: 1, loanDays: 14 as number | null, mayBorrow: true, todayIso: "2026-12-19", othersWaiting: false };

  it("renews a loan that is on time and under the limit", () => {
    assert.equal(renewBlockReason(base), null);
  });

  it("refuses overdue, over-limit, contested or returned loans", () => {
    assert.match(renewBlockReason({ ...base, dueOn: "2026-12-18" })!, /Overdue/);
    assert.match(renewBlockReason({ ...base, renewCount: 1 })!, /limit 1/);
    assert.match(renewBlockReason({ ...base, maxRenewals: 0 })!, /not allowed/);
    assert.match(renewBlockReason({ ...base, othersWaiting: true })!, /waiting/);
    assert.match(renewBlockReason({ ...base, status: "returned" })!, /on loan/);
    assert.match(renewBlockReason({ ...base, mayBorrow: false })!, /can't borrow/);
    assert.match(renewBlockReason({ ...base, loanDays: null })!, /No number of days/);
  });

  const r = {
    memberStatus: "active",
    availableCopies: 0,
    loanableCopies: 2,
    activeReservations: 0,
    maxReservations: 2,
    alreadyReserved: false,
    alreadyBorrowed: false,
  };

  it("allows a reservation only when every loanable copy is out", () => {
    assert.equal(reserveBlockReason(r), null);
    assert.match(reserveBlockReason({ ...r, availableCopies: 1 })!, /on the shelf/);
    assert.match(reserveBlockReason({ ...r, loanableCopies: 0 })!, /no copies/);
    assert.match(reserveBlockReason({ ...r, alreadyBorrowed: true })!, /already have/);
    assert.match(reserveBlockReason({ ...r, alreadyReserved: true })!, /already reserved/);
    assert.match(reserveBlockReason({ ...r, activeReservations: 2 })!, /2 reservations/);
    assert.match(reserveBlockReason({ ...r, memberStatus: "blocked" })!, /blocked/);
  });

  it("expires a ready hold after its date", () => {
    assert.equal(isHoldExpired("ready", "2026-12-18", "2026-12-19"), true);
    assert.equal(isHoldExpired("ready", "2026-12-19", "2026-12-19"), false);
    assert.equal(isHoldExpired("pending", "2026-12-01", "2026-12-19"), false);
  });
});

describe("the desk", () => {
  it("takes an earlier day, not a future or impossible one", () => {
    const given = { date: "2026-10-05", why: "too early" };
    assert.equal(deskDateError("2026-10-05", "2026-12-28", given), null);
    assert.equal(deskDateError("2026-12-28", "2026-12-28", null), null);
    assert.equal(deskDateError("2026-10-04", "2026-12-28", given), "too early");
    assert.match(deskDateError("2026-12-29", "2026-12-28", null)!, /future/);
    for (const x of ["", "2026-02-31", "05/10/2026", "0026-10-05"]) assert.match(deskDateError(x, "2026-12-28", null)!, /real date/);
  });
});

describe("fines", () => {
  it("counts late days after the grace period", () => {
    assert.equal(chargeableDaysLate("2026-12-10", "2026-12-19", 0), 9);
    assert.equal(chargeableDaysLate("2026-12-10", "2026-12-19", 2), 7);
    assert.equal(chargeableDaysLate("2026-12-10", "2026-12-11", 2), 0);
    assert.equal(chargeableDaysLate("2026-12-20", "2026-12-19", 0), 0);
    assert.equal(chargeableDaysLate(null, "2026-12-19", 0), 0);
  });

  it("computes the fine in paise with an optional cap", () => {
    assert.equal(overdueFinePaise(9, 2, 0), 1800);
    assert.equal(overdueFinePaise(9, 1.5, 0), 1350);
    assert.equal(overdueFinePaise(100, 2, 50), 5000);
    assert.equal(overdueFinePaise(0, 2, 0), 0);
    assert.equal(overdueFinePaise(5, 0, 0), 0);
  });

  it("charges the copy price for a lost book, else the default", () => {
    assert.equal(lostBookChargePaise("450.50", 500), 45050);
    assert.equal(lostBookChargePaise(null, 500), 50000);
    assert.equal(lostBookChargePaise("0", 300), 30000);
  });

  it("fines only the configured member types", () => {
    assert.equal(isFinedMemberType("student", ["student"]), true);
    assert.equal(isFinedMemberType("staff", ["student"]), false);
    assert.equal(isFinedMemberType("staff", ["student", "staff"]), true);
    assert.equal(isFinedMemberType("student", null), true);
  });

  it("formats rupees the Indian way", () => {
    assert.equal(formatRupees(123456.5), "₹1,23,456.50");
  });
});

describe("catalog", () => {
  it("validates ISBN-10 and ISBN-13 check digits", () => {
    assert.equal(normaliseIsbn(" 978-0-306-40615-7 "), "9780306406157");
    assert.equal(isValidIsbn("9780306406157"), true);
    assert.equal(isValidIsbn("9780306406158"), false);
    assert.equal(isValidIsbn("0306406152"), true);
    assert.equal(isValidIsbn("080442957X"), true);
    assert.equal(isValidIsbn("12345"), false);
  });

  it("only allows manual status changes between shelf states", () => {
    assert.equal(manualCopyStatusError("available", "damaged"), null);
    assert.equal(manualCopyStatusError("damaged", "available"), null);
    assert.match(manualCopyStatusError("issued", "lost")!, /on loan/);
    assert.match(manualCopyStatusError("on_hold", "available")!, /reservation/);
    assert.match(manualCopyStatusError("available", "issued")!, /valid/);
    assert.match(manualCopyStatusError("lost", "lost")!, /already/);
  });

  it("escapes LIKE wildcards", () => {
    assert.equal(likePattern("50%_off!"), "%50!%!_off!!%");
  });
});

describe("library role grants", () => {
  const perms = (role: string) => new Set<string>(ROLE_PERMISSIONS[role] ?? []);
  it("registers the library permissions and gives the Librarian all but one", () => {
    const lib = [...(ALL_PERMISSIONS as readonly string[])].filter((c) => c.startsWith("library."));
    assert.equal(lib.length, 7);
    // Only the Principal takes an amount off the fees again.
    for (const c of lib) assert.equal(perms("Librarian").has(c), c !== "library.fine.unbill", c);
  });

  it("lets the Principal see the library and waive fines, not run the desk", () => {
    for (const c of ["library.catalog.view", "library.report.view", "library.fine.waive", "library.fine.unbill"]) assert.ok(perms("Principal").has(c), c);
    for (const c of ["library.catalog.manage", "library.circulation.manage", "library.member.manage"]) {
      assert.ok(!perms("Principal").has(c), c);
    }
  });

  it("gives students no library staff permission", () => {
    assert.ok(![...perms("Student")].some((c) => c.startsWith("library.")));
  });
});

describe("books that are out", () => {
  it("counts months back to the last day of a shorter month", () => {
    assert.equal(monthsBefore("2026-12-28", 4), "2026-08-28");
    assert.equal(monthsBefore("2026-06-30", 4), "2026-02-28");
    assert.equal(monthsBefore("2028-06-30", 4), "2028-02-29");
    assert.equal(monthsBefore("2026-02-10", 14), "2024-12-10");
  });
  it("is late with a due date and out for long without one", () => {
    const flags = (issuedOn: string, dueOn: string | null, hereNow = true) => outFlags({ issuedOn, dueOn, hereNow }, "2026-12-28", 4);
    assert.deepEqual(flags("2026-08-28", null), { daysLate: 0, long: false, left: false });
    assert.deepEqual(flags("2026-08-27", null), { daysLate: 0, long: true, left: false });
    assert.deepEqual(flags("2026-01-01", "2026-12-27"), { daysLate: 1, long: false, left: false });
    assert.deepEqual(flags("2026-12-28", "2026-12-28", false), { daysLate: 0, long: false, left: true });
  });
  it("says how long in words", () => {
    assert.equal(outFor("2026-12-28", "2026-12-28"), "today");
    assert.equal(outFor("2026-12-27", "2026-12-28"), "1 day");
    assert.equal(outFor("2026-10-30", "2026-12-28"), "59 days");
    assert.equal(outFor("2026-10-28", "2026-12-28"), "2 months");
    assert.equal(outFor("2025-12-29", "2026-12-28"), "11 months");
    assert.equal(outFor("2025-12-28", "2026-12-28"), "12 months");
  });
  it("reminds from two days before until the day itself", () => {
    assert.deepEqual(["2026-12-27", "2026-12-28", "2026-12-30", "2026-12-31", null].map((x) => isDueSoon(x, "2026-12-28")), [false, true, true, false, false]);
  });
});
