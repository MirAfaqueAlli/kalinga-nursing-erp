import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isDuplicate, isForeignKeyError, isInUse, isMissingTable, isPendingMigration } from "../db-errors";

// Drizzle throws a DrizzleQueryError whose `cause` holds the mysql2 error with the code.
const wrapped = (code: string) => Object.assign(new Error("Failed query: ..."), { cause: Object.assign(new Error(code), { code }) });

describe("db-errors", () => {
  it("recognises codes on the error itself and on a wrapped cause", () => {
    assert.equal(isDuplicate({ code: "ER_DUP_ENTRY" }), true);
    assert.equal(isDuplicate(wrapped("ER_DUP_ENTRY")), true);
    assert.equal(isForeignKeyError(wrapped("ER_NO_REFERENCED_ROW_2")), true);
    assert.equal(isInUse(wrapped("ER_ROW_IS_REFERENCED_2")), true);
    assert.equal(isMissingTable(wrapped("ER_NO_SUCH_TABLE")), true);
    assert.equal(isPendingMigration(wrapped("ER_BAD_FIELD_ERROR")), true);
  });
  it("does not match other errors", () => {
    assert.equal(isDuplicate(wrapped("ER_NO_SUCH_TABLE")), false);
    assert.equal(isDuplicate(new Error("boom")), false);
    assert.equal(isDuplicate(null), false);
    assert.equal(isInUse(wrapped("ER_DUP_ENTRY")), false);
  });
});
