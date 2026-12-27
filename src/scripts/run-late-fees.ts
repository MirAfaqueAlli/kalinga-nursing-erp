import { config } from "dotenv";

config({ path: ".env.local" });

/** Daily job: post late fines on overdue installments. Run before `fees:remind`. */
async function main() {
  const { pool } = await import("../db");
  const { runDailyLateFees } = await import("../lib/billing");

  const asOfArg = process.argv[2]?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0];

  try {
    const summary = await runDailyLateFees({ asOfDateIso: asOfArg, actorUserId: null });
    console.log("Daily late fees complete:", JSON.stringify(summary, null, 2));
    if (summary.failures.length > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Late fees cron job failed:", error);
  process.exit(1);
});
