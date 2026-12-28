#!/usr/bin/env node
/**
 * Brings the database up to date: runs the numbered files of this folder that
 * have not run on it yet, in order, and remembers them in `schema_migration`.
 *
 *   npm run db:migrate                    run what is missing (a backup is made first)
 *   npm run db:migrate -- --status        only say what is missing
 *   npm run db:migrate -- --baseline=89   once, for a database made before this
 *                                         command: files up to 89 ran by hand
 *   --no-backup                           skip the backup (only when there is another one)
 *
 * `npm start` runs it first, so a new version never starts on an old database.
 * Changing tables needs more rights than the ERP has while running: put such a
 * login in MIGRATE_DATABASE_URL, or type the MySQL root password when asked.
 *
 * A new file: the next number, safe to run twice, and nothing in a file that
 * already ran is changed afterwards. Plain Node, so it needs no build.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";

import mysql from "mysql2/promise";

import { expectedParts, listFiles, missingFiles, withoutDatabaseName } from "./migrate-rules.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const baselineArg = args.find((a) => a.startsWith("--baseline="))?.slice("--baseline=".length);

/** The last file from the time when they were run one by one. */
const LAST_BY_HAND = 89;

/** A problem somebody can solve: shown without a stack. */
class Stop extends Error {}

function login(address) {
  const url = new URL(address);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const asked = url.searchParams.get("allowPublicKeyRetrieval");
  if (!/^\w+$/.test(database)) throw new Stop("The database address has no database name.");
  return {
    host: url.hostname.replace(/^\[|\]$/g, ""),
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    // As in src/db/index.ts: without TLS only on the same computer, or when the address says so.
    keyRetrieval: asked === "true" || (["127.0.0.1", "localhost", "::1", "[::1]"].includes(url.hostname) && asked !== "false"),
  };
}

/** Waits for a database that is still starting, as after a restart of the server. */
async function connect(who, options = {}) {
  const until = Date.now() + 60_000;
  for (;;) {
    try {
      return await mysql.createConnection({
        host: who.host,
        port: who.port,
        user: who.user,
        password: who.password,
        charset: "UTF8MB4_0900_AI_CI",
        allowPublicKeyRetrieval: who.keyRetrieval,
        ...options,
      });
    } catch (e) {
      if (!["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "PROTOCOL_CONNECTION_LOST"].includes(e.code) || Date.now() > until) throw e;
      console.log("The database does not answer yet, trying again ...");
      await sleep(3000);
    }
  }
}

async function askPassword(question) {
  // Readline redraws its line, which would wipe the question off the screen: it writes to nowhere.
  const nowhere = new Writable({ write: (_chunk, _enc, next) => next() });
  const rl = createInterface({ input: process.stdin, output: nowhere, terminal: true });
  process.stdout.write(`${question}(it stays hidden while you type, then press Enter) `);
  const answer = await new Promise((done) => {
    rl.on("close", () => done(null));
    rl.question("", done);
  });
  rl.close();
  process.stdout.write("\n");
  if (answer === null) throw new Stop("Stopped, nothing was changed.");
  return answer;
}

const names = async (db, sql, values) => (await db.query({ sql, values, rowsAsArray: true }))[0].map((r) => String(r[0]));

/** Tables of the database, and the files that ran on it (null: never kept). */
async function readState(db, database) {
  const tables = new Set(await names(db, "SELECT table_name FROM information_schema.tables WHERE table_schema = ?", [database]));
  if (!tables.delete("schema_migration")) return { tables, done: null, checksums: new Map() };
  const [rows] = await db.query("SELECT name, checksum FROM ??.schema_migration", [database]);
  return { tables, done: rows.map((r) => r.name), checksums: new Map(rows.map((r) => [r.name, r.checksum])) };
}

function findProgram(name) {
  const folders = [...(process.env.PATH ?? "").split(path.delimiter), "/usr/local/mysql/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
  return folders.map((f) => path.join(f, name)).find((f) => existsSync(f)) ?? null;
}

/** A failed update is tried again at every restart of the server: the copy from before the first try stays the one to use. */
const REUSE_MS = 60 * 60_000;

/** A compressed copy of the whole database from before `next` ran, readable only by this user of the computer. */
async function backup(who, tableCount, next) {
  const program = findProgram("mysqldump") ?? findProgram("mariadb-dump");
  if (!program) throw new Stop("No backup could be made: the program mysqldump is not on this computer. Install the MySQL client.");
  const folder = path.resolve(process.env.BACKUP_DIR || path.join(homedir(), "erp-backups"));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const start = `${who.database}-before-${next.replace(/\.sql$/, "")}-`;
  const recent = readdirSync(folder)
    .filter((n) => n.startsWith(start) && n.endsWith(".sql.gz"))
    .map((n) => path.join(folder, n))
    .find((p) => Date.now() - statSync(p).mtimeMs < REUSE_MS);
  if (recent) return recent;
  const file = path.join(folder, `${start}${new Date().toISOString().slice(0, 23).replace(/[T:.]/g, "-")}.sql.gz`);
  const gtid = spawnSync(program, ["--help"], { encoding: "utf8" }).stdout?.includes("set-gtid-purged") ? ["--set-gtid-purged=OFF"] : [];
  const dump = spawn(
    program,
    ["--no-defaults", "-h", who.host, "-P", String(who.port), "-u", who.user, "--single-transaction", "--no-tablespaces", "--default-character-set=utf8mb4", ...gtid, who.database],
    { env: { ...process.env, MYSQL_PWD: who.password }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let problems = "";
  dump.stderr.on("data", (d) => (problems += d));
  const ended = new Promise((done) => {
    dump.on("error", () => done(1));
    dump.on("close", done);
  });
  // Looked at on the way: a dump that broke off has no last line.
  let tail = "";
  let tables = 0;
  let rest = "";
  const watch = new Transform({
    transform(chunk, _enc, next) {
      const text = chunk.toString("latin1");
      tail = (tail + text).slice(-300);
      const lines = (rest + text).split("\n");
      rest = lines.pop().slice(0, 100);
      for (const l of lines) if (l.startsWith("CREATE TABLE ")) tables += 1;
      next(null, chunk);
    },
  });
  const partial = `${file}.partial`;
  try {
    await pipeline(dump.stdout, watch, createGzip(), createWriteStream(partial, { mode: 0o600 }));
    const code = await ended;
    if (code !== 0 || !tail.includes("-- Dump completed") || tables < tableCount) {
      throw new Stop(`The backup failed, so nothing was changed. ${problems.trim() || `${tables} of ${tableCount} tables were saved.`}`);
    }
  } catch (e) {
    rmSync(partial, { force: true });
    throw e;
  }
  renameSync(partial, file);
  return file;
}

async function main() {
  try {
    process.loadEnvFile(path.join(HERE, "..", ".env.local"));
  } catch {
    // On a server the settings can come from the system instead of the file.
  }
  if (!process.env.DATABASE_URL) throw new Stop("DATABASE_URL is missing. Fill in .env.local first.");
  const app = login(process.env.DATABASE_URL);
  const owner = process.env.MIGRATE_DATABASE_URL ? login(process.env.MIGRATE_DATABASE_URL) : null;
  if (owner && (owner.database !== app.database || owner.port !== app.port)) {
    throw new Stop("MIGRATE_DATABASE_URL and DATABASE_URL name different databases.");
  }

  const files = listFiles(readdirSync(HERE)).map((f) => {
    const sql = readFileSync(path.join(HERE, f.name), "utf8");
    return { ...f, sql, checksum: createHash("sha256").update(sql).digest("hex") };
  });

  // Looked at with the ERP's own login: when nothing is missing no other is needed.
  const look = await connect(owner ?? app);
  const { tables, done, checksums } = await readState(look, app.database).finally(() => look.end());
  const isNew = tables.size === 0;
  const missing = missingFiles(files, done ?? []);

  const edited = files.filter((f) => checksums.has(f.name) && checksums.get(f.name) !== f.checksum).map((f) => f.name);
  if (edited.length > 0) console.warn(`Changed after they ran, so the change is not in the database: ${edited.join(", ")}. Put it in a new file.`);

  if (!isNew && done === null && baselineArg === undefined) {
    throw new Stop(
      `This database was made before the ERP kept a list of its updates. Say once up to which number the files ran by hand, for example:\n  npm run db:migrate -- --baseline=${LAST_BY_HAND}`,
    );
  }
  if (baselineArg !== undefined && (isNew || done !== null)) {
    throw new Stop(isNew ? "This database is empty: run it without --baseline." : "This database has its list already: run it without --baseline.");
  }
  const baseline = baselineArg === undefined ? [] : files.filter((f) => f.no <= Number(baselineArg));
  if (baselineArg !== undefined && baseline.at(-1)?.no !== Number(baselineArg)) throw new Stop(`There is no file with the number ${baselineArg}.`);
  const plan = missing.filter((f) => !baseline.includes(f));

  if (has("--status")) {
    console.log(plan.length === 0 ? "The database is up to date." : `Missing: ${plan.map((f) => f.name).join(", ")}`);
    return;
  }
  if (plan.length === 0 && baseline.length === 0) {
    console.log("The database is up to date.");
    return;
  }

  let who = owner;
  if (!who) {
    if (!process.stdin.isTTY) {
      throw new Stop(`Database updates are missing (${plan.map((f) => f.name).join(", ")}). Put a login that may change tables in MIGRATE_DATABASE_URL.`);
    }
    who = { ...app, user: "root", password: await askPassword("MySQL root password: ") };
  }

  const db = await connect(who, { multipleStatements: true });
  try {
    // Two servers starting together: the second waits, then finds nothing to do.
    const [[lock]] = await db.query("SELECT GET_LOCK(?, 600) AS got", [`erp_migrate_${app.database}`]);
    if (Number(lock.got) !== 1) throw new Stop("Another update of this database is still running.");
    await db.query("CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci", [app.database]);
    await db.query("USE ??", [app.database]);
    const now = await readState(db, app.database);

    if (now.tables.size > 0 && now.done === null && baseline.length === 0) {
      throw new Stop("This database is not empty, but the ERP's login (DATABASE_URL) can't see its tables. Check the rights of that login.");
    }

    if (baseline.length > 0) {
      const columns = new Set(await names(db, "SELECT CONCAT(table_name, '.', column_name) FROM information_schema.columns WHERE table_schema = ?", [app.database]));
      const absent = [...expectedParts(baseline.map((f) => f.sql))].filter((p) => !(p.includes(".") ? columns.has(p) : now.tables.has(p)));
      if (absent.length > 0) {
        throw new Stop(`Not every file up to ${baselineArg} ran on this database. It has no: ${absent.slice(0, 10).join(", ")}${absent.length > 10 ? ", ..." : ""}`);
      }
    }

    const todo = missingFiles(plan, now.done ?? []);
    if (todo.length === 0 && baseline.length === 0) {
      console.log("The database is up to date.");
      return;
    }
    let saved = null;
    if (now.tables.size > 0 && todo.length > 0 && !has("--no-backup")) {
      saved = await backup(who, now.tables.size, todo[0].name);
      console.log(`Backup: ${saved}`);
    }

    await db.query(`CREATE TABLE IF NOT EXISTS schema_migration (
      name       VARCHAR(190) NOT NULL,
      checksum   CHAR(64)     NOT NULL,
      applied_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      by_hand    TINYINT(1)   NOT NULL DEFAULT 0,
      PRIMARY KEY (name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`);
    if (baseline.length > 0) {
      await db.query("INSERT IGNORE INTO schema_migration (name, checksum, by_hand) VALUES ?", [baseline.map((f) => [f.name, f.checksum, 1])]);
      console.log(`Noted as run by hand: ${baseline.length} files, up to ${baseline.at(-1).name}.`);
    }

    for (const f of todo) {
      try {
        await db.query(withoutDatabaseName(f.sql));
      } catch (e) {
        throw new Stop(`${f.name} failed: ${e.sqlMessage ?? e.message}\nThe files before it are done; this one may be done in part.${saved ? ` The database as it was: ${saved}` : ""}`);
      }
      await db.query("INSERT INTO schema_migration (name, checksum) VALUES (?, ?)", [f.name, f.checksum]);
      console.log(`Done: ${f.name}`);
    }
    console.log(todo.length > 0 ? `The database is up to date (${todo.length} ${todo.length === 1 ? "update" : "updates"}).` : "The database is up to date.");
    if (isNew) console.log("This is a new database. Make the first login with: npm run db:seed");
  } finally {
    await db.end().catch(() => {});
  }
}

main().catch((e) => {
  console.error(e instanceof Stop ? e.message : e.code === "ER_ACCESS_DENIED_ERROR" ? "The database refused this user name or password." : e);
  process.exit(1);
});
