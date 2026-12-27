import assert from "node:assert/strict";
import { test } from "node:test";

import {
  councilDateError,
  councilDue,
  fullYearsBetween,
  leavingReasonLabel,
  missingStaffDocs,
  readLeaving,
  readStaffDocument,
  totalExperience,
} from "../staff-service-rules";

const today = "2026-12-23";

test("whole years go up on the anniversary", () => {
  assert.equal(fullYearsBetween("2020-12-23", today), 6);
  assert.equal(fullYearsBetween("2020-12-24", today), 5);
  assert.equal(fullYearsBetween("2027-01-01", today), 0);
  assert.equal(fullYearsBetween("2024-02-29", "2025-02-28"), 0);
  assert.equal(fullYearsBetween("2024-02-29", "2025-03-01"), 1);
});

test("experience is the years before joining plus the years here, until they left", () => {
  assert.equal(totalExperience({ before: 2, joinDate: "2026-11-01", today }), 2);
  assert.equal(totalExperience({ before: 2, joinDate: "2026-11-01", today: "2027-11-01" }), 3);
  assert.equal(totalExperience({ before: null, joinDate: null, today }), 0);
  assert.equal(totalExperience({ before: 4, joinDate: null, today }), 4);
  assert.equal(totalExperience({ before: 1, joinDate: "2020-01-01", leftOn: "2023-06-30", today }), 4);
});

test("leaving needs a real past day and a reason", () => {
  const read = (leftOn: string, leftReason = "resigned", leftNote = "", over = {}) =>
    readLeaving({ leftOn, leftReason, leftNote }, { joinDate: "2024-06-01", today, required: true, ...over });
  const why = (x: ReturnType<typeof read>) => (x.ok ? "" : x.error);
  assert.deepEqual(read("2026-12-20", "resigned", " Moved away "), {
    ok: true,
    value: { leftOn: "2026-12-20", leftReason: "resigned", leftNote: "Moved away" },
  });
  assert.ok(read(today).ok);
  assert.match(why(read("")), /last working day/);
  assert.match(why(read("2026-02-30")), /real/);
  assert.match(why(read("2026-12-24")), /still to come/);
  assert.match(why(read("2024-05-31")), /joined on 01\/06\/2024/);
  assert.match(why(read("2026-12-20", "")), /why they left/);
  assert.match(why(read("2026-12-20", "fired")), /why they left/);
  assert.match(why(read("2026-12-20", "other")), /note/);
  // An older inactive record without a date can still be saved.
  assert.deepEqual(read("", "", "", { required: false }), {
    ok: true,
    value: { leftOn: null, leftReason: null, leftNote: null },
  });
  assert.match(why(read("", "retired", "", { required: false })), /last working day/);
  assert.equal(leavingReasonLabel("ended_by_college"), "Ended by the college");
  assert.equal(leavingReasonLabel(null), "");
});

test("council registration: the reminder starts 60 days before the last valid day", () => {
  assert.equal(councilDue(null, today), null);
  assert.equal(councilDue("2026-12-22", today), "over");
  assert.equal(councilDue(today, today), "soon");
  assert.equal(councilDue("2027-02-21", today), "soon");
  assert.equal(councilDue("2027-02-22", today), null);
  assert.equal(councilDateError(null, null), null);
  assert.equal(councilDateError("2028-03-31", "OD-1"), null);
  assert.match(councilDateError("2028-03-31", null) ?? "", /reg\. no\./);
  assert.match(councilDateError("0202-03-31", "OD-1") ?? "", /year/);
  assert.match(councilDateError("2028-02-31", "OD-1") ?? "", /real date/);
});

test("documents: the kind is from the list and Other says what it is", () => {
  assert.deepEqual(readStaffDocument({ docType: "id_proof", title: " PAN  card " }), {
    ok: true,
    value: { docType: "id_proof", title: "PAN card" },
  });
  assert.equal(readStaffDocument({ docType: "", title: "" }).ok, false);
  assert.equal(readStaffDocument({ docType: "other", title: " " }).ok, false);
  assert.deepEqual(missingStaffDocs([], 0), ["Appointment letter", "ID proof"]);
  assert.deepEqual(missingStaffDocs(["id_proof", "appointment_letter"], 3), ["Experience certificate"]);
});
