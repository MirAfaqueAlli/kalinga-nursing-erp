import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { groupInternships } from "../internship-rules";

const subject = (ccId: number, programmeId: number, hours: number) => ({ ccId, code: `S${ccId}`, title: `Subject ${ccId}`, programmeId, yearNo: programmeId === 1 ? 4 : 3, hours });

describe("groupInternships", () => {
  it("leaves an internship of one subject as it is", () => {
    assert.deepEqual(groupInternships([subject(1, 1, 1150)]), [{ ...subject(1, 1, 1150), ccIds: [1] }]);
  });

  it("takes the clinical areas of a course together", () => {
    const [bsc, gnm, ...more] = groupInternships([subject(1, 1, 1150), ...[258, 258, 86, 344, 86].map((h, i) => subject(10 + i, 2, h))]);
    assert.equal(more.length, 0);
    assert.equal(bsc.hours, 1150);
    assert.deepEqual([gnm.ccId, gnm.code, gnm.title, gnm.hours, gnm.ccIds], [10, "S10 to S14", "Integrated Supervised Internship", 1032, [10, 11, 12, 13, 14]]);
  });
});
