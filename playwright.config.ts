import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
export const PASSWORD_PORT = 4174;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  // One test at a time: every test file uses the same server and the same saved workflows, and some
  // tests check the whole list of saved workflows.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Browsers run without a window (only the --headed flag shows one).
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        // Lets you point at an already-installed Chromium instead of downloading one.
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
  ],
  // Runs the production build with Claude mocked and throwaway storage folders: once as is, and once
  // with a password (for the sign-in tests).
  webServer: [
    {
      command: "npm run build && node scripts/start.js",
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        PORT: String(PORT),
        MOCK_CLAUDE: "1",
        WORKFLOWS_DIR: "test-results/workflows",
        RUNS_DIR: "test-results/runs",
        MCP_CONFIG: "tests/fixtures/mcp.json",
        MCP_TOKEN: "e2e-mcp-token",
      },
    },
    {
      // Starts from the same build, once the first server (which builds it) is up.
      command: `node -e "const t=setInterval(()=>fetch('http://localhost:${PORT}').then(()=>{clearInterval(t);import('./scripts/start.js')},()=>{}),300)"`,
      url: `http://localhost:${PASSWORD_PORT}/login`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        PORT: String(PASSWORD_PORT),
        MOCK_CLAUDE: "1",
        APP_PASSWORD: "e2e-password",
        WORKFLOWS_DIR: "test-results/workflows-password",
        RUNS_DIR: "test-results/runs-password",
      },
    },
  ],
});
