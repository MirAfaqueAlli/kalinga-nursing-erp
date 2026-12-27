import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  audienceModeFor,
  chooseNoticeNumber,
  batchOptionLabel,
  countAudience,
  formatIstDateTime,
  kindGetsAutoNumber,
  noticeNumbering,
  isNoticeForAudience,
  istDateEndToUtcSql,
  istLocalToUtcSql,
  normaliseTargets,
  noticeStatus,
  parseTargetValues,
  sortNotices,
  targetValue,
  targetsFromForm,
  utcSqlToIst,
  validateSchedule,
  type NoticeAudience,
} from "../notice-rules";

const NOW = "2026-12-19 06:00:00"; // 11:30 IST

const student: NoticeAudience = {
  isStaff: false,
  isStudent: true,
  roleIds: [12],
  programmeIds: [1],
  batchIds: [3],
  sectionIds: [7],
};
const faculty: NoticeAudience = {
  isStaff: true,
  isStudent: false,
  roleIds: [5],
  programmeIds: [],
  batchIds: [],
  sectionIds: [],
};

describe("noticeStatus", () => {
  it("draft, scheduled, live and ended", () => {
    assert.equal(noticeStatus({ publishAt: null, expiresAt: null }, NOW), "draft");
    assert.equal(noticeStatus({ publishAt: "2026-12-20 00:00:00", expiresAt: null }, NOW), "scheduled");
    assert.equal(noticeStatus({ publishAt: "2026-12-18 00:00:00", expiresAt: null }, NOW), "live");
    assert.equal(
      noticeStatus({ publishAt: "2026-12-18 00:00:00", expiresAt: "2026-12-19 05:59:59" }, NOW),
      "ended",
    );
  });

  it("a withdrawn notice (expires now) has ended", () => {
    assert.equal(noticeStatus({ publishAt: "2026-12-18 00:00:00", expiresAt: NOW }, NOW), "ended");
  });

  it("a draft stays a draft even with an end date", () => {
    assert.equal(noticeStatus({ publishAt: null, expiresAt: "2026-12-01 00:00:00" }, NOW), "draft");
  });
});

describe("isNoticeForAudience", () => {
  it("everyone and untargeted notices reach all users", () => {
    assert.equal(isNoticeForAudience([{ type: "all", refId: null }], student), true);
    assert.equal(isNoticeForAudience([], faculty), true);
  });

  it("staff-only and student-only notices", () => {
    const staffOnly = [{ type: "staff" as const, refId: null }];
    const studentsOnly = [{ type: "students" as const, refId: null }];
    assert.equal(isNoticeForAudience(staffOnly, faculty), true);
    assert.equal(isNoticeForAudience(staffOnly, student), false);
    assert.equal(isNoticeForAudience(studentsOnly, student), true);
    assert.equal(isNoticeForAudience(studentsOnly, faculty), false);
  });

  it("programme, batch, section and role match by id", () => {
    assert.equal(isNoticeForAudience([{ type: "programme", refId: 1 }], student), true);
    assert.equal(isNoticeForAudience([{ type: "programme", refId: 2 }], student), false);
    assert.equal(isNoticeForAudience([{ type: "batch", refId: 3 }], student), true);
    assert.equal(isNoticeForAudience([{ type: "section", refId: 8 }], student), false);
    assert.equal(isNoticeForAudience([{ type: "role", refId: 5 }], faculty), true);
    assert.equal(isNoticeForAudience([{ type: "role", refId: 5 }], student), false);
  });

  it("any matching target is enough", () => {
    assert.equal(
      isNoticeForAudience(
        [
          { type: "section", refId: 99 },
          { type: "role", refId: 5 },
        ],
        faculty,
      ),
      true,
    );
  });
});

describe("audience picker values", () => {
  it("parses and normalises checkbox values", () => {
    const parsed = parseTargetValues(["students", "batch:3", "batch:3", "section:x", "bogus", "role:0"]);
    assert.deepEqual(normaliseTargets(parsed), [
      { type: "students", refId: null },
      { type: "batch", refId: 3 },
    ]);
  });

  it("everyone overrides other choices", () => {
    assert.deepEqual(normaliseTargets(parseTargetValues(["batch:3", "all"])), [{ type: "all", refId: null }]);
  });

  it("nothing valid chosen is null", () => {
    assert.equal(normaliseTargets(parseTargetValues([])), null);
    assert.equal(normaliseTargets(parseTargetValues(["programme"])), null);
  });

  it("round-trips through targetValue", () => {
    for (const v of ["all", "staff", "programme:4", "role:12"]) {
      assert.equal(targetValue(parseTargetValues([v])[0]), v);
    }
  });
});

describe("IST conversions", () => {
  it("datetime-local in IST to UTC and back", () => {
    assert.equal(istLocalToUtcSql("2026-12-19T09:00"), "2026-12-19 03:30:00");
    assert.equal(istLocalToUtcSql("2026-12-19T03:00"), "2026-12-18 21:30:00");
    assert.deepEqual(utcSqlToIst("2026-12-18 21:30:00"), {
      date: "2026-12-19",
      time: "03:00",
      local: "2026-12-19T03:00",
    });
  });

  it("rejects malformed or impossible dates", () => {
    assert.equal(istLocalToUtcSql("2026-02-31T10:00"), null);
    assert.equal(istLocalToUtcSql("19/12/2026 10:00"), null);
    assert.equal(istDateEndToUtcSql("2026-13-01"), null);
  });

  it("an end date means the end of that IST day", () => {
    assert.equal(istDateEndToUtcSql("2026-12-31"), "2026-12-31 18:29:59");
  });

  it("formats for display in dd/mm/yyyy", () => {
    assert.equal(formatIstDateTime("2026-12-19 03:30:00"), "19/12/2026, 09:00");
    assert.equal(formatIstDateTime(null), "—");
  });
});

describe("validateSchedule and sortNotices", () => {
  it("the end must come after publishing", () => {
    assert.match(
      validateSchedule({ publishAt: "2026-12-20 00:00:00", expiresAt: "2026-12-19 18:29:59" }) ?? "",
      /after/,
    );
    assert.equal(validateSchedule({ publishAt: NOW, expiresAt: null }), null);
    assert.equal(validateSchedule({ publishAt: null, expiresAt: "2026-12-20 00:00:00" }), null);
  });

  it("pinned first, then newest", () => {
    const sorted = sortNotices([
      { annId: 1, isPinned: false, publishAt: "2026-12-18 10:00:00" },
      { annId: 2, isPinned: true, publishAt: "2026-12-01 10:00:00" },
      { annId: 3, isPinned: false, publishAt: "2026-12-19 10:00:00" },
    ]);
    assert.deepEqual(
      sorted.map((n) => n.annId),
      [2, 3, 1],
    );
  });
});

describe("audience choice on the form", () => {
  it("everyone ignores groups left ticked while hidden", () => {
    assert.deepEqual(targetsFromForm("everyone", ["batch:3", "staff"]), [{ type: "all", refId: null }]);
  });

  it("groups keeps the ticked groups and never means everyone", () => {
    assert.deepEqual(targetsFromForm("groups", ["all", "staff", "batch:3"]), [
      { type: "staff", refId: null },
      { type: "batch", refId: 3 },
    ]);
  });

  it("groups with nothing ticked is null", () => {
    assert.equal(targetsFromForm("groups", ["all"]), null);
    assert.equal(targetsFromForm("groups", []), null);
  });

  it("an existing notice opens in the matching mode", () => {
    assert.equal(audienceModeFor([]), "everyone");
    assert.equal(audienceModeFor([{ type: "all", refId: null }]), "everyone");
    assert.equal(audienceModeFor([{ type: "students", refId: null }]), "groups");
  });

  it("batch labels don't repeat the programme", () => {
    assert.equal(batchOptionLabel("BSC Nursing 2026-2030", "BSC Nursing"), "BSC Nursing 2026-2030");
    assert.equal(batchOptionLabel("2025 intake", "GNM"), "2025 intake · GNM");
  });

  it("counts the readers a notice reaches", () => {
    assert.equal(countAudience([{ type: "all", refId: null }], [student, faculty]), 2);
    assert.equal(countAudience([{ type: "staff", refId: null }], [student, faculty]), 1);
    assert.equal(countAudience([{ type: "batch", refId: 9 }], [student, faculty]), 0);
  });
});

describe("circular numbering", () => {
  it("reads the setting, defaulting to circulars only", () => {
    assert.equal(noticeNumbering("all"), "all");
    assert.equal(noticeNumbering("none"), "none");
    assert.equal(noticeNumbering(undefined), "circular");
    assert.equal(noticeNumbering("bogus"), "circular");
  });

  it("numbers circulars, everything, or nothing", () => {
    assert.equal(kindGetsAutoNumber("circular", "circular"), true);
    assert.equal(kindGetsAutoNumber("circular", "holiday"), false);
    assert.equal(kindGetsAutoNumber("all", "holiday"), true);
    assert.equal(kindGetsAutoNumber("none", "circular"), false);
  });
});

describe("editing the notice number", () => {
  it("a typed number always wins", () => {
    assert.equal(chooseNoticeNumber({ typed: " CIR/2026-27/010 ", previous: "CIR/2026-27/003", autoNumbered: true }), "CIR/2026-27/010");
    assert.equal(chooseNoticeNumber({ typed: "H-1", previous: null, autoNumbered: false }), "H-1");
  });

  it("clearing removes it, except on an automatically numbered kind", () => {
    assert.equal(chooseNoticeNumber({ typed: "", previous: "H-1", autoNumbered: false }), null);
    assert.equal(chooseNoticeNumber({ typed: "", previous: "CIR/2026-27/003", autoNumbered: true }), "CIR/2026-27/003");
    assert.equal(chooseNoticeNumber({ typed: "", previous: null, autoNumbered: true }), null);
  });
});
