import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildLetterhead,
  displayWebsite,
  layoutPdfLetterhead,
  normalisePrincipalName,
  principalSignatureLines,
  uploadedFileName,
} from "../letterhead-rules";
import { buildPdf } from "../pdf";

const inst = {
  name: "Kalinga Nursing College",
  address: "Patia,  Bhubaneswar",
  phone: "0674 2725000",
  email: "office@knc.edu.in",
  website: "https://knc.edu.in/",
  councilRegNo: "OCNM/123",
  universityAffiliation: "Utkal University",
  logoUrl: "/uploads/logo-1.png",
};

describe("buildLetterhead", () => {
  it("joins contact and registration details", () => {
    const lh = buildLetterhead(inst);
    assert.equal(lh.name, "Kalinga Nursing College");
    assert.equal(lh.address, "Patia, Bhubaneswar");
    assert.equal(lh.contactLine, "Tel: 0674 2725000 | office@knc.edu.in | knc.edu.in");
    assert.equal(lh.registrationLine, "Council Reg. No. OCNM/123 | Affiliated to Utkal University");
  });

  it("leaves out empty parts and falls back on a name", () => {
    const lh = buildLetterhead({ ...inst, name: " ", phone: "", email: null, website: null, councilRegNo: null, universityAffiliation: "" });
    assert.equal(lh.name, "Nursing College");
    assert.equal(lh.contactLine, null);
    assert.equal(lh.registrationLine, null);
    assert.equal(buildLetterhead(null).name, "Nursing College");
  });

  it("shows websites without the scheme", () => {
    assert.equal(displayWebsite("http://www.example.org//"), "www.example.org");
    assert.equal(displayWebsite(""), null);
  });
});

describe("principalSignatureLines", () => {
  it("prints the name and title when set", () => {
    assert.deepEqual(principalSignatureLines(" Dr.  A. Mohanty "), ["Dr. A. Mohanty", "Principal"]);
  });
  it("falls back to a generic line", () => {
    assert.deepEqual(principalSignatureLines(null), ["Principal / Authorized Signatory"]);
    assert.deepEqual(principalSignatureLines("  "), ["Principal / Authorized Signatory"]);
  });
  it("normalises typed names", () => {
    assert.equal(normalisePrincipalName("  Prof.   S. Das "), "Prof. S. Das");
    assert.equal(normalisePrincipalName(null), "");
  });
});

describe("uploadedFileName", () => {
  it("accepts only files in /uploads", () => {
    assert.equal(uploadedFileName("/uploads/logo-1.png"), "logo-1.png");
    assert.equal(uploadedFileName("/uploads/../.env"), null);
    assert.equal(uploadedFileName("/uploads/.hidden"), null);
    assert.equal(uploadedFileName("https://evil.example/logo.png"), null);
    assert.equal(uploadedFileName("/uploads/sub/logo.png"), null);
    assert.equal(uploadedFileName(null), null);
  });
});

describe("layoutPdfLetterhead", () => {
  it("places the logo on the left and text to its right", () => {
    const logo = { jpeg: Buffer.from([0xff, 0xd8, 0xff, 0xd9]), width: 200, height: 100 };
    const out = layoutPdfLetterhead(buildLetterhead(inst), logo);
    assert.equal(out.images.length, 1);
    assert.equal(out.images[0].w, 62);
    assert.equal(out.images[0].h, 31);
    assert.ok(out.texts.every((t) => t.x >= 42 + 62));
    assert.equal(out.texts[0].text, "KALINGA NURSING COLLEGE");
    assert.equal(out.lines.length, 2);
    assert.ok(out.bottomY < out.texts[out.texts.length - 1].y);
  });

  it("works without a logo", () => {
    const out = layoutPdfLetterhead(buildLetterhead(inst), null);
    assert.equal(out.images.length, 0);
    assert.ok(out.bottomY > 700);
  });
});

describe("buildPdf", () => {
  it("embeds an image once and keeps a valid xref", () => {
    const logo = { jpeg: Buffer.from([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), width: 2, height: 2 };
    const pdf = buildPdf([
      { texts: [{ text: "Hi", x: 10, y: 10, size: 10 }], images: [{ image: logo, x: 0, y: 0, w: 10, h: 10 }], lines: [{ x1: 0, y1: 0, x2: 5, y2: 5 }] },
      { texts: [], images: [{ image: logo, x: 0, y: 0, w: 10, h: 10 }] },
    ]);
    const text = pdf.toString("latin1");
    assert.equal(text.match(/\/Subtype \/Image/g)?.length, 1);
    assert.match(text, /\/Im1 Do/);
    assert.match(text, /0\.80 w 0\.00 0\.00 m 5\.00 5\.00 l S/);
    // Every xref offset points at "N 0 obj".
    const start = Number(/startxref\n(\d+)/.exec(text)![1]);
    const xref = text.slice(start).split("\n").slice(3).filter((l) => / n $/.test(l));
    xref.forEach((l, i) => {
      const off = Number(l.slice(0, 10));
      assert.equal(text.slice(off, off + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`);
    });
  });
});

describe("PDF text", () => {
  it("spells typographic characters in ASCII instead of '?'", () => {
    const pdf = buildPdf([{ texts: [{ text: "RECEIPT — ORIGINAL · ₹ 500 “ok” Śrī", x: 0, y: 0, size: 10 }] }]).toString("latin1");
    assert.match(pdf, /\(RECEIPT - ORIGINAL \| Rs\. 500 "ok" Sri\) Tj/);
  });
});
