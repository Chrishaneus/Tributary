// Smoke test of the Docker image: builds it, starts a throwaway container (Claude mocked, a password,
// a fresh data volume), runs tests/docker against it in a headless browser, and removes the container
// and volume.
//   npm run test:docker
import { spawnSync } from "node:child_process";
import { PORTS } from "../tests/ports.js";

// An image that's built already (CI builds it with a layer cache), or none to build one here.
const BUILT_IMAGE = process.env.DOCKER_SMOKE_IMAGE;
const IMAGE = BUILT_IMAGE || "ai-workflow-automation:smoke";
const CONTAINER = "tributary-smoke";
const VOLUME = "tributary-smoke-data";
const PORT = process.env.DOCKER_SMOKE_PORT || String(PORTS.docker);
const PASSWORD = "smoke-test-password";
const URL = `http://127.0.0.1:${PORT}`;

/**
 * @param {string} command
 * @param {string[]} args
 * @param {import("node:child_process").SpawnSyncOptions} [options]
 */
const run = (
  command,
  args,
  options,
) =>
  spawnSync(command, args, {
    stdio: "inherit",
    ...options,
  });
/**
 * @param {string} command
 * @param {string[]} args
 */
const quiet = (
  command,
  args,
) => spawnSync(command, args, { stdio: "ignore" });

function cleanUp() {
  quiet("docker", ["rm", "-f", CONTAINER]);
  quiet("docker", ["volume", "rm", "-f", VOLUME]);
}

async function waitForApp() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${URL}/login`)).ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`The container didn't answer at ${URL} within 60 seconds.`);
}

if (!BUILT_IMAGE && run("docker", ["build", "-t", IMAGE, "."]).status !== 0) {
  process.exit(1);
}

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
  if (started.status !== 0) {
    throw new Error("The container didn't start.");
  }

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
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  if (status !== 0) {
    run("docker", ["logs", "--tail", "50", CONTAINER]);
  }

  cleanUp();
}

process.exit(status);
