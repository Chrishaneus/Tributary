// Runs the screenshot tests (playwright.visual.config.ts) in Playwright's Docker image, so they render
// the same as in CI. Extra arguments go to Playwright:
//   npm run test:visual:docker
//   npm run test:visual:docker -- --update-snapshots
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";

const { version } = JSON.parse(readFileSync("node_modules/@playwright/test/package.json", "utf8"));
const IMAGE = `mcr.microsoft.com/playwright:v${version}-noble`;

// Runs as you, not root, so the build and the screenshots it writes stay yours. The repository's
// node_modules is used as is (both are Linux); Windows and macOS need the CI job instead.
const user = process.platform === "linux" ? ["--user", `${os.userInfo().uid}:${os.userInfo().gid}`] : [];
const result = spawnSync(
  "docker",
  [
    "run",
    "--rm",
    "--init",
    "--ipc=host",
    ...user,
    "-e",
    "HOME=/tmp",
    "-e",
    "CI",
    "-e",
    "APP_BUILT",
    "-v",
    `${process.cwd()}:/work`,
    "-w",
    "/work",
    IMAGE,
    "npx",
    "playwright",
    "test",
    "--config",
    "playwright.visual.config.ts",
    ...process.argv.slice(2),
  ],
  { stdio: "inherit" },
);

process.exit(result.status ?? 1);
