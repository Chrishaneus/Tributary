import type { TextResult } from "#lib/server/engine/types.ts";
import type { BrowserConfig } from "#lib/common/types.ts";
import { assertAllowed, type NetPolicy } from "#lib/server/security/network-guard.ts";

/** Longer results are cut, like HTTP responses. */
const MAX_CHARS = 500_000;
const NAVIGATION_TIMEOUT_MS = 30_000;

export interface BrowserRequest {
  url: string;
  action: BrowserConfig["action"];
  selector: string;
  waitFor: string;
}

/**
 * Opens a page in headless Chromium and returns its text, HTML, matching elements, or links.
 * Every request the page makes is checked against the network policy; downloads are refused.
 */
export async function runBrowser(
  r: BrowserRequest,
  signal: AbortSignal,
  policy: NetPolicy,
  executablePath?: string,
): Promise<TextResult> {
  let url: URL;
  try {
    url = new URL(r.url.trim());
  } catch {
    throw new Error(`"${r.url}" isn't a valid URL.`);
  }
  await assertAllowed(url, policy);
  if (r.action === "selector" && !r.selector.trim()) throw new Error("Enter a CSS selector.");

  let chromium: typeof import("playwright-core").chromium;
  try {
    ({ chromium } = await import("playwright-core"));
  } catch {
    throw new Error("The Browser node needs the playwright-core package. Run npm install.");
  }

  let browser: import("playwright-core").Browser;
  try {
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) });
  } catch (err) {
    throw new Error(
      `Chromium couldn't start. Run "npx playwright-core install chromium", or set CHROMIUM_PATH to an installed Chromium. (${(err as Error).message.split("\n")[0]})`,
      { cause: err },
    );
  }

  const close = () => browser.close().catch(() => {});
  signal.addEventListener("abort", close, { once: true });
  try {
    const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: "block" });
    // Pages load scripts, images and API calls of their own; each one must follow the same rules.
    await context.route("**/*", async (route) => {
      try {
        await assertAllowed(new URL(route.request().url()), policy);
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(NAVIGATION_TIMEOUT_MS);
    const response = await page.goto(url.href, { waitUntil: "load" });
    if (response && !response.ok()) throw new Error(`The page answered ${response.status()} ${response.statusText()}.`);
    if (r.waitFor.trim()) await page.waitForSelector(r.waitFor.trim());

    let text: string;
    switch (r.action) {
      case "text":
        text = await page.locator("body").innerText();
        break;
      case "html":
        text = await page.content();
        break;
      case "selector":
        text = JSON.stringify(await page.locator(r.selector.trim()).allInnerTexts(), null, 2);
        break;
      case "links":
        text = JSON.stringify(
          await page.$$eval("a[href]", (links) =>
            links
              .map((a) => ({ text: (a as HTMLAnchorElement).innerText.trim(), href: (a as HTMLAnchorElement).href }))
              .filter((l) => /^https?:/.test(l.href)),
          ),
          null,
          2,
        );
        break;
    }
    const truncated = text.length > MAX_CHARS;
    return {
      text: truncated ? text.slice(0, MAX_CHARS) : text,
      meta: {
        title: await page.title(),
        finalUrl: page.url(),
        truncated,
        receivedChars: text.length,
        keptChars: MAX_CHARS,
      },
    };
  } catch (err) {
    if (signal.aborted) throw new Error("Run cancelled.", { cause: err });
    throw err;
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}
