// Smoke test of the Docker image: builds it, starts a throwaway container (Claude mocked, a password,
// a fresh data volume), runs tests/docker against it in a headless browser, and removes the container
// and volume.
//   npm run test:docker
import { spawnSync } from "node:child_process";

const IMAGE = "ai-workflow-automation:smoke";
const CONTAINER = "tributary-smoke";
const VOLUME = "tributary-smoke-data";
const PORT = process.env.DOCKER_SMOKE_PORT || "4177";
const PASSWORD = "smoke-test-password";
const URL = `http://127.0.0.1:${PORT}`;

/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {import("node:child_process").SpawnSyncOptions} [options]
 */
const run = (cmd, args, options) => spawnSync(cmd, args, { stdio: "inherit", ...options });
/**
 * @param {string} cmd
 * @param {string[]} args
 */
const quiet = (cmd, args) => spawnSync(cmd, args, { stdio: "ignore" });

function cleanUp() {
  quiet("docker", ["rm", "-f", CONTAINER]);
  quiet("docker", ["volume", "rm", "-f", VOLUME]);
}

async function waitForApp() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${URL}/login`)).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  throw new Error(`The container didn't answer at ${URL} within 60 seconds.`);
}

if (run("docker", ["build", "-t", IMAGE, "."]).status !== 0) process.exit(1);
cleanUp(); // left over from an interrupted run

let status = 1;
try {
  const started = run("docker", [
    "run",
    "-d",
    "--init",
    "--name",
    CONTAINER,
    "-p",
    `127.0.0.1:${PORT}:3000`,
    "-v",
    `${VOLUME}:/app/data`,
    "-e",
    "MOCK_CLAUDE=1",
    "-e",
    `APP_PASSWORD=${PASSWORD}`,
    IMAGE,
  ]);
  if (started.status !== 0) throw new Error("The container didn't start.");

  await waitForApp();
  status =
    run("npx", ["playwright", "test", "--config", "playwright.docker.config.ts", ...process.argv.slice(2)], {
      env: {
        ...process.env,
        DOCKER_SMOKE_CONTAINER: CONTAINER,
        DOCKER_SMOKE_PASSWORD: PASSWORD,
        DOCKER_SMOKE_PORT: PORT,
      },
    }).status ?? 1;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
} finally {
  if (status !== 0) run("docker", ["logs", "--tail", "50", CONTAINER]);
  cleanUp();
}

process.exit(status);
