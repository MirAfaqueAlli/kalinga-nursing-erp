import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { expectedParts, listFiles, missingFiles, withoutDatabaseName } from "../../../database/migrate-rules.mjs";

const FOLDER = path.join(process.cwd(), "database");

describe("database updates", () => {
  it("puts the numbered files in order, without the one that makes the database", () => {
    const files = listFiles(["100_c.sql", "02_b.sql", "00_create_database.sql", "create_users.example.sql", "migrate.mjs", "9_a.sql"]);
    assert.deepEqual(files.map((f) => f.name), ["02_b.sql", "9_a.sql", "100_c.sql"]);
  });

  it("refuses two files with one number", () => {
    assert.throws(() => listFiles(["84_a.sql", "84_b.sql"]), /Two files have the number 84/);
  });

  it("finds what has not run, also a file in between", () => {
    const files = listFiles(["01_a.sql", "02_b.sql", "03_c.sql"]);
    assert.deepEqual(missingFiles(files, ["01_a.sql", "03_c.sql"]).map((f) => f.name), ["02_b.sql"]);
    assert.deepEqual(missingFiles(files, files.map((f) => f.name)), []);
  });

  it("runs a file in the database of the address", () => {
    assert.equal(withoutDatabaseName("-- x\nUSE nursing_erp;\nSELECT 1;").includes("nursing_erp"), false);
    assert.equal(withoutDatabaseName("SELECT 'we USE it';"), "SELECT 'we USE it';");
  });

  it("knows the tables and columns the files leave behind", () => {
    const parts = expectedParts([
      "CREATE TABLE a (x INT); -- CREATE TABLE no (x INT);\nALTER TABLE a ADD COLUMN y INT, ADD COLUMN z INT AFTER y;",
      "ALTER TABLE a DROP COLUMN y; CREATE TABLE IF NOT EXISTS b (x INT); DROP TABLE IF EXISTS b;",
    ]);
    assert.deepEqual([...parts].sort(), ["a", "a.z"]);
  });

  it("the files of the ERP: no number twice, none missing, no other database named", () => {
    const files = listFiles(readdirSync(FOLDER));
    assert.deepEqual(files.map((f) => f.no), files.map((_, i) => i + 1));
    for (const f of files) {
      const code = withoutDatabaseName(readFileSync(path.join(FOLDER, f.name), "utf8")).replace(/^--.*$/gm, "");
      assert.equal(code.includes("nursing_erp"), false, f.name);
    }
  });
});
