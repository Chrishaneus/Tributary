// Automated accessibility checks (axe) of the main screens: WCAG 2.1 A and AA rules, which include
// color contrast for the dark theme. axe finds only part of the problems a person would, so this is
// a floor, not a full review.
import { PASSWORD_PORT } from "../../playwright.config";
import { openPreset } from "./sidebar";
import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

async function expectNoViolations(
  page: Page,
  include?: string,
) {
  let builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (include) {
    builder = builder.include(include);
  }

  const { violations } = await builder.analyze();
  const report = violations.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.slice(0, 5).map((node) => ({ target: node.target.join(" "), summary: node.failureSummary })),
  }));

  expect(report, JSON.stringify(report, null, 2)).toEqual([]);
}

test("the editor", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expectNoViolations(page);
});

test("the editor with a node's settings open", async ({ page }) => {
  await page.goto("/");
  await page.locator(".wf-node").nth(1).click();
  await expect(page.locator(".inspector")).toBeVisible();
  await expectNoViolations(page);
});

test("the editor after a run that stopped, and one that finished", async ({ page }) => {
  // The new workflow's Claude step has no prompt, so its run stops with an error.
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run stopped/);
  await expectNoViolations(page);

  await openPreset(page, "Support ticket triage");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expectNoViolations(page);
});

test("the editor's menus", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expectNoViolations(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  await page.locator(".wf-node").first().click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(1);
  await expectNoViolations(page);
});

test("the workflows and presets list", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("tab", { name: "Workflows" }).click();
  await expectNoViolations(page);
});

test("the settings page", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "MCP servers" })).toBeVisible();
  await expectNoViolations(page);
});

test("the sign-in page", async ({ page }) => {
  await page.goto(`http://localhost:${PASSWORD_PORT}/login`);
  await expect(page.locator('input[name="password"]')).toBeVisible();
  await expectNoViolations(page);

  // With the error showing too.
  await page.locator('input[name="password"]').fill("wrong");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".error-text")).toBeVisible();
  await expectNoViolations(page);
});
