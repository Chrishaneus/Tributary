import type { BrowserRequest } from "#lib/server/nodes/types.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { checkUrl, type GuardedProxy, type NetworkPolicy, startGuardedProxy } from "#lib/server/security";

/** Longer results are cut, like HTTP responses. */
const MAX_CHARACTERS = 500_000;
const NAVIGATION_TIMEOUT_MS = 30_000;

type Browser = import("playwright-core").Browser;
type Page = import("playwright-core").Page;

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

/** Opens the request's page, and waits for the element it names, if any. */
async function openPage({
  browser,
  request,
  url,
  proxy,
}: {
  browser: Browser;
  request: BrowserRequest;
  url: URL;
  proxy: GuardedProxy;
}): Promise<Page> {
  const context = await browser.newContext({
    acceptDownloads: false,
    serviceWorkers: "block",
  });

  const page = await context.newPage();

  page.setDefaultTimeout(NAVIGATION_TIMEOUT_MS);

  // The page may redirect to an address the proxy refuses; its reason says more than the browser's.
  const response = await page.goto(url.href, { waitUntil: "load" }).catch((error: Error) => {
    throw proxy.lastRefusal() ?? error;
  });
  if (response && !response.ok()) {
    const refusal = response.status() === 403 ? proxy.lastRefusal() : undefined;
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

  const proxy = await startGuardedProxy(policy);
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
