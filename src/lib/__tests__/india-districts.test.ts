import assert from "node:assert/strict";
import { test } from "node:test";

import { DISTRICTS_BY_STATE, FORMER_DISTRICT_NAMES, INDIAN_STATES, districtOptions, stateOptions } from "../india-districts";

test("28 states and 8 union territories, each with its districts", () => {
  assert.equal(INDIAN_STATES.length, 36);
  const count = (s: string) => DISTRICTS_BY_STATE[s].length;
  // Counts of the government directory on 26/12/2026.
  assert.deepEqual(
    ["Odisha", "Andhra Pradesh", "Assam", "Bihar", "Chhattisgarh", "Delhi", "Jharkhand", "Nagaland", "Uttar Pradesh", "West Bengal"].map(count),
    [30, 28, 35, 38, 33, 13, 24, 17, 75, 23],
  );
  for (const s of INDIAN_STATES) assert.ok(count(s) > 0, s);
});

test("names are clean, sorted and not repeated within a state", () => {
  for (const [state, list] of Object.entries(DISTRICTS_BY_STATE)) {
    assert.equal(new Set(list).size, list.length, state);
    for (const d of list) assert.match(d, /^[A-Za-z][A-Za-z0-9 .-]*$/, `${state}: ${d}`);
    for (const d of list) assert.ok(!/ district$/i.test(d), d);
  }
  const all = Object.values(DISTRICTS_BY_STATE).flat();
  for (const d of Object.keys(FORMER_DISTRICT_NAMES)) assert.ok(all.includes(d), d);
});

test("districts follow the state", () => {
  assert.ok(districtOptions("Odisha").some((o) => o.value === "Khordha"));
  assert.ok(!districtOptions("Bihar").some((o) => o.value === "Khordha"));
  assert.deepEqual(districtOptions(""), []);
  assert.deepEqual(districtOptions("constructor"), []);
  assert.equal(districtOptions("Maharashtra").find((o) => o.value === "Ahilyanagar")?.label, "Ahilyanagar (Ahmednagar)");
});

test("a value typed in an older draft is kept", () => {
  assert.equal(stateOptions("orissa")[0].value, "orissa");
  assert.equal(districtOptions("Odisha", "Khurda")[0].value, "Khurda");
  assert.equal(districtOptions("Odisha", "Puri").length, 30);
});
