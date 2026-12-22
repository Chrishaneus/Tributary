// Browser tests against the Docker image; scripts/docker-smoke.js (npm run test:docker) builds and
// starts the container, then runs these.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/docker",
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${process.env.DOCKER_SMOKE_PORT || 4177}`,
    headless: true,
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
});
