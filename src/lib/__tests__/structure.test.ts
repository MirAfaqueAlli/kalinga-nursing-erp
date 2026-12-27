import assert from "node:assert/strict";
import test from "node:test";

import { datesOverlap } from "../date-utils";

test("datesOverlap detects overlapping and touching academic year ranges", () => {
  // Strictly disjoint consecutive years
  assert.equal(
    datesOverlap("2025-04-01", "2026-03-31", "2026-04-01", "2027-03-31"),
    false,
  );
  // Touching boundary date counts as overlap
  assert.equal(
    datesOverlap("2025-04-01", "2026-04-01", "2026-04-01", "2027-03-31"),
    true,
  );
  // Contained / partial overlap
  assert.equal(
    datesOverlap("2026-01-01", "2026-12-31", "2026-06-01", "2027-05-31"),
    true,
  );
  // Missing dates do not trigger overlap
  assert.equal(datesOverlap(null, "2026-03-31", "2026-01-01", "2026-12-31"), false);
});
