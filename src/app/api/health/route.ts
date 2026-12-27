import type { RowDataPacket } from "mysql2";

import { pool } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         DATABASE() AS db,
         NOW() AS server_time,
         (SELECT COUNT(*) FROM information_schema.tables
            WHERE table_schema = DATABASE()) AS table_count`,
    );

    const row = rows[0];
    return Response.json({
      status: "ok",
      db: row.db,
      serverTime: row.server_time,
      tableCount: Number(row.table_count),
    });
  } catch (error) {
    return Response.json(
      {
        status: "error",
        message: error instanceof Error ? error.message : "unknown error",
      },
      { status: 500 },
    );
  }
}
