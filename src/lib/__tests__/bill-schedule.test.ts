import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dueDatesProblem, fillPaid, spreadBill, type Slot } from "../bill-schedule";

const slot = (installmentNo: number, dueDate: string, amountPaise: number): Slot => ({ installmentNo, dueDate, amountPaise });
const plan = [slot(1, "2026-12-10", 1000), slot(2, "2027-03-10", 1000), slot(3, "2027-06-10", 1000)];
const run = (x: Partial<Parameters<typeof spreadBill>[0]>) =>
  spreadBill({ plan, charges: [], fines: new Map(), loose: 0, discount: 0, paid: new Map(), ...x }).map((s) => s.amountPaise);

describe("spreading a bill", () => {
  it("leaves the plan as it is when there is nothing else", () => assert.deepEqual(run({}), [1000, 1000, 1000]));
  it("keeps a charge on its own date", () => {
    const r = spreadBill({ plan, charges: [slot(4, "2027-12-31", 300)], fines: new Map(), loose: 0, discount: 0, paid: new Map() });
    assert.deepEqual(r[3], slot(4, "2027-12-31", 300));
    assert.equal(r[0].amountPaise, 1000);
  });
  it("puts a charge without a date on the next open instalment, not on a paid one", () =>
    assert.deepEqual(run({ loose: 200, paid: new Map([[1, 1000]]) }), [1000, 1200, 1000]));
  it("leaves a charge where it was already paid", () => assert.deepEqual(run({ loose: 200, paid: new Map([[1, 1200]]) }), [1200, 1000, 1000]));
  it("keeps a late fine on its instalment", () => assert.deepEqual(run({ fines: new Map([[2, 50]]), paid: new Map([[1, 1000]]) }), [1000, 1050, 1000]));
  it("keeps the fine of an instalment that is gone", () => assert.deepEqual(run({ fines: new Map([[9, 50]]) }), [1050, 1000, 1000]));
  it("takes a discount off what is unpaid", () => assert.deepEqual(run({ discount: 1000, paid: new Map([[1, 1000]]) }), [1000, 500, 500]));
  it("touches a charge only when the fees are used up", () => {
    const charges = [slot(4, "2027-12-31", 300)];
    assert.deepEqual(run({ charges, discount: 3000 }), [0, 0, 0, 300]);
    assert.deepEqual(run({ charges, discount: 3100 }), [0, 0, 0, 200]);
  });
  it("takes a returned deposit off like a discount", () => assert.deepEqual(run({ loose: -600 }), [800, 800, 800]));
  it("adds up", () => {
    const r = run({ charges: [slot(4, "2027-01-01", 777)], fines: new Map([[1, 33]]), loose: 101, discount: 555, paid: new Map([[1, 400], [4, 100]]) });
    assert.equal(r.reduce((n, x) => n + x, 0), 3000 + 777 + 33 + 101 - 555);
  });
});

describe("new instalments for somebody who paid already", () => {
  const plan: Slot[] = [slot(1, "2026-12-31", 1000), slot(2, "2027-03-10", 1000), slot(3, "2027-06-10", 1000)];
  const paid = (n: number) => fillPaid(plan, n).map((x) => [x.amountPaise, x.paidPaise]);
  it("fills the oldest first", () => {
    assert.deepEqual(paid(0), [[1000, 0], [1000, 0], [1000, 0]]);
    assert.deepEqual(paid(1400), [[1000, 1000], [1000, 400], [1000, 0]]);
  });
  it("keeps all the money when more was paid than the fees", () => assert.deepEqual(paid(3200), [[1000, 1000], [1000, 1000], [1200, 1200]]));
});

describe("last dates", () => {
  const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  it("must all be there, in order and inside the year", () => {
    assert.equal(dueDatesProblem(["2026-12-10", "2027-03-10"], 2, "2026-08-01", ok), null);
    assert.match(dueDatesProblem(["2026-12-10"], 2, null, ok)!, /every/);
    assert.match(dueDatesProblem(["2026-12-10", ""], 2, null, ok)!, /instalment 2/);
    assert.match(dueDatesProblem(["2026-12-10", "2026-12-10"], 2, null, ok)!, /after/);
    assert.match(dueDatesProblem(["2026-01-10"], 1, "2026-08-01", ok)!, /before/);
  });
});

describe("a discount in whole rupees", () => {
  it("leaves whole rupees on every instalment", () => {
    const plan: Slot[] = [slot(1, "2026-12-31", 2200000), slot(2, "2027-03-10", 2000000), slot(3, "2027-06-10", 2000000), slot(4, "2027-09-10", 2000000)];
    const r = spreadBill({ plan, charges: [], fines: new Map(), loose: 0, discount: 5000000, paid: new Map() });
    assert.ok(r.every((x) => x.amountPaise % 100 === 0));
    assert.equal(r.reduce((n, x) => n + x.amountPaise, 0), 3200000);
  });
});
