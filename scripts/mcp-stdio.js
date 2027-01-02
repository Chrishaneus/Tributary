// The app as an MCP server over stdio (see electron/mcp-stdio.js), using the project's .env and data
// folder whatever folder it's started from. Build first (npm run build). For Claude Desktop:
//   { "mcpServers": { "tributary": { "command": "node", "args": ["/path/to/project/scripts/mcp-stdio.js"] } } }
import { serveMcpOverStdio } from "../electron/mcp-stdio.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

if (!existsSync("build/handler.js")) {
  console.error("Build the app first: npm run build");
  process.exit(1);
}

// Imported by address, so type checks don't read the build.
const handler = new URL("../build/handler.js", import.meta.url).href;

await serveMcpOverStdio(() => import(handler));
process.exit(0);
