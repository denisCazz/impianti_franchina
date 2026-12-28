// Daily backup: the app checks every hour and backupDatabaseToR2 skips it if the last one is recent.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  const { ensureReady } = await import("./lib/bootstrap");
  const { backupDatabaseToR2 } = await import("./lib/backup");
  setInterval(async () => {
    try {
      await ensureReady();
      await backupDatabaseToR2(false);
    } catch (error) {
      console.error("Backup giornaliero non riuscito", error);
    }
  }, 60 * 60_000).unref();
}
