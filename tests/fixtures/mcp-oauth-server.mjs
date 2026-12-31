// A remote MCP server that needs an OAuth sign-in, for the tests:
//   node mcp-oauth-server.mjs <port> [<redirect URL>]
// Its sign-in page approves at once and sends the browser back with a code (the SDK's demo provider).
// Apps may register themselves; given a redirect URL, it also knows an app registered by hand, with the
// client ID "hand-made" and the secret "hand-made-secret". It has one tool, whoami.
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
if (process.argv[3]) {
  await provider.clientsStore.registerClient({
    client_id: "hand-made",
    client_secret: "hand-made-secret",
    redirect_uris: [process.argv[3]],
    token_endpoint_auth_method: "client_secret_post",
  });
}

const app = express();

app.use(
  mcpAuthRouter({
    provider,
    issuerUrl: base,
    resourceServerUrl: mcpUrl,
    scopesSupported: ["mcp:tools"],
  }),
);
app.post(
  "/mcp",
  express.json(),
  requireBearerAuth({
    verifier: provider,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
  }),
  async (request, response) => {
    const server = new McpServer({
      name: "oauth-test-server",
      version: "1.0.0",
    });

    server.registerTool("whoami", { description: "Says which client is signed in." }, async (extra) => ({
      content: [{ type: "text", text: `signed in as ${extra.authInfo?.clientId ?? "nobody"}` }],
    }));

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    response.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  },
);

app.listen(port, "127.0.0.1", () => console.log("ready"));
