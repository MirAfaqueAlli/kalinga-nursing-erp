import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";

import { env } from "@/lib/env";

import * as relations from "./relations";
import * as schema from "./schema";

type GlobalWithPool = typeof globalThis & {
  __erpPool?: mysql.Pool;
};

const globalWithPool = globalThis as GlobalWithPool;

function createPool(): mysql.Pool {
  const url = new URL(env.DATABASE_URL);
  const isLoopback =
    url.hostname === "127.0.0.1" ||
    url.hostname === "localhost" ||
    url.hostname === "::1" ||
    url.hostname === "[::1]";
  const allowPublicKeyRetrievalParam = url.searchParams.get(
    "allowPublicKeyRetrieval",
  );
  const allowPublicKeyRetrieval =
    allowPublicKeyRetrievalParam === "true" ||
    (isLoopback && allowPublicKeyRetrievalParam !== "false");

  return mysql.createPool({
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ""),
    allowPublicKeyRetrieval,
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 10,
    idleTimeout: 60_000,
    timezone: "Z",
    dateStrings: true,
  });
}

export const pool: mysql.Pool = globalWithPool.__erpPool ?? createPool();

if (env.NODE_ENV !== "production") {
  globalWithPool.__erpPool = pool;
}

const fullSchema = { ...schema, ...relations };

export const db = drizzle(pool, { schema: fullSchema, mode: "default" });

export type Db = typeof db;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export function withTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
