// What the Playwright configs share: a port and an output folder per suite, the browser, and servers that
// keep their data in a temporary folder.
import { PORTS } from "./ports.js";
import {
  devices,
  type PlaywrightTestConfig,
  type Project,
} from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

type Server = Extract<NonNullable<PlaywrightTestConfig["webServer"]>, { url?: string }>;

/** The settings every suite starts from. Each has an output folder of its own, which Playwright empties first. */
export function suite(name: "e2e" | "visual" | "desktop" | "docker" | "real-claude") {
  return {
    testDir: `tests/${name}`,
    outputDir: `test-results/${name}`,
    // One test at a time: they share a server and its saved workflows, and some check the whole list.
    fullyParallel: false,
    workers: 1,
    reporter: process.env.CI ? "github" : "list",
    use: {
      trace: "retain-on-failure",
      // Browsers run without a window (only the --headed flag shows one).
      headless: true,
    },
  } satisfies PlaywrightTestConfig;
}

export const chromium: Project = {
  name: "chromium",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    // Lets you point at an already-installed Chromium instead of downloading one.
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
};

/**
 * A temporary folder for this run's data, removed when Playwright ends. The config is loaded again in each
 * test worker; those are started with the environment of the first process, so they get the same folder.
 */
export function temporaryData(): string {
  if (!process.env.TEST_DATA_DIR) {
    const folder = mkdtempSync(path.join(tmpdir(), "tributary-playwright-"));

    process.env.TEST_DATA_DIR = folder;
    process.once("exit", () =>
      rmSync(folder, {
        recursive: true,
        force: true,
      }),
    );
  }

  return process.env.TEST_DATA_DIR;
}

/** With APP_BUILT=1 (set in CI, where one job builds the app for all) the servers start from build/ as it is. */
export const BUILD = process.env.APP_BUILT === "1" ? "" : "npm run build && ";

/** A server of the production build, with Claude mocked and all of its data in `folder`. */
export function appServer({
  port,
  folder,
  env = {},
  command = `${BUILD}node scripts/start.js`,
}: {
  port: number;
  folder: string;
  env?: Record<string, string>;
  command?: string;
}): Server {
  return {
    command,
    url: `http://localhost:${port}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(port),
      MOCK_CLAUDE: "1",
      // Empty rather than left out, so that neither the shell's nor .env's is used.
      APP_PASSWORD: "",
      RUNS_DB: "",
      WORKFLOWS_DIR: path.join(folder, "workflows"),
      RUNS_DIR: path.join(folder, "runs"),
      FILES_DIR: path.join(folder, "files"),
      REPOSITORIES_DIR: path.join(folder, "repositories"),
      REPOSITORIES_CONFIG: path.join(folder, "repositories.json"),
      ACCOUNTS_FILE: path.join(folder, "accounts.json"),
      MCP_CONFIG: path.join(folder, "mcp.json"),
      PROVIDERS_CONFIG: path.join(folder, "providers.json"),
      ...env,
    },
  };
}

export { PORTS };
