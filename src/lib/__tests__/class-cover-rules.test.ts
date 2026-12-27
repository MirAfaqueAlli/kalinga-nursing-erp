import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  absences,
  alike,
  awayText,
  dutyDuring,
  EXAM_REASON,
  HOSPITAL_REASON,
  requestToClose,
  canTake,
  freeTeachers,
  isOver,
  needsCover,
  suggestAll,
  whyNotFree,
  type CoverDay,
  type FreeTeacher,
} from "../class-cover-rules";

const day = (p: Partial<CoverDay> = {}): CoverDay => ({
  classes: [],
  exams: [],
  leave: [],
  absent: [],
  away: [],
  hospital: [],
  split: "13:00",
  ...p,
});
const ten = { startTime: "10:00:00", endTime: "11:00:00" };
const cls = { ...ten, teacherId: 1, saidNoId: null };
const people = [
  { staffId: 1, name: "Away" },
  { staffId: 2, name: "Bina" },
  { staffId: 3, name: "Chitra" },
  { staffId: 4, name: "Dev" },
];

describe("needsCover", () => {
  it("is asked for, or the teacher is away with nothing settled", () => {
    assert.equal(needsCover({ teacherAway: true, status: null }), true);
    assert.equal(needsCover({ teacherAway: true, status: "cancelled" }), true);
    assert.equal(needsCover({ teacherAway: false, status: "open" }), true);
    assert.equal(needsCover({ teacherAway: false, status: "declined" }), true);
    for (const status of ["assigned", "accepted", "not_needed", "not_held"]) {
      assert.equal(needsCover({ teacherAway: true, status }), false);
    }
    assert.equal(needsCover({ teacherAway: false, status: null }), false);
  });
});

describe("awayText", () => {
  it("never tells what the leave is for", () => {
    assert.equal(awayText({ leaveId: 7, reason: "Faculty leave (Sick Leave): surgery" }), "On leave");
    assert.equal(awayText({ leaveId: null, reason: "Marked absent" }), "Away");
    assert.equal(awayText({ leaveId: null, reason: null }), "Away");
  });
});

describe("isOver", () => {
  it("ends a class at its end time today", () => {
    const now = { date: "2026-12-23", time: "11:00" };
    assert.equal(isOver({ date: "2026-12-23", endTime: "11:00:00" }, now), true);
    assert.equal(isOver({ date: "2026-12-23", endTime: "11:30:00" }, now), false);
    assert.equal(isOver({ date: "2026-12-22", endTime: "17:00:00" }, now), true);
    assert.equal(isOver({ date: "2026-12-24", endTime: "09:00:00" }, now), false);
  });
});

describe("whyNotFree", () => {
  it("names what keeps someone away", () => {
    assert.match(whyNotFree(2, ten, day({ classes: [{ staffId: 2, startTime: "10:30", endTime: "11:30" }] })) ?? "", /another class/);
    assert.match(whyNotFree(2, ten, day({ exams: [{ staffId: 2, startTime: "09:00", endTime: "12:00" }] })) ?? "", /exam duty/);
    assert.match(whyNotFree(2, ten, day({ absent: [2] })) ?? "", /absent/);
    assert.match(whyNotFree(2, ten, day({ leave: [{ staffId: 2, halfDay: false, halfDaySlot: null }] })) ?? "", /leave/);
  });
  it("leaves back-to-back classes and the other half of a half day free", () => {
    assert.equal(whyNotFree(2, ten, day({ classes: [{ staffId: 2, startTime: "11:00", endTime: "12:00" }] })), null);
    assert.equal(whyNotFree(2, ten, day({ leave: [{ staffId: 2, halfDay: true, halfDaySlot: "second_half" }] })), null);
  });
});

describe("freeTeachers", () => {
  it("puts the subject's teachers first, then the lightest day, hospital duty last", () => {
    const got = freeTeachers({
      cls,
      people,
      subjectTeacherIds: new Set([4]),
      day: day({ classes: [{ staffId: 2, startTime: "14:00", endTime: "15:00" }], hospital: [3] }),
    });
    assert.deepEqual(got.map((x) => [x.staffId, x.group]), [[4, "subject"], [2, "free"], [3, "hospital"]]);
  });
  it("never offers the teacher who is away, and puts who said no at the end", () => {
    const got = freeTeachers({ cls: { ...cls, saidNoId: 2 }, people, subjectTeacherIds: new Set([2]), day: day() });
    assert.deepEqual(got.map((x) => x.staffId), [3, 4, 2]);
  });

  it("keeps who is away for a class out of that time, and last for the rest of the day", () => {
    const away = (startTime: string, endTime: string) => day({ away: [{ staffId: 3, startTime, endTime }] });
    const offer = (d: CoverDay) => freeTeachers({ cls, people, subjectTeacherIds: new Set([3]), day: d });
    assert.equal(whyNotFree(3, cls, away(cls.startTime, cls.endTime)), "is away then");
    assert.ok(!offer(away(cls.startTime, cls.endTime)).some((x) => x.staffId === 3));
    const last = offer(away("20:00", "21:00")).at(-1);
    assert.deepEqual([last?.staffId, last?.group], [3, "away"]);
    assert.equal(suggestAll([{ ...cls, subId: 1, slotId: 1, date: "2026-12-24", free: last ? [last] : [] }]).size, 0);
  });
});

describe("suggestAll", () => {
  const t = (staffId: number, group: FreeTeacher["group"] = "free", load = 0, saidNo = false): FreeTeacher => ({
    staffId,
    name: `T${staffId}`,
    group,
    load,
    saidNo,
  });
  const row = (subId: number, start: string, end: string, free: FreeTeacher[], date = "2026-12-24", slotId = subId) => ({
    subId,
    slotId,
    date,
    startTime: start,
    endTime: end,
    free,
  });
  it("gives nobody two classes at the same time", () => {
    const got = suggestAll([row(1, "10:00", "11:00", [t(2)]), row(2, "10:30", "11:30", [t(2), t(3)])]);
    assert.deepEqual([...got], [[1, 2], [2, 3]]);
    assert.equal(suggestAll([row(1, "10:00", "11:00", [t(2)]), row(2, "10:00", "11:00", [t(2)])]).size, 1);
  });
  it("shares a day out", () => {
    const got = suggestAll([row(1, "09:00", "10:00", [t(2), t(3)]), row(2, "10:00", "11:00", [t(2), t(3)])]);
    assert.deepEqual([...got], [[1, 2], [2, 3]]);
  });
  it("keeps what was chosen, and leaves out hospital duty and who said no", () => {
    const rows = [row(1, "09:00", "10:00", [t(2)]), row(2, "10:00", "11:00", [t(3, "hospital"), t(4, "subject", 0, true)])];
    assert.deepEqual([...suggestAll(rows, new Map([[1, 9]]))], [[1, 9]]);
  });
  it("doesn't give a whole month to one person, and keeps a weekly class with one", () => {
    const free = [t(2), t(3), t(4), t(5)];
    const rows = [1, 2, 3, 4].flatMap((slot) =>
      [0, 1, 2, 3].map((week) => row(slot * 10 + week, "09:00", "10:00", free, `2027-01-${String(slot + week * 7).padStart(2, "0")}`, slot)),
    );
    const got = suggestAll(rows);
    assert.equal(got.size, 16);
    for (const slot of [1, 2, 3, 4]) {
      assert.equal(new Set(rows.filter((x) => x.slotId === slot).map((x) => got.get(x.subId))).size, 1);
    }
    assert.equal(new Set(got.values()).size, 4);
  });
  it("starts with who has covered least this year, the subject's teachers a few classes ahead", () => {
    const one = (free: FreeTeacher[], covers: Array<[number, number]>) =>
      suggestAll([row(1, "09:00", "10:00", free)], new Map(), new Map(covers)).get(1);
    assert.equal(one([t(2), t(3)], [[2, 3], [3, 1]]), 3);
    assert.equal(one([t(2, "subject"), t(3)], [[2, 3]]), 2);
    assert.equal(one([t(2, "subject"), t(3)], [[2, 6]]), 3);
  });
  it("fills the dates one person can't take with somebody else", () => {
    const got = suggestAll([
      row(1, "09:00", "10:00", [t(2), t(3)], "2026-12-24", 7),
      row(2, "09:00", "10:00", [t(3)], "2026-12-31", 7),
      row(3, "09:00", "10:00", [t(4)], "2027-01-07", 7),
    ]);
    assert.deepEqual([...got].sort(), [[1, 3], [2, 3], [3, 4]]);
  });
});

const cover = (p: Partial<Parameters<typeof absences>[0][number]> & { subId: number }) => ({
  slotId: 1,
  date: "2026-12-26",
  startTime: "09:00:00",
  endTime: "10:00:00",
  status: "open",
  teacherId: 1,
  teacherName: "Asha",
  substituteId: null,
  leaveId: null,
  leaveFrom: null,
  leaveTo: null,
  reason: "Training",
  ...p,
});

describe("absences", () => {
  const now = { date: "2026-12-24", time: "11:00" };
  it("makes one row per teacher, the most urgent first", () => {
    const got = absences(
      [
        cover({ subId: 1, status: "accepted", teacherId: 5, teacherName: "Dev" }),
        cover({ subId: 2, leaveId: 9, leaveFrom: "2026-12-24", leaveTo: "2027-01-24", date: "2027-01-02" }),
        cover({ subId: 3, leaveId: 9, leaveFrom: "2026-12-24", leaveTo: "2027-01-24", status: "assigned" }),
        cover({ subId: 4, teacherId: 7, teacherName: "Bina", date: "2026-12-24", startTime: "12:00", endTime: "13:00" }),
        cover({ subId: 5, teacherId: 7, teacherName: "Bina", date: "2026-12-24", startTime: "09:00", endTime: "10:00" }),
        cover({ subId: 6, teacherId: null, teacherName: null, status: "not_held" }),
      ],
      now,
    );
    assert.deepEqual(got.map((x) => x.name), ["Bina", "Asha", "Dev", null]);
    const [bina, asha] = got;
    assert.deepEqual([bina.classes, bina.toArrange, bina.missed, bina.next?.startTime], [2, 1, 1, "12:00"]);
    assert.deepEqual([asha.classes, asha.toArrange, asha.waiting, asha.why], [2, 1, 1, "On leave"]);
    assert.deepEqual(asha.spans, [{ from: "2026-12-24", to: "2027-01-24" }]);
  });
  it("keeps two times away apart", () => {
    const [x] = absences(
      [
        cover({ subId: 1, date: "2026-12-26" }),
        cover({ subId: 2, date: "2026-12-28" }),
        cover({ subId: 4, date: "2027-02-08" }),
        cover({ subId: 5, date: "2027-02-15" }),
        cover({ subId: 3, date: "2027-01-05", leaveId: 2, leaveFrom: "2027-01-04", leaveTo: "2027-01-06" }),
      ],
      now,
    );
    assert.deepEqual(x.spans, [
      { from: "2026-12-26", to: "2026-12-28" },
      { from: "2027-01-04", to: "2027-01-06" },
      { from: "2027-02-08", to: "2027-02-15" },
    ]);
  });
});

describe("alike", () => {
  const x = (subId: number, slotId: number, status = "open", substituteId: number | null = null, over = false) => ({
    subId, slotId, status, substituteId, over,
  });
  const rows = [x(1, 1), x(2, 1, "declined", 4), x(3, 2), x(4, 1, "accepted", 4), x(5, 1, "open", null, true), x(6, 1, "accepted", 5)];
  it("joins what is still to arrange, or what one substitute takes", () => {
    const open = alike(rows, rows[0]);
    assert.deepEqual([open.weekly.map((k) => k.subId), open.all.map((k) => k.subId)], [[1, 2], [1, 2, 3]]);
    assert.deepEqual(alike(rows, rows[3]).all.map((k) => k.subId), [4]);
  });
});

describe("canTake", () => {
  it("leaves out classes at a time already chosen for elsewhere", () => {
    const x = (subId: number, startTime: string, endTime: string, ids: number[]) => ({
      subId, date: "2026-12-26", startTime, endTime, free: ids.map((staffId) => ({ staffId })),
    });
    const rows = [x(1, "09:00", "10:00", [2]), x(2, "09:30", "10:30", [2]), x(3, "11:00", "12:00", [2]), x(4, "12:00", "13:00", [3])];
    assert.deepEqual(canTake(2, rows.slice(1), rows, new Map([[1, 2]])).map((k) => k.subId), [3]);
    assert.deepEqual(canTake(2, rows.slice(1), rows, new Map()).map((k) => k.subId), [2, 3]);
  });
});

describe("teachers at the hospital or on exam duty", () => {
  const duty = {
    hospital: [{ staffId: 1, from: "2026-12-24", to: "2026-12-31" }],
    exams: [{ staffId: 2, date: "2026-12-28", startTime: "09:00", endTime: "12:00" }],
  };
  const cls = { slotId: 5, staffId: 1, startTime: "11:00", endTime: "12:00", isExtra: false };
  it("can't take their classes then", () => {
    assert.equal(dutyDuring(duty, "2026-12-31", cls), HOSPITAL_REASON);
    assert.equal(dutyDuring(duty, "2027-01-01", cls), null);
    assert.equal(dutyDuring(duty, "2026-12-28", { ...cls, staffId: 2 }), EXAM_REASON);
    assert.equal(dutyDuring(duty, "2026-12-28", { ...cls, staffId: 2, startTime: "12:00", endTime: "13:00" }), null);
    assert.equal(dutyDuring(duty, "2026-12-28", { ...cls, staffId: 3 }), null);
    assert.equal(dutyDuring(duty, "2026-12-28", { ...cls, staffId: null }), null);
  });
  it("keep an extra class put on a hospital day", () => {
    assert.equal(dutyDuring(duty, "2026-12-28", { ...cls, isExtra: true }), null);
  });
  it("have their requests closed when it is over, others stay", () => {
    const x = { subId: 1, status: "accepted", leaveId: null, reason: HOSPITAL_REASON };
    assert.equal(requestToClose(x, { stopped: false, duty: null }), "back");
    assert.equal(requestToClose(x, { stopped: false, duty: HOSPITAL_REASON }), null);
    assert.equal(requestToClose({ ...x, leaveId: 4 }, { stopped: false, duty: null }), null);
    assert.equal(requestToClose({ ...x, reason: "Training" }, { stopped: false, duty: null }), null);
    assert.equal(requestToClose({ ...x, leaveId: 4, reason: "On leave" }, { stopped: true, duty: null }), "stopped");
    assert.equal(requestToClose({ ...x, status: "cancelled" }, { stopped: true, duty: null }), null);
  });
  it("are named in short words", () => {
    assert.equal(awayText({ leaveId: null, reason: HOSPITAL_REASON }), "Hospital duty");
    assert.equal(awayText({ leaveId: null, reason: EXAM_REASON }), "Exam duty");
  });
});
