import type { TextResult } from "#lib/server/engine/types.ts";
import type { BrowserRequest } from "#lib/server/nodes/web/types.ts";
import {
  BlockedUrlError,
  checkUrl,
  fetchOnce,
  type GuardedProxy,
  type NetworkPolicy,
  startGuardedProxy,
} from "#lib/server/security";
import type {
  Browser,
  BrowserContext,
  Page,
  Route,
} from "playwright-core";

/** Longer results are cut, like HTTP responses. */
const MAX_CHARACTERS = 500_000;
const NAVIGATION_TIMEOUT_MS = 30_000;

/** Starts headless Chromium behind the proxy, or says how to install it. */
async function launchBrowser(
  proxy: GuardedProxy,
  executablePath?: string,
): Promise<Browser> {
  let chromium: typeof import("playwright-core").chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch {
    throw new Error("The Browser node needs the playwright-core package. Run npm install.");
  }

  try {
    return await chromium.launch({
      headless: true,
      // "<-loopback>": also requests to this machine, which Chromium would otherwise send directly.
      proxy: { server: proxy.url, bypass: "<-loopback>" },
      // WebRTC would send UDP around the proxy.
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
      ...(executablePath ? { executablePath } : {}),
    });
  } catch (error) {
    throw new Error(
      `Chromium couldn't start. Run "npx playwright-core install chromium", or set CHROMIUM_PATH to an installed Chromium. (${(error as Error).message.split("\n")[0]})`,
      { cause: error },
    );
  }
}

/**
 * Makes every request of a page through fetchOnce, for a policy that checks each one: the proxy can't see the path
 * and method of an HTTPS request. Redirects are refused, since the browser follows them without asking here. Returns
 * why the last request was refused.
 */
async function checkEachRequest(
  context: BrowserContext,
  policy: NetworkPolicy,
): Promise<() => BlockedUrlError | undefined> {
  let refusal: BlockedUrlError | undefined;

  const answer = async (route: Route) => {
    const request = route.request();
    try {
      const url = new URL(request.url());
      const reply = await fetchOnce(
        url,
        {
          method: request.method(),
          headers: await request.allHeaders(),
          body: (request.postDataBuffer() ?? undefined) as BodyInit | undefined,
          signal: AbortSignal.timeout(NAVIGATION_TIMEOUT_MS),
        },
        policy,
      );
      const location = reply.headers.get("location");
      if (
        location &&
        reply.status >= 300 &&
        reply.status < 400
      ) {
        throw new BlockedUrlError(`${url.href} redirects to ${new URL(location, url).href}. Open that instead.`);
      }

      // The body is already unpacked.
      const headers = Object.fromEntries(
        [...reply.headers].filter(([name]) => !["content-encoding", "content-length"].includes(name)),
      );

      await route.fulfill({
        status: reply.status,
        headers,
        body: Buffer.from(await reply.arrayBuffer()),
      });
    } catch (error) {
      if (error instanceof BlockedUrlError) {
        refusal = error;
      }

      await route.abort().catch(() => {});
    }
  };

  await context.route("**/*", answer);
  await context.routeWebSocket(/.*/, (socket) => socket.close());

  return () => refusal;
}

/** Opens the request's page, and waits for the element it names, if any. */
async function openPage({
  browser,
  request,
  url,
  proxy,
  policy,
}: {
  browser: Browser;
  request: BrowserRequest;
  url: URL;
  proxy: GuardedProxy;
  policy: NetworkPolicy;
}): Promise<Page> {
  const context = await browser.newContext({
    acceptDownloads: false,
    serviceWorkers: "block",
  });

  const lastRefusal = policy.beforeRequest ? await checkEachRequest(context, policy) : proxy.lastRefusal;
  const page = await context.newPage();

  page.setDefaultTimeout(NAVIGATION_TIMEOUT_MS);

  // The page may redirect to an address the proxy refuses; its reason says more than the browser's.
  const response = await page.goto(url.href, { waitUntil: "load" }).catch((error: Error) => {
    throw lastRefusal() ?? error;
  });
  if (response && !response.ok()) {
    const refusal = response.status() === 403 ? lastRefusal() : undefined;
    throw refusal ?? new Error(`The page answered ${response.status()} ${response.statusText()}.`);
  }

  if (request.waitFor.trim()) {
    await page.waitForSelector(request.waitFor.trim());
  }

  return page;
}

/** What the request asks for, from the open page. */
async function readPage(
  page: Page,
  request: BrowserRequest,
): Promise<string> {
  switch (request.action) {
    case "text":
      return await page.locator("body").innerText();
    case "html":
      return await page.content();
    case "selector":
      return JSON.stringify(await page.locator(request.selector.trim()).allInnerTexts(), null, 2);
    case "links":
      return JSON.stringify(
        await page.$$eval("a[href]", (links) =>
          links
            .map((anchor) => ({
              text: (anchor as HTMLAnchorElement).innerText.trim(),
              href: (anchor as HTMLAnchorElement).href,
            }))
            .filter((link) => /^https?:/.test(link.href)),
        ),
        null,
        2,
      );
  }
}

/**
 * Opens a page in headless Chromium and returns its text, HTML, matching elements, or links.
 * Everything the page loads goes through a proxy that applies the network policy; downloads are refused.
 */
export async function runBrowser({
  request,
  signal,
  policy,
  executablePath,
}: {
  request: BrowserRequest;
  signal: AbortSignal;
  policy: NetworkPolicy;
  executablePath?: string;
}): Promise<TextResult> {
  let url: URL;
  try {
    url = new URL(request.url.trim());
  } catch {
    throw new Error(`"${request.url}" isn't a valid URL.`);
  }

  checkUrl(url, policy);
  if (request.action === "selector" && !request.selector.trim()) {
    throw new Error("Enter a CSS selector.");
  }

  // When each request is checked on its own, nothing may go through the proxy, which can't check them.
  const proxy = await startGuardedProxy(policy.beforeRequest ? { ...policy, onlyHosts: [] } : policy);
  const browser = await launchBrowser(proxy, executablePath).catch((error: unknown) => {
    proxy.close();
    throw error;
  });
  const close = async () => {
    await browser.close().catch(() => {});
    proxy.close();
  };

  signal.addEventListener("abort", close, { once: true });

  try {
    const page = await openPage({
      browser,
      request,
      url,
      proxy,
      policy,
    });
    const text = await readPage(page, request);
    const truncated = text.length > MAX_CHARACTERS;

    return {
      text: truncated ? text.slice(0, MAX_CHARACTERS) : text,
      meta: {
        title: await page.title(),
        finalUrl: page.url(),
        truncated,
        receivedChars: text.length,
        keptChars: MAX_CHARACTERS,
      },
    };
  } catch (error) {
    if (signal.aborted) {
      throw new Error("Run cancelled.", { cause: error });
    }

    throw error;
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
