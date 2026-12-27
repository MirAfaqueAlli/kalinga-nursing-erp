export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  try {
    const { syncPermissionsToDb } = await import("@/lib/permission-sync");
    await syncPermissionsToDb();
  } catch (error) {
    console.warn(
      "[instrumentation] Skipped permission sync on startup:",
      error instanceof Error ? error.message : String(error),
    );
  }

  const { startDailyJobs } = await import("@/lib/daily-jobs");
  startDailyJobs();
}
