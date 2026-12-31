// Screenshot comparisons of the editor, its menus and the settings page, so theme and layout changes
// show up in review. Fonts and rendering differ between machines, so these run only in Playwright's
// Docker image, locally (npm run test:visual:docker) and in CI, and the screenshots have no platform
// suffix. Update them after an intended change with: npm run test:visual:docker -- --update-snapshots
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const PORT = 4175;
const DATA = "test-results/visual-data";
// The settings page shows this file's full path, so it's the same in every checkout.
const MCP_FILE = "/tmp/tributary-visual/mcp.json";

// Every run starts from the same empty storage. The config is loaded again in each test worker; only
// the first load (before the server starts) resets it.
if (!process.env.TEST_WORKER_INDEX) {
  rmSync(DATA, {
    recursive: true,
    force: true,
  });
  mkdirSync(DATA, { recursive: true });
  mkdirSync(path.dirname(MCP_FILE), { recursive: true });
  copyFileSync("tests/fixtures/mcp.json", MCP_FILE);
}

export default defineConfig({
  testDir: "tests/visual",
  snapshotPathTemplate: "tests/visual/__screenshots__/{testFileName}/{arg}{ext}",
  workers: 1,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      // The image renders the same every time, so the comparison is strict: a slightly different gray
      // counts (threshold, out of 1), and only a handful of pixels may differ.
      threshold: 0.02,
      maxDiffPixels: 20,
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    trace: "retain-on-failure",
    timezoneId: "UTC",
    locale: "en-US",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: "npm run build && node scripts/start.js",
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: String(PORT),
      MOCK_CLAUDE: "1",
      NO_SCHEDULES: "1",
      WORKFLOWS_DIR: `${DATA}/workflows`,
      RUNS_DIR: `${DATA}/runs`,
      MCP_CONFIG: MCP_FILE,
      TZ: "UTC",
    },
  },
});
