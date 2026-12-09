// Unified single-executable entrypoint for Cadence Portable (Windows, macOS, Linux).
// Spawning with `--server` runs the Cadence backend/bot server; otherwise launches Portable Manager.

if (process.argv.includes("--server")) {
  await import("../server/index");
} else {
  const { startPortableManager } = await import("./manager");
  await startPortableManager();
}
