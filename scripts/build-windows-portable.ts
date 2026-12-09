import { runBuildPortableCli } from "./build-portable";

// Thin wrapper preserved for backward script compatibility.
const rawArgs = process.argv.slice(2);
const hasTarget = rawArgs.some((arg) => arg === "--target" || arg.startsWith("--target="));
const args = hasTarget ? rawArgs : ["--target=windows_x86-64", ...rawArgs];

runBuildPortableCli(args).catch((err) => {
  console.error(err);
  process.exit(1);
});
