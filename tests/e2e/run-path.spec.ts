import { openPreset, showTab } from "./sidebar";
import {
  expect,
  test,
  type Page,
} from "@playwright/test";

/** Uncaught errors in the page during the current test. */
let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

/** A connection's line, by its id. */
const line = (
  page: Page,
  edgeId: string,
) => page.locator(`.svelte-flow__edge[data-id="${edgeId}"] path.svelte-flow__edge-path`);

/** Every connection's state (from its line's wf-edge-<state> class), by id. */
async function states(page: Page): Promise<Record<string, string | undefined>> {
  const result: Record<string, string | undefined> = {};
  for (const edge of await page.locator(".svelte-flow__edge").all()) {
    const id = (await edge.getAttribute("data-id"))!;
    const classes = (await edge.locator("path.svelte-flow__edge-path").getAttribute("class")) ?? "";

    result[id] = /wf-edge-(\w+)/.exec(classes)?.[1];
  }

  return result;
}

// The Support ticket triage preset: the mocked Claude calls every ticket urgent, so the run goes down
// the If node's true branch, and the reply side is skipped.
const URGENT_PATH = {
  "trigger-out-classify": "taken",
  "classify-out-is-urgent": "taken",
  "is-urgent-true-escalate": "taken",
  "escalate-out-out-escalate": "taken",
  "is-urgent-false-reply": "untaken",
  "reply-out-out-reply": "untaken",
};

test("shows the path a run took, and the same path for that run from history", async ({ page }) => {
  await openPreset(page, "Support ticket triage");
  await expect(page.locator(".wf-node")).toHaveCount(7);
  expect(Object.values(await states(page))).toEqual(Array(6).fill("idle"));

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect.poll(() => states(page)).toEqual(URGENT_PATH);
  await expect(line(page, "is-urgent-true-escalate")).toHaveClass(/wf-edge-taken/);
  await expect(line(page, "is-urgent-false-reply")).toHaveClass(/wf-edge-untaken/);

  // Drawn that way too, not only marked: green and dimmed (Svelte Flow's own styles mustn't win).
  const drawn = (edgeId: string) =>
    line(page, edgeId).evaluate((element) => {
      const style = getComputedStyle(element);
      return { stroke: style.stroke, opacity: style.opacity };
    });

  expect(await drawn("is-urgent-true-escalate")).toEqual({
    stroke: "rgb(34, 197, 94)",
    opacity: "1",
  });
  expect((await drawn("is-urgent-false-reply")).opacity).toBe("0.25");

  // Their arrowheads too: the taken one green, the dimmed one in the usual color, dimmed with its line.
  await expect(line(page, "is-urgent-true-escalate")).toHaveAttribute("marker-end", "url(#wf-arrowhead-taken)");
  await expect(line(page, "is-urgent-false-reply")).toHaveAttribute("marker-end", "url(#wf-arrowhead-idle)");
  expect(await page.locator("#wf-arrowhead-taken polyline").evaluate((element) => getComputedStyle(element).fill)).toBe(
    "rgb(34, 197, 94)",
  );

  // Opening another workflow clears it.
  page.once("dialog", (dialog) => dialog.accept());
  await openPreset(page, "Summarize text");
  await expect.poll(async () => Object.values(await states(page))).toEqual(["idle", "idle"]);

  // A saved run shows the same path when it's opened from History.
  await openPreset(page, "Support ticket triage");
  await page.locator(".wf-name").fill("Run path test");

  const saved = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().includes("/api/workflows/"),
  );

  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();

  const { id } = (await (await saved).json()) as { id: string };
  try {
    await page
      .getByRole("button", {
        name: "▶ Run",
        exact: true,
      })
      .click();
    await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
    await page.reload();
    await showTab(page, "Workflows");
    await page.locator(".list li .saved-name", { hasText: "Run path test" }).click();
    await expect.poll(async () => Object.values(await states(page))).toEqual(Array(6).fill("idle"));
    await page
      .getByRole("button", {
        name: "History",
        exact: true,
      })
      .click();
    await page.locator(".runs li .run-link").click();
    await expect(page.locator(".log li").first()).toContainText("Showing a past run");
    await expect.poll(() => states(page)).toEqual(URGENT_PATH);
  } finally {
    await page.evaluate(async (id) => fetch(`/api/workflows/${id}`, { method: "DELETE" }), id);
  }
});

test("marks the connection whose data a node is working on", async ({ page }) => {
  // trigger → Wait (5 seconds) → Claude → output
  await page.locator(".svelte-flow__edge").first().click({
    button: "right",
    force: true,
  });
  await page.getByRole("menuitem", { name: "Insert node" }).click();
  await page
    .getByRole("menuitem", {
      name: "Wait",
      exact: true,
    })
    .click();
  await expect(page.locator(".wf-node")).toHaveCount(4);

  // Deselect the new node, so the side panel shows the run input again.
  await page.keyboard.press("Escape");
  await page.locator("#run-input").fill("hello");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".wf-node.status-running")).toHaveCount(1);

  const running = await states(page);

  expect(Object.values(running).filter((state) => state === "flowing")).toHaveLength(1);
  expect(Object.values(running).filter((state) => state === "idle")).toHaveLength(2);

  const flowing = Object.keys(running).find((id) => running[id] === "flowing")!;

  await expect(line(page, flowing)).toHaveClass(/wf-edge-flowing/);

  // Only that connection moves; the others no longer animate while a run is going.
  await expect(page.locator(".svelte-flow__edge.animated")).toHaveCount(0);

  await expect(page.locator(".log li").last()).toHaveText(/Run complete/, { timeout: 15_000 });
  expect(Object.values(await states(page))).toEqual(["taken", "taken", "taken"]);
});

test("shows a failure going down its error branch", async ({ page }) => {
  // trigger → HTTP request that can't succeed (cloud metadata addresses are always refused), with its
  // normal output going to one Output node and its error branch to another.
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.keyboard.press("Delete");
  await page.locator(".wf-node", { hasText: "Output" }).click();
  await page.keyboard.press("Delete");
  await page.locator(".wf-node", { hasText: "Manual trigger" }).click();
  await page
    .locator(".palette-item")
    .filter({ has: page.locator("strong", { hasText: /^HTTP request$/ }) })
    .click();
  await expect(page.locator(".wf-node")).toHaveCount(2);
  await page.locator(".inspector").getByLabel("URL").fill("http://169.254.169.254/latest");

  const http = page.locator(".wf-node", { hasText: "HTTP request" });

  await http.click({ button: "right" });
  await page.getByRole("menuitem", { name: "If it fails" }).click();
  await page.getByRole("menuitemradio", { name: "Go down an error branch" }).click();

  for (const output of ["output", "error"]) {
    await http.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Add node after" }).click();
    await page.getByRole("menuitem", { name: `From "${output}"` }).click();
    await page
      .getByRole("menuitem", {
        name: "Output",
        exact: true,
      })
      .click();
  }

  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);

  const after = await states(page);
  const fromHttp = await page
    .locator(".svelte-flow__edge")
    .evaluateAll((edges) =>
      edges.map((edge) => ({ id: edge.getAttribute("data-id")!, label: edge.getAttribute("aria-label") ?? "" })),
    );

  const httpId = await page
    .locator(".svelte-flow__node", { has: page.locator(".wf-node", { hasText: "HTTP request" }) })
    .getAttribute("data-id");
  const outgoing = fromHttp.filter((edge) => edge.label.startsWith(`Edge from ${httpId} `));

  expect(outgoing).toHaveLength(2);
  expect(outgoing.map((edge) => after[edge.id]).sort()).toEqual(["taken", "untaken"]);
  expect(Object.values(after).sort()).toEqual(["taken", "taken", "untaken"]);
});
