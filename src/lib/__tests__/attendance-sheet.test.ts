import assert from "node:assert/strict";
import { describe, it } from "node:test";

import sharp from "sharp";

import { readSheetImage, renderSheetPageSvg } from "../attendance-sheet-omr";
import {
  STUDENTS_PER_PAGE,
  applyHomography,
  boxPosition,
  buildSheetPrefill,
  classifyInk,
  decodeSheetCode,
  encodeSheetCode,
  isConvex,
  orderClockwise,
  pageCountFor,
  pageSlice,
  parseScanIds,
  prefillFromScan,
  sheetQuestion,
  sheetTables,
  solveHomography,
  usedElsewhere,
  type Point,
} from "../attendance-sheet-rules";
import { drawCross, simulatePhoto, type PhotoOptions } from "./sheet-photo-sim";

describe("sheet code strip", () => {
  it("round-trips the sheet id and page", () => {
    for (const [id, page] of [
      [1, 0],
      [1234, 3],
      [16_777_215, 15],
    ]) {
      assert.deepEqual(decodeSheetCode(encodeSheetCode(id, page)), { sheetId: id, page });
    }
  });

  it("rejects a strip with a flipped square or the wrong length", () => {
    const bits = encodeSheetCode(4321, 1);
    for (let i = 0; i < bits.length; i++) {
      const bad = [...bits];
      bad[i] = !bad[i];
      assert.equal(decodeSheetCode(bad), null, `bit ${i}`);
    }
    assert.equal(decodeSheetCode(bits.slice(1)), null);
    assert.equal(decodeSheetCode(new Array(40).fill(false)), null);
  });
});

describe("sheet layout", () => {
  it("splits a roster into pages of 50", () => {
    assert.equal(pageCountFor(0), 1);
    assert.equal(pageCountFor(50), 1);
    assert.equal(pageCountFor(51), 2);
    const roster = Array.from({ length: 60 }, (_, i) => i);
    assert.deepEqual(pageSlice(roster, 1), [50, 51, 52, 53, 54, 55, 56, 57, 58, 59]);
    assert.equal(STUDENTS_PER_PAGE, 50);
  });

  it("uses one table for a small class and two side by side for more", () => {
    assert.equal(sheetTables(25).length, 1);
    assert.equal(sheetTables(26).length, 2);
    assert.equal(boxPosition(25, 40).y, boxPosition(0, 40).y);
    for (const n of [1, 25, 26, 50]) {
      for (const t of sheetTables(n)) assert.ok(t.x >= 16 && t.x + t.widths.reduce((a, b) => a + b, 0) <= 194.001);
    }
    // Clear of the teacher's signature and the code strip.
    const last = boxPosition(24, 25);
    assert.ok(last.y + last.h < 258);
  });

  it("classifies box ink", () => {
    assert.equal(classifyInk(0), "present");
    assert.equal(classifyInk(0.06), "unclear");
    assert.equal(classifyInk(0.2), "absent");
  });
});

describe("homography", () => {
  it("maps four points exactly and interpolates between them", () => {
    const from: Point[] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const to: Point[] = [
      [100, 50],
      [300, 70],
      [320, 290],
      [90, 260],
    ];
    const h = solveHomography(from, to);
    assert.ok(h);
    for (let i = 0; i < 4; i++) {
      const [x, y] = applyHomography(h, ...from[i]);
      assert.ok(Math.abs(x - to[i][0]) < 1e-6 && Math.abs(y - to[i][1]) < 1e-6);
    }
    assert.equal(solveHomography(from, [to[0], to[0], to[0], to[0]]), null);
  });

  it("orders points clockwise from the top-left and checks convexity", () => {
    const pts = orderClockwise([
      [10, 10],
      [0, 0],
      [0, 10],
      [10, 0],
    ]);
    assert.deepEqual(pts, [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    assert.ok(isConvex(pts));
    assert.ok(
      !isConvex([
        [0, 0],
        [10, 0],
        [2, 2],
        [0, 10],
      ]),
    );
  });
});

describe("prefillFromScan", () => {
  const st = { currentCode: "late", awayCode: null };
  it("takes a cross as absent and an empty box as present", () => {
    assert.deepEqual(prefillFromScan(st, "absent"), { statusCode: "absent", flag: "absent" });
    assert.deepEqual(prefillFromScan(st, "present"), { statusCode: "present", flag: "present" });
  });
  it("asks when the box is not clear", () => {
    assert.deepEqual(prefillFromScan(st, "unclear"), { statusCode: "late", flag: "unclear" });
  });
  it("keeps approved leave and hospital duty, crossed or not", () => {
    for (const mark of ["absent", "present", "unclear"] as const) {
      assert.deepEqual(prefillFromScan({ ...st, awayCode: "leave" }, mark), { statusCode: "leave", flag: "away" });
    }
  });
});

describe("usedElsewhere / parseScanIds", () => {
  it("lets a sheet be used again only for the class it was saved for", () => {
    assert.equal(usedElsewhere([], null), null);
    assert.equal(usedElsewhere([7], 7), null);
    assert.equal(usedElsewhere([7], null), 7);
    assert.equal(usedElsewhere([7, 8], 7), 8);
  });
  it("parses the scan list", () => {
    assert.deepEqual(parseScanIds("12, 13,12,x,-4,0"), [12, 13]);
    assert.deepEqual(parseScanIds(undefined), []);
  });
});

describe("sheetQuestion", () => {
  it("asks about boxes that can't be read, students not on the sheet and pages not there yet", () => {
    for (const flag of ["unclear", "not_on_sheet", "page_missing"] as const) assert.equal(sheetQuestion(flag, null), flag);
    for (const flag of ["absent", "present", "away", null] as const) assert.equal(sheetQuestion(flag, null), null);
  });
  it("a mark by hand settles it, also against what the sheet said", () => {
    assert.equal(sheetQuestion("page_missing", { mark: "present", saw: "page_missing" }), null);
    assert.equal(sheetQuestion("unclear", { mark: "absent", saw: "unclear" }), null);
    assert.equal(sheetQuestion("absent", { mark: "present", saw: "absent" }), null);
  });
  it("asks again when a later photo says something else", () => {
    assert.equal(sheetQuestion("absent", { mark: "present", saw: "page_missing" }), "differs");
    assert.equal(sheetQuestion("absent", { mark: "present", saw: null }), "differs");
    assert.equal(sheetQuestion("present", { mark: "absent", saw: "page_missing" }), "differs");
    assert.equal(sheetQuestion("absent", { mark: "absent", saw: "page_missing" }), null);
    assert.equal(sheetQuestion("away", { mark: "present", saw: null }), null);
  });
});

describe("buildSheetPrefill", () => {
  const sheetRoster = Array.from({ length: 60 }, (_, i) => ({ enrollmentId: 100 + i, rollNo: `R${i}`, name: `N${i}` }));
  // 101 left the class, 103 is on leave, 999 joined after printing.
  const students = [...sheetRoster.map((r) => r.enrollmentId).filter((id) => id !== 101), 999].map((enrollmentId) => ({
    enrollmentId,
    currentCode: "present",
    awayCode: enrollmentId === 103 ? "leave" : null,
  }));
  const page0 = Array.from({ length: 50 }, (_, slot) => {
    const mark = slot === 0 || slot === 3 ? ("absent" as const) : slot === 4 ? ("unclear" as const) : ("present" as const);
    return { slot, mark };
  });
  const build = (scans: Parameters<typeof buildSheetPrefill>[0]["scans"]) =>
    buildSheetPrefill({ sheetRoster, pageCount: 2, scans, students });

  it("fills page one and reports the missing page", () => {
    const r = build([{ page: 0, boxes: page0 }]);
    const flag = (id: number) => r.entries.get(id)?.flag;
    assert.equal(r.entries.get(100)?.statusCode, "absent");
    assert.equal(r.entries.get(103)?.statusCode, "leave");
    assert.deepEqual([flag(100), flag(103), flag(104), flag(105)], ["absent", "away", "unclear", "present"]);
    assert.equal(flag(150), "page_missing");
    assert.equal(flag(999), "not_on_sheet");
    assert.equal(flag(101), undefined);
    assert.deepEqual(r.missingPages, [1]);
    assert.equal(r.crossed, 2);
  });

  it("does not wait for a page because of a student on leave", () => {
    const onLeave = students.map((x) => (x.enrollmentId === 155 ? { ...x, awayCode: "leave", currentCode: "leave" } : x));
    const r = buildSheetPrefill({ sheetRoster, pageCount: 2, scans: [{ page: 0, boxes: page0 }], students: onLeave });
    assert.deepEqual(r.entries.get(155), { statusCode: "leave", flag: "away" });
  });

  it("lets a later photo of a page replace an earlier one", () => {
    const again = page0.map((b) => ({ ...b, mark: "present" as const }));
    const r = build([
      { page: 0, boxes: page0 },
      { page: 0, boxes: again },
      { page: 1, boxes: [{ slot: 0, mark: "absent" }] },
    ]);
    assert.equal(r.entries.get(100)?.statusCode, "present");
    assert.equal(r.entries.get(150)?.statusCode, "absent");
    assert.equal(r.crossed, 1);
    assert.deepEqual(r.missingPages, []);
  });
});

describe("reading a photographed sheet", () => {
  const rows = Array.from({ length: 45 }, (_, i) => ({ rollNo: `B${String(i + 1).padStart(2, "0")}`, name: `Student Number ${i + 1}` }));
  const crossed = [0, 3, 7, 25, 29, 44];
  const letterhead = {
    name: "Kalinga Nursing College",
    address: "BBSR, Odisha",
    contactLine: null,
    registrationLine: "Council Reg. No. 1234",
    logoUrl: null,
  };
  const page = (marks: string, sheetId = 1234) =>
    renderSheetPageSvg({ sheetId, page: 0, pageCount: 1, title: "GNM, 1st Year", letterhead, rows }).replace("</svg>", `${marks}</svg>`);
  const svg = page(
    [
      drawCross(0, 45),
      drawCross(3, 45, { strokeMm: 0.3 }),
      drawCross(7, 45, { colour: "#333", strokeMm: 0.4 }),
      drawCross(25, 45, { scale: 0.7 }),
      drawCross(29, 45, { strokeMm: 0.6 }),
      drawCross(44, 45, { colour: "#999", strokeMm: 0.3 }),
    ].join(""),
  );
  const known = async (id: number, page: number) => (id === 1234 && page === 0 ? 45 : null);

  const cases: Array<[string, PhotoOptions]> = [
    [
      "a flat scan",
      {
        corners: [
          [100, 100],
          [1500, 100],
          [1500, 2080],
          [100, 2080],
        ],
        shadow: 0,
        noise: 3,
      },
    ],
    ["a tilted phone photo", {}],
    [
      "an upside-down photo",
      {
        corners: [
          [1500, 1980],
          [110, 1930],
          [150, 120],
          [1450, 180],
        ],
      },
    ],
    [
      "a sideways photo",
      {
        outW: 2100,
        outH: 1600,
        corners: [
          [1990, 120],
          [1960, 1500],
          [130, 1480],
          [160, 140],
        ],
      },
    ],
    [
      "a small, dark, noisy photo",
      {
        outW: 1000,
        outH: 1300,
        corners: [
          [80, 70],
          [930, 110],
          [950, 1240],
          [60, 1210],
        ],
        shadow: 0.55,
        noise: 18,
        jpegQuality: 60,
      },
    ],
    ["a photo with the hard shadow of a phone", { hardShadow: 0.5 }],
    ["a sheet that is not flat", { curlMm: 4 }],
    ["a bent sheet in a hard shadow", { hardShadow: 0.4, curlMm: 3 }],
  ];

  for (const [name, opt] of cases) {
    it(`reads ${name}`, async () => {
      const r = await readSheetImage(await simulatePhoto(svg, opt), known);
      assert.ok(r.ok, r.ok ? "" : r.error);
      assert.equal(r.sheetId, 1234);
      assert.equal(r.page, 0);
      assert.equal(r.boxes.length, 45);
      assert.deepEqual(
        r.boxes.filter((b) => b.mark === "absent").map((b) => b.slot),
        crossed,
      );
      assert.equal(r.boxes.filter((b) => b.mark === "unclear").length, 0);
    });
  }

  it("reads pen crosses in a blurred photo and refuses a very blurred one", async () => {
    const pen = page(crossed.map((slot) => drawCross(slot, 45)).join(""));
    const photo = await simulatePhoto(pen, {});
    const blurred = async (sigma: number) => readSheetImage(await sharp(photo).blur(sigma).jpeg().toBuffer(), known);
    const r = await blurred(2);
    assert.ok(r.ok);
    assert.deepEqual(
      r.boxes.filter((b) => b.mark === "absent").map((b) => b.slot),
      crossed,
    );
    assert.ok(!(await blurred(3)).ok);
  });

  it("flags a small stray mark as unclear rather than guessing", async () => {
    const dotSvg = svg.replace("</svg>", `<circle cx="${boxPosition(10, 45).x + 3}" cy="${boxPosition(10, 45).y + 3}" r="0.6" fill="#1a237e"/></svg>`);
    const r = await readSheetImage(await simulatePhoto(dotSvg, {}), known);
    assert.ok(r.ok);
    assert.equal(r.boxes[10].mark, "unclear");
  });

  it("counts a blackened box as crossed, or asks when it is black over its edge", async () => {
    const black = (slot: number, gap: number) => {
      const b = boxPosition(slot, 45);
      return `<rect x="${b.x + gap}" y="${b.y + gap}" width="${b.w - 2 * gap}" height="${b.h - 2 * gap}" fill="#1a237e"/>`;
    };
    const r = await readSheetImage(await simulatePhoto(page(black(10, 0.9) + black(20, 0)), {}), known);
    assert.ok(r.ok);
    assert.deepEqual(
      r.boxes.filter((x) => x.mark !== "present").map((x) => [x.slot, x.mark]),
      [
        [10, "absent"],
        [20, "unclear"],
      ],
    );
  });

  it("leaves a covered box for the teacher and refuses a photo with many", async () => {
    const cover = (from: number, to: number) => {
      const [a, b] = [boxPosition(from, 45), boxPosition(to, 45)];
      return `<rect x="${a.x - 3}" y="${a.y - 0.8}" width="12" height="${b.y - a.y + b.h + 1.6}" fill="#e8e8e8"/>`;
    };
    const some = await readSheetImage(await simulatePhoto(page(cover(5, 7)), {}), known);
    assert.ok(some.ok);
    assert.deepEqual(some.boxes.filter((x) => x.mark === "unclear").map((x) => x.slot), [5, 6, 7]);
    const many = await readSheetImage(await simulatePhoto(page(cover(3, 20)), {}), known);
    assert.ok(!many.ok && /Many boxes/.test(many.error));
  });

  it("never takes a row for the one next to it", async () => {
    // The boxes printed one row lower than the ERP expects, as on badly curled paper.
    const { x } = boxPosition(0, 45);
    const moved = page("").replace(/<rect x="([\d.]+)" y="([\d.]+)" width="5.4"/g, (all, at, y) =>
      Number(at) === x ? `<rect x="${at}" y="${Number(y) + 7.4}" width="5.4"` : all,
    );
    assert.notEqual(moved, page(""));
    const r = await readSheetImage(await simulatePhoto(moved, {}), known);
    assert.ok(!r.ok || r.boxes.slice(0, 25).every((b) => b.mark === "unclear"));
  });

  it("reads the page number of a later page", async () => {
    const page2 = renderSheetPageSvg({ sheetId: 77, page: 1, pageCount: 2, title: "T", letterhead, rows: rows.slice(0, 4) }).replace("</svg>", `${drawCross(2, 4)}</svg>`);
    const r = await readSheetImage(await simulatePhoto(page2, {}), async (id, page) => (id === 77 && page === 1 ? 4 : null));
    assert.ok(r.ok);
    assert.equal(r.page, 1);
    assert.deepEqual(
      r.boxes.map((b) => b.mark),
      ["present", "present", "absent", "present"],
    );
  });

  it("explains what went wrong", async () => {
    const unknown = await readSheetImage(await simulatePhoto(svg, {}), async () => null);
    assert.ok(!unknown.ok && /can't be used/.test(unknown.error));

    const blank = await sharp({ create: { width: 1200, height: 1600, channels: 3, background: "#f4f4f4" } }).jpeg().toBuffer();
    const noCorners = await readSheetImage(blank, known);
    assert.ok(!noCorners.ok && /corner squares/.test(noCorners.error));

    const tiny = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#fff" } }).png().toBuffer();
    const small = await readSheetImage(tiny, known);
    assert.ok(!small.ok && /too small/.test(small.error));

    const junk = await readSheetImage(Buffer.from("not an image"), known);
    assert.ok(!junk.ok && /not an image/.test(junk.error));
  });
});
