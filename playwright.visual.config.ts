// Screenshot comparisons of the editor, its menus and the settings page, so theme and layout changes
// show up in review. Fonts and rendering differ between machines, so these run only in Playwright's
// Docker image, locally (npm run test:visual:docker) and in CI, and the screenshots have no platform
// suffix. Update them after an intended change with: npm run test:visual:docker -- --update-snapshots
import { cpSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import {
  appServer,
  chromium,
  PORTS,
  suite,
  temporaryData,
} from "./tests/suite";

// The settings page shows these files' full paths, so unlike the other data they're in the same place every time.
const MCP_FILE = "/tmp/tributary-visual/mcp.json";
const REPOSITORIES_FILE = "/tmp/tributary-visual/repositories.json";

// The config is loaded again in each test worker; only the first load (before the server starts) copies.
if (!process.env.TEST_WORKER_INDEX) {
  cpSync("tests/fixtures/mcp.json", MCP_FILE);
}

const base = suite("visual");

export default defineConfig({
  ...base,
  snapshotPathTemplate: "tests/visual/__screenshots__/{testFileName}/{arg}{ext}",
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
    ...base.use,
    baseURL: `http://localhost:${PORTS.visual}`,
    timezoneId: "UTC",
    locale: "en-US",
  },
  // Playwright hides scroll bars by default; the pictures show them, as people see them.
  projects: [
    {
      ...chromium,
      use: {
        ...chromium.use,
        launchOptions: {
          executablePath: process.env.CHROMIUM_PATH || undefined,
          ignoreDefaultArgs: ["--hide-scrollbars"],
        },
      },
    },
  ],
  webServer: appServer({
    port: PORTS.visual,
    folder: temporaryData(),
    env: {
      NO_SCHEDULES: "1",
      MCP_CONFIG: MCP_FILE,
      REPOSITORIES_CONFIG: REPOSITORIES_FILE,
      TZ: "UTC",
    },
  }),
});
