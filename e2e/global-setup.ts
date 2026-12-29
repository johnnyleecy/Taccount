import { execFileSync } from "node:child_process";

export default async function globalSetup() {
  execFileSync("npx", ["tsx", "e2e/db-cli.ts", "setup"], {
    stdio: "inherit",
    cwd: process.cwd(),
    env: process.env,
  });
}
