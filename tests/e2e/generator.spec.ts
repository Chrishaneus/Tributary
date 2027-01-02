import { expect, test } from "@playwright/test";

// The test server runs in mock mode, where the generator's "model" builds a small workflow from the
// description, or asks a question when the description is very short.

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

const dialog = (page: import("@playwright/test").Page) => page.getByRole("dialog");

test("a workflow can be generated from a description, after answering the model's question", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "New from description…" }).click();
  await expect(dialog(page).getByRole("heading")).toHaveText("New workflow from a description");
  await dialog(page).getByLabel("What should the workflow do?").fill("summarize");
  await dialog(page).getByRole("button", { name: "Generate" }).click();

  await expect(dialog(page).getByLabel("What should the workflow do with its input?")).toBeVisible();
  await dialog(page).getByLabel("What should the workflow do with its input?").fill("Summarize it in one line");
  await dialog(page).getByRole("button", { name: "Continue" }).click();

  await expect(dialog(page).getByText("Mock: asks the model to do what the description says")).toBeVisible();
  await expect(dialog(page).getByRole("list", { name: "Check before running" })).toHaveText(
    "Do the work: Check the prompt.",
  );
  await dialog(page).getByRole("button", { name: "Open in the editor" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(page.locator(".wf-node", { hasText: "Do the work" })).toBeVisible();
  await expect(page.getByLabel("Workflow name")).toHaveValue("summarize");
  await expect(page.getByText("● Unsaved changes")).toBeVisible();

  // What to check stays on the canvas: the node is marked, and the note leads to it.
  const review = page.getByRole("region", { name: "Check before running" });

  await expect(review.getByRole("button", { name: /Check before running \(1\)/ })).toBeVisible();
  await expect(page.locator(".wf-node", { hasText: "Do the work" }).getByLabel("1 thing to check")).toBeVisible();
  await review.getByRole("button", { name: "Do the work: Check the prompt." }).click();
  await expect(page.locator(".inspector").getByLabel("Name", { exact: true })).toHaveValue("Do the work");
  await review.getByRole("button", { name: "Done" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".wf-node.needs-review")).toHaveCount(0);
});

test("a change is shown before it's applied, and undoes in one step", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Change with a description…" }).click();
  await dialog(page).getByLabel("What should change?").fill("Add another output for the input");
  await dialog(page).getByRole("button", { name: "Make the change" }).click();

  const changes = dialog(page).getByRole("list", { name: "Changes" });

  await expect(changes.locator("li")).toHaveText([
    "Adds Extra",
    'Changes Claude (changed): name (was "Claude")',
    "Connections: 1 added, 0 removed",
  ]);
  await dialog(page).getByRole("button", { name: "Apply" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.locator(".wf-node", { hasText: "Claude (changed)" })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(page.locator(".wf-node", { hasText: "Claude (changed)" })).toHaveCount(0);
});

test("a workflow can be explained, and the explanation used as its description", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Explain this workflow" }).click();
  await dialog(page)
    .getByRole("button", {
      name: "Explain",
      exact: true,
    })
    .click();
  await expect(dialog(page).getByText("Mock: this workflow runs Claude, then Output.")).toBeVisible();
  await dialog(page).getByRole("button", { name: "Use as the workflow's description" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 5, y: 5 } });
  await expect(page.getByLabel("Description")).toHaveValue("Mock: this workflow runs Claude, then Output.");
});

test("the empty canvas and the sidebar open the generator, and Escape closes it", async ({ page }) => {
  await page.locator(".svelte-flow__pane").click({
    button: "right",
    position: { x: 40, y: 40 },
  });
  await page.getByRole("menuitem", { name: "New workflow from a description…" }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole("tab", { name: /^Workflows/ }).click();
  await page.getByRole("button", { name: "New from description…" }).click();
  await expect(dialog(page)).toBeVisible();
});

test("the dialog keeps the focus and the keys to itself, and gives the focus back", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.getByRole("tab", { name: /^Workflows/ }).click();
  const opener = page.getByRole("button", { name: "New from description…" });

  await opener.click();
  await expect(dialog(page).getByLabel("What should the workflow do?")).toBeFocused();

  // Tab goes round inside the dialog.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog(page).evaluate((element) => element.contains(document.activeElement))).toBe(true);
  }

  // Keys pressed on a button in the dialog don't reach the canvas: Delete, undo and run do nothing there.
  await dialog(page).getByRole("button", { name: "Cancel" }).focus();
  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(page.locator(".wf-node.status-success")).toHaveCount(0);

  // Escape closes only the open list, then the dialog.
  await dialog(page).getByLabel("Provider").click();
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.locator(".wf-node.selected")).toHaveCount(1);
});

test("the instructions for other LLMs describe every node kind, without secret names", async ({ request }) => {
  const response = await request.get("/api/workflow-format");
  const text = await response.text();

  expect(response.headers()["content-type"]).toContain("text/markdown");
  expect(text).toContain("### embeddings (Embeddings)");
  expect(text).toContain("No secrets exist yet");
});

test("questions and changes that read the same are all shown", async ({ page }) => {
  const errors: string[] = [];
  const answers = [
    { kind: "questions", questions: ["Which one?", "Which one?"], meta: {} },
    {
      kind: "workflow",
      workflow: {
        name: "Same names",
        description: "",
        nodes: ["a", "b"].map((id) => ({
          id,
          position: { x: 0, y: 0 },
          data: { kind: "output", label: "Twin", config: { label: "Twin" } },
        })),
        edges: [],
      },
      summary: "",
      review: [],
      problems: [],
      missingSecrets: [],
      attempts: 1,
      meta: {},
    },
  ];

  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/generate", (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: `${JSON.stringify({
        type: "result",
        result: answers.shift(),
      })}\n`,
    }),
  );
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Change with a description…" }).click();
  await dialog(page).getByLabel("What should change?").fill("Two outputs");
  await dialog(page).getByRole("button", { name: "Make the change" }).click();
  await expect(dialog(page).getByLabel("Which one?")).toHaveCount(2);

  await dialog(page).getByLabel("Which one?").first().fill("Both");
  await dialog(page).getByRole("button", { name: "Continue" }).click();
  await expect(dialog(page).locator("li.added")).toHaveText(["Adds Twin", "Adds Twin"]);
  expect(errors).toEqual([]);
});
