import { defineConfig } from "@playwright/test";
import { suite } from "./tests/suite";

// Tests the Electron desktop app: `npm run test:desktop` (builds the app first). Claude is mocked.
export default defineConfig({
  ...suite("desktop"),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
});
