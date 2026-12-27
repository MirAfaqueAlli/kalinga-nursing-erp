import { config } from "dotenv";

config({ path: ".env.local" });

/** The automatic fee reminders of today, if they didn't go out yet. The ERP does this by itself every morning. */
async function main() {
  const { pool } = await import("../db");
  const { runDailyReminders } = await import("../lib/reminders");
  try {
    console.log("Fee reminders:", JSON.stringify(await runDailyReminders()));
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Fee reminders failed:", error);
  process.exit(1);
});
