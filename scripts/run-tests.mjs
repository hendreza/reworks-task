import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
await mkdir("outputs/tests", { recursive: true });
await build({
  entryPoints: ["tests/extraction.test.ts"],
  outfile: "outputs/tests/extraction.test.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
});
const r = spawnSync(
  process.execPath,
  ["--test", "outputs/tests/extraction.test.mjs"],
  { stdio: "inherit" },
);
process.exit(r.status ?? 1);
