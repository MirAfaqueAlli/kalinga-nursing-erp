import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  admissionNoOf,
  answerBy,
  caseAccess,
  daysSince,
  daysText,
  daysWaited,
  grievanceActionError,
  grievanceNextStatus,
  hasUnseenReply,
  lateSince,
  mayDo,
  newGrievanceError,
  raiserLabel,
  registerSheet,
  reopenDeadline,
  type CaseAccess,
  type GrievanceViewer,
} from "@/lib/grievance-rules";

describe("grievanceActionError", () => {
  it("lets the college work an open grievance and needs text to decide", () => {
    for (const a of ["assign", "start", "change", "give_back"] as const) {
      assert.equal(grievanceActionError(a, { status: "open" }), null);
      assert.match(grievanceActionError(a, { status: "closed" }) ?? "", /already decided/);
    }
    assert.match(grievanceActionError("resolve", { status: "open", text: "done" }) ?? "", /at least 10/);
    assert.equal(grievanceActionError("resolve", { status: "in_progress", text: "Fan repaired in room 4" }), null);
    assert.match(grievanceActionError("reject", { status: "resolved", text: "Not a grievance at all" }) ?? "", /already decided/);
  });

  it("opens a decided grievance again, with a reason", () => {
    assert.equal(grievanceActionError("open_again", { status: "rejected", text: "Rejected by mistake" }), null);
    assert.equal(grievanceActionError("open_again", { status: "closed", text: "The fan broke again" }), null);
    assert.match(grievanceActionError("open_again", { status: "open", text: "The fan broke again" }) ?? "", /open already/);
    assert.match(grievanceActionError("open_again", { status: "closed", text: "oops" }) ?? "", /at least 10/);
  });

  it("allows replies while it is open, and private notes always", () => {
    assert.equal(grievanceActionError("raiser_reply", { status: "open", text: "Any update?" }), null);
    assert.match(grievanceActionError("raiser_reply", { status: "resolved", text: "Still broken" }) ?? "", /Reopen/);
    assert.match(grievanceActionError("staff_reply", { status: "resolved", text: "Noted" }) ?? "", /Open it again/);
    assert.match(grievanceActionError("staff_reply", { status: "open", text: " " }) ?? "", /Write a message/);
    assert.equal(grievanceActionError("note", { status: "closed", text: "Told the father on the phone" }), null);
  });

  it("accepts only resolved grievances", () => {
    assert.equal(grievanceActionError("accept", { status: "resolved" }), null);
    assert.match(grievanceActionError("accept", { status: "rejected" }) ?? "", /Only a resolved/);
  });

  it("reopens within the window and the reopen limit", () => {
    const ctx = { status: "resolved", text: "The fan stopped again after a day", decidedOn: "2026-12-10", today: "2026-12-17", reopenCount: 0, maxReopens: 1, reopenWindowDays: 7 };
    assert.equal(grievanceActionError("reopen", ctx), null);
    assert.match(grievanceActionError("reopen", { ...ctx, today: "2026-12-18" }) ?? "", /has passed/);
    assert.match(grievanceActionError("reopen", { ...ctx, reopenCount: 1 }) ?? "", /can't be reopened any more/);
    assert.match(grievanceActionError("reopen", { ...ctx, text: "no" }) ?? "", /at least 10/);
    assert.match(grievanceActionError("reopen", { ...ctx, status: "closed" }) ?? "", /Only a resolved or rejected/);
    assert.equal(grievanceActionError("reopen", { ...ctx, status: "rejected" }), null);
    assert.equal(reopenDeadline("2026-12-10", 7), "2026-12-17");
  });

  it("gives the next status", () => {
    assert.equal(grievanceNextStatus("assign", "open"), "in_progress");
    assert.equal(grievanceNextStatus("assign", "in_progress"), null);
    assert.equal(grievanceNextStatus("staff_reply", "open"), "in_progress");
    assert.equal(grievanceNextStatus("give_back", "in_progress"), "open");
    assert.equal(grievanceNextStatus("resolve", "in_progress"), "resolved");
    assert.equal(grievanceNextStatus("accept", "resolved"), "closed");
    assert.equal(grievanceNextStatus("reopen", "rejected"), "open");
    assert.equal(grievanceNextStatus("open_again", "closed"), "open");
    assert.equal(grievanceNextStatus("note", "open"), null);
    assert.equal(grievanceNextStatus("change", "open"), null);
  });
});

describe("grievance visibility", () => {
  const principal: GrievanceViewer = { userId: 70, staffId: null, isSuper: false, view: true, manage: true, restricted: true };
  const vice: GrievanceViewer = { ...principal, userId: 71, staffId: 9, restricted: false };
  const teacher: GrievanceViewer = { userId: 10, staffId: 3, isSuper: false, view: false, manage: false, restricted: false };
  const admin: GrievanceViewer = { userId: 1, staffId: null, isSuper: true, view: true, manage: true, restricted: true };
  const plain: CaseAccess = { raiserId: 57, assignedTo: null, restricted: false, aboutStaffId: null, aboutUserId: null, aboutHead: false };

  it("never gives a hidden name", () => {
    assert.equal(raiserLabel({ isAnonymous: true, name: "Asha Das" }), "Name hidden");
    assert.equal(raiserLabel({ isAnonymous: false, name: "Asha Das" }), "Asha Das");
  });
  it("shows a plain grievance to the managers and its handler", () => {
    assert.equal(caseAccess(principal, plain), "manage");
    assert.equal(caseAccess(vice, plain), "manage");
    assert.equal(caseAccess(teacher, plain), "none");
    assert.equal(caseAccess(teacher, { ...plain, assignedTo: 3 }), "handle");
    assert.equal(caseAccess({ ...teacher, view: true }, plain), "read");
  });
  it("keeps the private kinds to the right for them, and the handler", () => {
    const c = { ...plain, restricted: true };
    assert.equal(caseAccess(vice, c), "none");
    assert.equal(caseAccess(principal, c), "manage");
    assert.equal(caseAccess(teacher, { ...c, assignedTo: 3 }), "handle");
    // The right alone, without seeing grievances, shows nothing.
    assert.equal(caseAccess({ ...teacher, restricted: true }, c), "none");
  });
  it("never shows anybody a grievance about themselves", () => {
    assert.equal(caseAccess(teacher, { ...plain, assignedTo: 3, aboutStaffId: 3, aboutUserId: 10 }), "none");
    assert.equal(caseAccess(vice, { ...plain, aboutStaffId: 9 }), "none");
    assert.equal(caseAccess(principal, { ...plain, aboutUserId: 70 }), "none");
    assert.equal(caseAccess(admin, { ...plain, aboutUserId: 1 }), "none");
  });
  it("leaves one about the Principal to the super admins and their handler", () => {
    const c = { ...plain, aboutUserId: 70, aboutHead: true };
    assert.equal(caseAccess(principal, c), "none");
    assert.equal(caseAccess(vice, c), "none");
    assert.equal(caseAccess(admin, c), "manage");
    assert.equal(caseAccess(teacher, { ...c, assignedTo: 3 }), "handle");
  });
  it("lets nobody decide what they wrote themselves", () => {
    assert.equal(caseAccess(vice, { ...plain, raiserId: 71 }), "none");
    const own = caseAccess(vice, { ...plain, raiserId: 71, assignedTo: 9 });
    assert.equal(own, "own");
    assert.equal(mayDo(own, "give_back"), true);
    assert.equal(mayDo(own, "resolve"), false);
    assert.equal(mayDo(own, "note"), false);
  });
  it("leaves rejecting, giving and changing to the managers", () => {
    for (const a of ["reject", "assign", "change", "open_again"] as const) {
      assert.equal(mayDo("handle", a), false);
      assert.equal(mayDo("manage", a), true);
      assert.equal(mayDo("read", a), false);
    }
    assert.equal(mayDo("handle", "resolve"), true);
    assert.equal(mayDo("read", "note"), false);
    assert.equal(mayDo("manage", "give_back"), false);
  });
  it("flags unseen staff replies", () => {
    assert.equal(hasUnseenReply(null, null), false);
    assert.equal(hasUnseenReply("2026-12-19 10:00:00", null), true);
    assert.equal(hasUnseenReply("2026-12-19 10:00:00", "2026-12-19 09:00:00"), true);
    assert.equal(hasUnseenReply("2026-12-19 10:00:00", "2026-12-19 10:05:00"), false);
  });
});

describe("days", () => {
  it("counts whole days", () => {
    assert.equal(daysSince("2026-12-12", "2026-12-19"), 7);
    assert.equal(daysSince("2026-12-19", "2026-12-19"), 0);
  });
});

describe("the time to answer", () => {
  const holidays = new Set(["2026-12-25"]);
  it("counts working days, without Sundays and holidays", () => {
    // Thursday 24/12; Friday is a holiday, Sunday is 27/12.
    assert.equal(answerBy("2026-12-24", 1, holidays), "2026-12-26");
    assert.equal(answerBy("2026-12-24", 2, holidays), "2026-12-28");
    assert.equal(answerBy("2026-12-24", 2, new Set()), "2026-12-26");
  });
  it("finds the day from which everything older is late", () => {
    for (const today of ["2026-12-26", "2026-12-28", "2026-12-29", "2027-01-04"]) {
      const since = lateSince(today, 2, holidays);
      assert.ok(answerBy(since, 2, holidays) < today, today);
      const next = new Date(Date.parse(since) + 86_400_000).toISOString().slice(0, 10);
      assert.ok(answerBy(next, 2, holidays) >= today, today);
    }
  });
  it("counts the days waited until today or the decision", () => {
    assert.equal(daysWaited("2026-12-20", null, "2026-12-26"), 6);
    assert.equal(daysWaited("2026-12-20", "2026-12-21", "2026-12-26"), 1);
    assert.deepEqual([daysText(0), daysText(1), daysText(9)], ["Today", "1 day", "9 days"]);
  });
});

describe("a new grievance", () => {
  const ok = { subject: "Fan is broken", description: "The fan in our class room has been broken.", byLetter: false, files: 0 };
  it("needs a subject and what happened", () => {
    assert.equal(newGrievanceError(ok), null);
    assert.match(newGrievanceError({ ...ok, subject: "Fan" }) ?? "", /short subject/);
    assert.match(newGrievanceError({ ...ok, description: "broken", files: 1 }) ?? "", /what happened/);
    assert.match(newGrievanceError({ ...ok, files: 4 }) ?? "", /up to 3/);
  });
  it("takes a letter with a photo and no typing", () => {
    assert.equal(newGrievanceError({ ...ok, byLetter: true, description: "", files: 1 }), null);
    assert.match(newGrievanceError({ ...ok, byLetter: true, description: "", files: 0 }) ?? "", /photo of the letter/);
  });
  it("reads the admission number from the chosen name", () => {
    assert.equal(admissionNoOf("Asha Das (KNC/26/014)"), "KNC/26/014");
    assert.equal(admissionNoOf("Asha (Rani) Das (KNC/26/014) "), "KNC/26/014");
    assert.equal(admissionNoOf("KNC/26/014"), "KNC/26/014");
  });
});

it("writes the register", () => {
  const sheet = registerSheet({
    college: "College",
    only: "Fees",
    date: (d) => d,
    rows: [{ ticketNo: "GRV-1", receivedOn: "2026-12-20", from: "Name hidden", category: "Fees", about: null, subject: "Receipt", handler: null, status: "Open", decidedOn: null, resolution: null, days: 6 }],
  });
  assert.deepEqual(sheet.rows[1], ["Grievance register: Fees"]);
  assert.deepEqual(sheet.rows[4], ["GRV-1", "2026-12-20", "Name hidden", "Fees", null, "Receipt", null, "Open", null, 6, null]);
});
