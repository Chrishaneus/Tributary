// The app as an MCP server over stdio, so an MCP client such as Claude Desktop can start it itself: no
// port or token to set up. The app's server runs on a random loopback port with a token and password
// made up here, and each JSON-RPC message from stdin goes to its /mcp; the answers go to stdout, one
// per line. Used by `npm run mcp:stdio` and by the desktop app's --mcp-stdio.
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createInterface } from "node:readline";

/**
 * Sends one message to /mcp and writes its answer; notifications get none.
 * @param {string} line
 * @param {{ url: string; token: string; write: (message: unknown) => void }} server
 */
async function relay(
  line,
  {
    url,
    token,
    write,
  },
) {
  let id;
  try {
    id = JSON.parse(line)?.id ?? null;
  } catch {
    return write({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "The message isn't valid JSON." },
    });
  }

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: line,
    });
    if (response.status === 202) {
      return;
    }

    const body = await response.json().catch(() => null);
    if (
      body &&
      ("result" in body || "error" in body)
    ) {
      return write(body);
    }

    if (id !== null) {
      write({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: body?.message ?? `HTTP ${response.status}` },
      });
    }
  } catch (error) {
    if (id !== null) {
      write({
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: String(error) },
      });
    }
  }
}

/**
 * Serves MCP over stdio until stdin closes.
 * @param {() => Promise<{ handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void }>} loadHandler
 *   Imports the built app's handler; called once the settings are in place, since the app reads them as it loads.
 * @param {{ input?: NodeJS.ReadableStream; output?: NodeJS.WritableStream }} [streams]
 */
export async function serveMcpOverStdio(
  loadHandler,
  {
    input = process.stdin,
    output = process.stdout,
  } = {},
) {
  // stdout carries the protocol, so anything the app logs goes to stderr.
  console.log = console.info = console.debug = (...args) => console.error(...args);

  const token = randomBytes(32).toString("base64url");

  Object.assign(process.env, {
    MCP_TOKEN: token,
    // Only /mcp is used; the rest of the app stays locked.
    APP_PASSWORD: randomBytes(32).toString("base64url"),
    // The app that's open (if any) runs the schedules.
    NO_SCHEDULES: "1",
    PROTOCOL_HEADER: "x-forwarded-proto",
    HOST_HEADER: "host",
  });

  const { handler } = await loadHandler();
  const server = createServer((request, response) => {
    request.headers["x-forwarded-proto"] = "http";
    handler(request, response);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(undefined));
  });

  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  const url = `http://127.0.0.1:${address.port}/mcp`;

  const write = (/** @type {unknown} */ message) => output.write(`${JSON.stringify(message)}\n`);
  // Messages are handled as they come, so a long tool call doesn't hold up a ping.
  const pending = new Set();
  const lines = createInterface({
    input,
    crlfDelay: Infinity,
  });

  lines.on("line", (line) => {
    if (!line.trim()) {
      return;
    }

    const done = relay(line, {
      url,
      token,
      write,
    }).finally(() => pending.delete(done));

    pending.add(done);
  });
  await new Promise((resolve) => lines.once("close", resolve));
  await Promise.allSettled([...pending]);
  await new Promise((resolve) => server.close(() => resolve(undefined)));
}
