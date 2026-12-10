#!/usr/bin/env node
/** The gate: typecheck, then tests. Postgres tests run only when DATABASE_URL is set. */
import { spawnSync } from "node:child_process";

const steps = [
  ["typecheck", ["run", "typecheck"]],
  ["test", ["test"]],
];

for (const [name, args] of steps) {
  console.log(`\n▶ ${name}`);
  const result = spawnSync("npm", args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    console.error(`\n✖ gate failed at: ${name}`);
    process.exit(result.status ?? 1);
  }
}
console.log("\n✓ gate green");
