import { execFileSync } from "node:child_process";

export default async function globalTeardown() {
  execFileSync("npx", ["tsx", "e2e/db-cli.ts", "cleanup"], {
    stdio: "inherit",
    cwd: process.cwd(),
    env: process.env,
  });
}
