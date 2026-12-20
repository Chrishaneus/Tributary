// A remote MCP server that needs an OAuth sign-in, for the tests: node mcp-oauth-server.mjs <port>.
// Its sign-in page approves at once and sends the browser back with a code (the SDK's demo provider).
// It has one tool, whoami.
import express from "express";
import { DemoInMemoryAuthProvider } from "@modelcontextprotocol/sdk/examples/server/demoInMemoryOAuthProvider.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const port = Number(process.argv[2]);
const base = new URL(`http://127.0.0.1:${port}`);
const mcpUrl = new URL("/mcp", base);
const provider = new DemoInMemoryAuthProvider();

const app = express();
app.use(mcpAuthRouter({ provider, issuerUrl: base, resourceServerUrl: mcpUrl, scopesSupported: ["mcp:tools"] }));
app.post(
  "/mcp",
  express.json(),
  requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) }),
  async (req, res) => {
    const server = new McpServer({ name: "oauth-test-server", version: "1.0.0" });
    server.registerTool("whoami", { description: "Says which client is signed in." }, async (_args, extra) => ({
      content: [{ type: "text", text: `signed in as ${extra.authInfo?.clientId ?? "nobody"}` }],
    }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  },
);
app.listen(port, "127.0.0.1", () => console.log("ready"));
