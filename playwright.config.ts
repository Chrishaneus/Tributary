import {
  appServer,
  chromium,
  PORTS,
  suite,
  temporaryData,
} from "./tests/suite";
import { defineConfig } from "@playwright/test";
import { cpSync } from "node:fs";
import path from "node:path";

export const PORT = PORTS.e2e;
export const PASSWORD_PORT = PORTS.e2ePassword;

const data = temporaryData();

/** The MCP servers file the tests use: a fresh copy of the fixture each run, since the settings tests change it. */
export const MCP_FILE = path.join(data, "app", "mcp.json");

// Only the first load (before the server starts) copies; the test workers load the config again.
if (!process.env.TEST_WORKER_INDEX) {
  cpSync("tests/fixtures/mcp.json", MCP_FILE);
}

const base = suite("e2e");

export default defineConfig({
  ...base,
  retries: process.env.CI ? 1 : 0,
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  projects: [chromium],
  // The app with Claude mocked, once as is and once with a password (for the sign-in tests).
  webServer: [
    appServer({
      port: PORT,
      folder: path.join(data, "app"),
      env: { MCP_TOKEN: "e2e-mcp-token" },
    }),
    appServer({
      port: PASSWORD_PORT,
      folder: path.join(data, "app-with-password"),
      env: { APP_PASSWORD: "e2e-password" },
      // Starts from the same build, once the first server (which builds it) is up.
      command: `node -e "const t=setInterval(()=>fetch('http://localhost:${PORT}').then(()=>{clearInterval(t);import('./scripts/start.js')},()=>{}),300)"`,
    }),
  ],
});
