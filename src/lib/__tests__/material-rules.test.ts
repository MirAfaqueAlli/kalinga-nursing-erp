import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { endingToStore, fileProblem, isNew, kindOf, readLink, sizeText, titleFromFile, toCopy } from "../material-rules";

const bytes = (...x: Array<number | string>) =>
  Uint8Array.from(x.flatMap((v) => (typeof v === "string" ? [...v].map((c) => c.charCodeAt(0)) : [v])));

describe("files of study materials", () => {
  it("takes PDF, photos, Word and PowerPoint up to 20 MB", () => {
    for (const name of ["Notes.PDF", "a.jpg", "a.jpeg", "a.png", "a.webp", "a.doc", "a.docx", "a.ppt", "Unit 1.v2.pptx"])
      assert.equal(fileProblem({ name, size: 1000 }), null, name);
    for (const name of ["a.exe", "a.html", "a.svg", "a.zip", "noending", "a.pdf.js"])
      assert.match(fileProblem({ name, size: 1000 }) ?? "", /Only PDF/, name);
    assert.match(fileProblem({ name: "a.pdf", size: 0 }) ?? "", /empty/);
    assert.equal(fileProblem({ name: "a.pdf", size: 20 * 1024 * 1024 }), null);
    assert.match(fileProblem({ name: "a.pdf", size: 20 * 1024 * 1024 + 1 }) ?? "", /larger than 20 MB/);
  });

  it("looks inside a file, not only at its name", () => {
    assert.equal(endingToStore("a.pdf", bytes("%PDF-1.7")), "pdf");
    assert.equal(endingToStore("a.JPEG", bytes(0xff, 0xd8, 0xff, 0xe0)), "jpg");
    assert.equal(endingToStore("a.pptx", bytes("PK", 3, 4)), "pptx");
    assert.equal(endingToStore("a.ppt", bytes(0xd0, 0xcf, 0x11, 0xe0)), "ppt");
    assert.equal(endingToStore("a.webp", bytes("RIFF", 1, 2, 3, 4, "WEBP")), "webp");
    assert.equal(endingToStore("a.pdf", bytes("<html>")), null);
    assert.equal(endingToStore("a.docx", bytes("%PDF-1.7")), null);
    assert.equal(endingToStore("a.exe", bytes("MZ")), null);
  });

  it("names a file and tells its size", () => {
    assert.equal(titleFromFile("unit_2-vital  signs.pdf"), "unit 2-vital signs");
    assert.equal(sizeText(300), "1 KB");
    assert.equal(sizeText(1_572_864), "1.5 MB");
    assert.equal(sizeText(null), null);
  });
});

describe("links of study materials", () => {
  it("completes and checks web addresses", () => {
    assert.equal(readLink("www.who.int/health"), "https://www.who.int/health");
    assert.equal(readLink(" https://youtu.be/abc "), "https://youtu.be/abc");
    assert.equal(readLink("example.org:8080/a"), "https://example.org:8080/a");
    for (const bad of ["", "notes", "javascript:alert(1)", "data:text/html,x", "ftp://a.org/x", "two words.com", "https://user:pw@a.org", "http://"])
      assert.equal(readLink(bad), null, bad);
  });

  it("tells YouTube from other links and files", () => {
    assert.equal(kindOf({ fileUrl: null, linkUrl: "https://m.youtube.com/watch?v=1" }), "youtube");
    assert.equal(kindOf({ fileUrl: null, linkUrl: "https://notyoutube.com/x" }), "link");
    assert.equal(kindOf({ fileUrl: "/api/files/study-materials/1.pptx", linkUrl: null }), "slides");
  });
});

it("a material is new for a week", () => {
  assert.equal(isNew("2026-12-24 10:00:00", "2026-12-24"), true);
  assert.equal(isNew("2026-12-18 10:00:00", "2026-12-24"), true);
  assert.equal(isNew("2026-12-17 10:00:00", "2026-12-24"), false);
});

it("copies only what the batch doesn't have", () => {
  const f = (fileUrl: string | null, linkUrl: string | null = null) => ({ fileUrl, linkUrl });
  assert.deepEqual(toCopy([f("a"), f("b"), f("b"), f(null, "x"), f(null)], [f("a")]), [f("b"), f(null, "x")]);
});
