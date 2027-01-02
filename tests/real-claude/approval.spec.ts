import { hasCredentials, optedIn } from "../../playwright.real-claude.config.ts";
import {
  MODEL,
  open,
  output,
  result,
  trigger,
} from "./workflows";
import { expect, test } from "@playwright/test";

test.skip(!optedIn, "These tests call real Claude. Run them with REAL_CLAUDE=1 npm run test:real-claude.");
test.skip(!hasCredentials, "No Claude credentials: see claude-nodes.spec.ts.");

/** How long the person takes to approve; set it higher to check a longer wait. */
const WAIT_SECONDS = Number(process.env.APPROVAL_WAIT_SECONDS || 90);

test("an Agent waits for a person to approve a tool call, and goes on with its result", async ({ page }) => {
  test.setTimeout((WAIT_SECONDS + 180) * 1000);
  await open(page, {
    name: "Real approval",
    nodes: [
      trigger("tangerine"),
      {
        id: "a",
        position: { x: 300, y: 0 },
        data: {
          kind: "agent",
          label: "Helper",
          config: {
            model: MODEL,
            effort: "low",
            maxTurns: 4,
            mcpServers: ["test"],
            mcpAsk: ["test"],
            task: "Call the echo tool once with the text {{input}}, then reply with exactly what it returned.",
          },
        },
      },
      output("Echo"),
    ],
    edges: [
      { id: "e1", source: "t", target: "a" },
      { id: "e2", source: "a", target: "Echo" },
    ],
  });

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".approvals li pre")).toContainText("tangerine", { timeout: 90_000 });
  await page.waitForTimeout(WAIT_SECONDS * 1000);
  await expect(page.locator(".approvals li")).toHaveCount(1);
  await page
    .locator(".approvals li")
    .getByRole("button", {
      name: "Approve",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/, { timeout: 90_000 });
  await expect(result(page, "Echo")).toContainText("echo: tangerine");
});
