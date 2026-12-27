import { config } from "dotenv";

config({ path: ".env.local" });

async function main() {
  const { pool } = await import("../db");
  const { processOutbox } = await import("../lib/messaging/outbox");

  try {
    const summary = await processOutbox({ limit: 50 });
    console.log("Outbox processed:", summary);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
