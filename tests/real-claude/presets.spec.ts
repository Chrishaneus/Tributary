import { expect, test } from "@playwright/test";
import { hasCredentials, optedIn } from "../../playwright.real-claude.config.ts";
import { openPreset } from "../e2e/sidebar";
import { result, run } from "./workflows";

// Every preset with a sample input, as someone trying the app would run it: one to three requests each. Pull request
// review and Issue triage have none: they need a repository, and post what they write.
test.skip(!optedIn, "These tests call real Claude. Run them with REAL_CLAUDE=1 npm run test:real-claude.");
test.skip(!hasCredentials, "No Claude credentials: see claude-nodes.spec.ts.");

/** What each preset's results must contain, by the label of the output. */
const PRESETS: Record<string, Record<string, RegExp>> = {
  "Summarize text": { Summary: /March 3[^]*Priya|Priya[^]*March 3/ },
  "Blog post pipeline": { Article: /^#+ .+[^]{1500,}/m, "Social posts": /[^]{150,}/ },
  // A list of three, each one paragraph: no notes to the reader after it.
  "Product descriptions": { Descriptions: /^\[(\s+"((?!\\n).){40,}",?){3}\s+\]$/ },
  "Support ticket triage": { "Escalation note": /charged twice|double|duplicate/i },
  "Web page digest": { Digest: /example/i },
  // The sample reads one element past the end: `i <= xs.length`.
  "Code review": { Review: /<=/, "Fixed code": /i < xs\.length|reduce|for \(const/ },
  "Translate and localize": { Translation: /pedido/i },
};

for (const [name, results] of Object.entries(PRESETS)) {
  test(`the preset "${name}" works with its sample input`, async ({ page }) => {
    await page.goto("/");
    await openPreset(page, name);
    await expect(page.locator(".wf-name")).toHaveValue(name);
    await run(page);
    await expect(page.locator(".log")).not.toContainText("cut off");
    await expect(page.locator(".result strong")).toHaveText(Object.keys(results), { useInnerText: true });
    for (const [label, expected] of Object.entries(results)) {
      const text = (await result(page, label).textContent()) ?? "";

      console.log(`--- ${name}: ${label} (${text.length} characters)\n${text.slice(0, 500)}`);
      expect(text).toMatch(expected);
    }
  });
}
