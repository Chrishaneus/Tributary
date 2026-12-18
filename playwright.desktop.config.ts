import { defineConfig } from "@playwright/test";

// Tests the Electron desktop app: `npm run test:desktop` (builds the app first). Claude is mocked.
export default defineConfig({
  testDir: "tests/desktop",
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "retain-on-failure" },
});
