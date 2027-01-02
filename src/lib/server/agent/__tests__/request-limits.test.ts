// An Agent that tries to leave its limits, against a real local server and, for pages, a real browser.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AgentConfig } from "#lib/common/types";
import { runToolCall, toolsFor } from "#lib/server/agent/tools.ts";

const policy = { blockPrivate: false, allowedHosts: [] };

let server: Server;
let port: number;
let host: string;
/** Every request that reached the server. */
let reached: string[];

beforeEach(async () => {
  reached = [];
  server = createServer((request, response) => {
    const path = request.url!;

    reached.push(`${request.method} ${request.headers.host} ${path}`);
    if (path.startsWith("/to?")) {
      response.writeHead(302, { location: decodeURIComponent(path.slice("/to?".length)) }).end();
      return;
    }

    response.setHeader("content-type", "text/html");
    response.setHeader("x-powered-by", "tests");
    if (path === "/page") {
      response.end(`<body>Shop<script>
        const note = (text) => document.body.append(" " + text);
        const open = (url, options) => fetch(url, options).then((reply) => reply.text()).then(note, () => note("refused"));
        Promise.all([open("/fine"), open("/%61dmin/users"), open("/fine", { method: "DELETE" }),
          open("http://localhost:" + location.port + "/other")]).then(() => document.body.append(Object.assign(
            document.createElement("i"), { id: "done" })));
      </script></body>`);
      return;
    }

    response.end(`<p>at ${path} as ${request.headers.authorization ?? "nobody"}</p>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  ({ port } = server.address() as AddressInfo);
  host = `127.0.0.1:${port}`;
});

afterEach(() => {
  vi.unstubAllEnvs();
  server.close();
});

/** Calls a tool as an Agent with these settings would, several times with the same count if asked. */
async function agentWith(limits: Partial<AgentConfig>) {
  const config: AgentConfig = { ...NODE_DEFAULTS.agent.config, pageTool: true, allowedHosts: host, ...limits };
  const tools = await toolsFor(config, policy);
  const context = {
    signal: new AbortController().signal,
    policy,
    config,
    chromiumPath: process.env.CHROMIUM_PATH || undefined,
  };

  return async (
    name: string,
    input: object,
  ) => {
    const call = { type: "tool_use" as const, id: "1", name, input };
    const { result } = await runToolCall(tools, call as never, context);

    return String(result.content);
  };
}

const at = (path: string) => ({ url: `http://${host}${path}` });

describe("an Agent's limits on HTTP requests", () => {
  it("keep it on the allowed hosts, redirects and subdomains included", async () => {
    const call = await agentWith({ allowedHosts: `${host}\n*.example.com\nexample.org` });

    expect(await call("http_request", at("/a"))).toContain("at /a as nobody");
    for (const url of [
      `http://localhost:${port}/a`,
      "http://127.0.0.1/a",
      "http://127.0.0.1:1/a",
      "http://example.com/",
      "http://sub.example.org/",
      "http://example.org:8080/",
      `http://${host}@example.net/`,
    ]) {
      expect(await call("http_request", { url }), url).toContain("isn't one of the allowed hosts");
    }

    const away = encodeURIComponent(`http://localhost:${port}/other`);

    expect(await call("http_request", at(`/to?${away}`))).toContain("isn't one of the allowed hosts");
    expect(reached).toEqual([`GET ${host} /a`, `GET ${host} /to?${away}`]);
  });

  it("keep it off excluded paths, however they're written", async () => {
    const call = await agentWith({ excludedPaths: "/admin/\n/api/Payments" });

    for (const path of [
      "/admin",
      "/admin/users?x=1",
      "//admin",
      "/ADMIN",
      "/a/../admin",
      "/%61dmin",
      "/%2561dmin",
      "/a%2f..%2fadmin",
      "/admin;x=1/users",
      "/api/payments/7",
      `/to?${encodeURIComponent("/admin")}`,
    ]) {
      expect(await call("http_request", at(path)), path).toContain("is one of the excluded paths");
    }

    expect(await call("http_request", at("/administration"))).toContain("at /administration");
    expect(reached).toHaveLength(2);
  });

  it("allow only the chosen methods, and so many requests", async () => {
    const call = await agentWith({
      allowedMethods: "get, post",
      maxRequests: 2,
    });

    expect(
      await call("http_request", {
        ...at("/a"),
        method: "DELETE",
      }),
    ).toContain("only GET, POST");
    await call("http_request", {
      ...at("/a"),
      method: "POST",
    });
    await call("http_request", at("/b"));
    expect(await call("http_request", at("/c"))).toContain("All 2 requests are used up");
    expect(await call("read_web_page", at("/c"))).toContain("All 2 requests are used up");
    expect(reached).toHaveLength(2);
  });

  it("space requests out, also those that are made together", async () => {
    const call = await agentWith({ requestsPerSecond: 20 });
    const start = performance.now();

    await Promise.all(Array.from({ length: 6 }, () => call("http_request", at("/a"))));

    expect(performance.now() - start).toBeGreaterThan(240);
  });

  it("don't apply when there are none", async () => {
    const call = await agentWith({ allowedHosts: "" });

    expect(await call("http_request", { url: `http://localhost:${port}/a` })).toContain("at /a");
  });
});

describe("an Agent's test accounts", () => {
  it("sign in by name, without the model seeing how", async () => {
    vi.stubEnv("SECRET_USER_A", "Authorization: Bearer token-of-user-a");

    const call = await agentWith({ accounts: "USER_A, NOT_SET" });
    const answer = await call("http_request", {
      ...at("/me"),
      account: "USER_A",
      headers: { authorization: "mine" },
    });

    expect(answer).toContain("at /me as [the account's sign-in]");
    expect(answer).not.toContain("token-of-user-a");
    expect(
      await call("http_request", {
        ...at("/me"),
        account: "NOT_SET",
      }),
    ).toContain('"account" must be one of: USER_A');
  });
});

it("raw responses have their headers and HTML", async () => {
  const call = await agentWith({});
  const answer = await call("http_request", {
    ...at("/a"),
    raw: true,
  });

  expect(answer).toContain("x-powered-by: tests\n");
  expect(answer).toContain("<p>at /a");
});

describe("an Agent's limits on pages", () => {
  it("apply to everything a page loads", async () => {
    const call = await agentWith({
      excludedPaths: "/admin",
      allowedMethods: "GET",
    });

    // The script's four requests: one is fine, the others are excluded, a refused method, and another host.
    await expect
      .poll(async () => (await call("read_web_page", at("/page"))).match(/refused/g)?.length, { timeout: 20_000 })
      .toBe(3);
    expect(reached.filter((line) => !line.endsWith(" /page") && !line.endsWith(" /favicon.ico"))).toContain(
      `GET ${host} /fine`,
    );
    expect(reached.join("\n")).not.toMatch(/dmin|DELETE|localhost/);
  }, 30_000);

  it("refuse a page's redirects", async () => {
    const call = await agentWith({});

    expect(await call("read_web_page", at(`/to?${encodeURIComponent(`http://localhost:${port}/other`)}`))).toContain(
      `redirects to http://localhost:${port}/other`,
    );
    expect(reached.join("\n")).not.toContain("localhost:");
  }, 30_000);
});
