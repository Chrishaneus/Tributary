import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Runs the real-Claude tests: `npm run test:real-claude`. These call the Claude API and are billed (a few
// cents a run), so they're separate from `npm run test:e2e`, which mocks Claude.
const PORT = 4175;

if (existsSync(".env")) process.loadEnvFile(".env");

/** Whether `ant auth login` has stored a profile: its folder exists and isn't empty. */
function hasProfile(): boolean {
  const dir = path.join(homedir(), ".config", "anthropic");
  return existsSync(dir) && readdirSync(dir).length > 0;
}

/** Whether the app can reach Claude: a key or token, or an `ant auth login` profile. */
export const hasCredentials = Boolean(
  process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || hasProfile(),
);

export default defineConfig({
  testDir: "tests/real-claude",
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
  ],
  webServer: hasCredentials
    ? {
        command: "npm run build && node scripts/start.js",
        url: `http://localhost:${PORT}`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          PORT: String(PORT),
          MOCK_CLAUDE: "",
          APP_PASSWORD: "",
          WORKFLOWS_DIR: "test-results/real-claude/workflows",
          RUNS_DIR: "test-results/real-claude/runs",
        },
      }
    : undefined,
});
