/** Pure rules of `migrate.mjs`: which database files are missing, and whether a database really has the old ones. */

/** The first file only makes the database; `migrate.mjs` does that itself, under the name in the address. */
const MAKES_DATABASE = 0;

/**
 * The numbered files, in order.
 * @param {string[]} names
 * @returns {{ no: number, name: string }[]}
 */
export function listFiles(names) {
  const files = names
    .flatMap((name) => {
      const m = /^(\d+)_[a-z0-9_]+\.sql$/i.exec(name);
      return m ? [{ no: Number(m[1]), name }] : [];
    })
    .filter((f) => f.no !== MAKES_DATABASE)
    .sort((a, b) => a.no - b.no);
  files.forEach((f, i) => {
    if (i > 0 && files[i - 1].no === f.no) throw new Error(`Two files have the number ${f.no}: ${files[i - 1].name} and ${f.name}.`);
  });
  return files;
}

/**
 * The files that have not run here.
 * @template {{ name: string }} T
 * @param {T[]} files
 * @param {Iterable<string>} done
 * @returns {T[]}
 */
export function missingFiles(files, done) {
  const ran = new Set(done);
  return files.filter((f) => !ran.has(f.name));
}

/**
 * The file without the lines that name the database, so it runs in the one the address names.
 * @param {string} sql
 */
export function withoutDatabaseName(sql) {
  return sql.replace(/^\s*USE\s+`?\w+`?\s*;/gim, "");
}

/** @param {string} sql */
const withoutComments = (sql) => sql.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)(--\s.*|#.*)$/gm, "$1");

/**
 * The tables and added columns a database has once these files ran: "table" and "table.column".
 * @param {string[]} contents the files, in order
 * @returns {Set<string>}
 */
export function expectedParts(contents) {
  /** @type {Set<string>} */
  const parts = new Set();
  for (const content of contents) {
    for (const statement of withoutComments(content).split(";")) {
      const made = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?(\w+)`?/i.exec(statement);
      if (made) parts.add(made[1]);
      const gone = /^\s*DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?`?(\w+)`?/i.exec(statement);
      if (gone) for (const p of [...parts]) if (p === gone[1] || p.startsWith(`${gone[1]}.`)) parts.delete(p);
      const changed = /^\s*ALTER\s+TABLE\s+`?(\w+)`?/i.exec(statement);
      if (!changed) continue;
      for (const m of statement.matchAll(/\bADD\s+COLUMN\s+`?(\w+)`?/gi)) parts.add(`${changed[1]}.${m[1]}`);
      for (const m of statement.matchAll(/\bDROP\s+COLUMN\s+`?(\w+)`?/gi)) parts.delete(`${changed[1]}.${m[1]}`);
    }
  }
  return parts;
}
