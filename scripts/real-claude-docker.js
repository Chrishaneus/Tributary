// Runs the real-Claude browser tests against the app in a Docker container:
//   REAL_CLAUDE=1 npm run test:real-claude:docker
// Builds the image from the Dockerfile, starts a throwaway container with the Claude key from the
// environment or .env, runs the tests against it, and removes the container. The calls are billed.
import { PORTS } from "../tests/ports.js";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const IMAGE = "ai-workflow-automation:real-claude";
const CONTAINER = "awa-real-claude";
const PORT = process.env.REAL_CLAUDE_PORT || String(PORTS.realClaudeDocker);
const URL = `http://127.0.0.1:${PORT}`;

// Real Claude calls only when asked by name; read before .env, so a line there can't switch it on.
if (process.env.REAL_CLAUDE !== "1") {
  console.error("These tests call real Claude. Run them with REAL_CLAUDE=1 npm run test:real-claude:docker.");
  process.exit(1);
}

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

const credentials = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"].filter((name) => process.env[name]);
if (credentials.length === 0) {
  console.error(
    "No Claude credentials for the container: set ANTHROPIC_API_KEY in .env (create a key at https://platform.claude.com).",
  );
  process.exit(1);
}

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

function stopContainer() {
  spawnSync("docker", ["rm", "-f", CONTAINER], { stdio: "ignore" });
}

async function waitForApp() {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(URL)).ok) {
        return;
      }
    } catch {
      // Not listening yet.
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`The container didn't answer at ${URL} within 60 seconds. See: docker logs ${CONTAINER}`);
}

if (run("docker", ["build", "-t", IMAGE, "."]).status !== 0) {
  process.exit(1);
}

stopContainer(); // left over from an interrupted run

// `-e NAME` without a value passes the variable from this process, so the key isn't on the command line.
// No volume: workflows and runs saved during the tests disappear with the container.
const started = run("docker", [
  "run",
  "-d",
  "--rm",
  "--init",
  "--name",
  CONTAINER,
  "-p",
  `127.0.0.1:${PORT}:3000`,
  ...credentials.flatMap((name) => ["-e", name]),
  ...(process.env.MOCK_CLAUDE ? ["-e", "MOCK_CLAUDE"] : []),
  IMAGE,
]);
if (started.status !== 0) {
  process.exit(1);
}

let status = 1;
try {
  await waitForApp();
  const tests = run("npx", ["playwright", "test", "--config", "playwright.real-claude.config.ts"], {
    env: { ...process.env, REAL_CLAUDE_URL: URL },
  });

  status = tests.status ?? 1;
  if (status !== 0) {
    run("docker", ["logs", "--tail", "40", CONTAINER]);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
} finally {
  stopContainer();
}

process.exit(status);
