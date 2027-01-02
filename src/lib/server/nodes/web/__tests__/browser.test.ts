import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import type { NetworkPolicy } from "#lib/server/security";
import { runBrowser } from "#lib/server/nodes/web/browser.ts";
import type { BrowserRequest } from "#lib/server/nodes/web/types.ts";

const executablePath = process.env.CHROMIUM_PATH || undefined;

/** These tests need Chromium: from CHROMIUM_PATH, or `npx playwright-core install chromium`. */
let chromiumAvailable = false;
let server: Server;
let base = "";
const hits: string[] = [];

const PAGE = `<!doctype html><html><head><title>Test page</title></head><body>
  <h1>Static heading</h1>
  <ul><li class="item">One</li><li class="item">Two</li></ul>
  <a href="/next">Next page</a> <a href="mailto:x@example.com">Mail</a>
  <img src="http://localhost:PORT/tracker.gif">
  <div id="late"></div>
  <script>
    document.body.insertAdjacentHTML("beforeend", "<p>Added by JavaScript</p>");
    setTimeout(() => { document.getElementById("late").innerHTML = '<span class="ready">Ready</span>'; }, 300);
  </script>
</body></html>`;

const port = () => (server.address() as AddressInfo).port;

beforeAll(async () => {
  server = createServer((request, response) => {
    hits.push(request.url ?? "");
    if (request.url === "/missing") {
      return void response.writeHead(404).end("nope");
    }

    if (request.url === "/redirect") {
      return void response.writeHead(302, { location: `http://localhost:${port()}/refused` }).end();
    }

    if (request.url === "/socket") {
      return void response
        .writeHead(200, { "content-type": "text/html" })
        .end(`<script>new WebSocket("ws://localhost:${port()}/refused-socket")</script>`);
    }

    response
      .writeHead(200, { "content-type": "text/html" })
      .end(PAGE.replace("PORT", String((server.address() as AddressInfo).port)));
  });
  server.on("upgrade", (request, socket) => {
    hits.push(request.url ?? "");
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const { chromium } = await import("playwright-core");

    await (await chromium.launch({ executablePath })).close();
    chromiumAvailable = true;
  } catch {
    console.warn("Skipping Browser node tests: Chromium isn't installed (set CHROMIUM_PATH).");
  }
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const open: NetworkPolicy = { blockPrivate: false, allowedHosts: [] };
const run = (
  patch: Partial<BrowserRequest>,
  policy = open,
) =>
  runBrowser({
    request: { url: `${base}/`, action: "text", selector: "", waitFor: "", ...patch },
    signal: new AbortController().signal,
    policy,
    executablePath,
  });

// Each test starts a real browser, which can take seconds while the other test files keep the machine busy.
describe("Browser node", { timeout: 20_000 }, () => {
  it("returns the rendered text, including what scripts add", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    const result = await run({});

    expect(result.text).toContain("Static heading");
    expect(result.text).toContain("Added by JavaScript");
    expect(result.meta).toMatchObject({
      title: "Test page",
      truncated: false,
    });
  });

  it("returns the text of matching elements, waiting for late content", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    expect(
      JSON.parse(
        (
          await run({
            action: "selector",
            selector: ".item",
          })
        ).text,
      ),
    ).toEqual(["One", "Two"]);
    expect(
      JSON.parse(
        (
          await run({
            action: "selector",
            selector: ".ready",
            waitFor: ".ready",
          })
        ).text,
      ),
    ).toEqual(["Ready"]);
  });

  it("lists http links and returns HTML", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    expect(JSON.parse((await run({ action: "links" })).text)).toEqual([{ text: "Next page", href: `${base}/next` }]);
    expect((await run({ action: "html" })).text).toContain("<h1>Static heading</h1>");
  });

  it("blocks requests the page makes to hosts outside the rules", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    hits.length = 0;
    await run(
      {},
      {
        blockPrivate: false,
        allowedHosts: ["127.0.0.1"],
      },
    );
    // The page itself loaded from 127.0.0.1; its image from "localhost" was not allowed.
    expect(hits).toEqual(["/"]);
  });

  it("applies the rules to redirects and WebSockets too", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    const policy = { blockPrivate: false, allowedHosts: ["127.0.0.1"] };

    hits.length = 0;
    await expect(run({ url: `${base}/redirect` }, policy)).rejects.toThrow(/localhost isn't in HTTP_ALLOWED_HOSTS/);
    await run({ url: `${base}/socket` }, policy);
    expect(hits).toEqual(["/redirect", "/socket"]);
    // The same page does reach its WebSocket when that's allowed.
    await run({ url: `${base}/socket` });
    expect(hits).toContain("/refused-socket");
  });

  it("refuses page URLs outside the rules before starting a browser", async () => {
    await expect(
      run(
        {},
        {
          blockPrivate: true,
          allowedHosts: [],
        },
      ),
    ).rejects.toThrow(/private or local/);
    await expect(run({ url: "file:///etc/passwd" })).rejects.toThrow(/Only http and https/);
  });

  it("reports pages that answer with an error", async ({ skip }) => {
    if (!chromiumAvailable) {
      skip();
    }

    await expect(run({ url: `${base}/missing` })).rejects.toThrow(/answered 404/);
  });
});
