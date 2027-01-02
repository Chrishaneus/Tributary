import { openPreset, showTab } from "./sidebar";
import { expect, test } from "@playwright/test";

/** Uncaught errors in the page during the current test. */
let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  // Anything the Content Security Policy blocks shows up as a console error.
  page.on("console", (message) => {
    if (message.type() === "error" && /Content Security Policy/i.test(message.text())) {
      pageErrors.push(message.text());
    }
  });
  await page.goto("/");
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test.afterEach(() => {
  expect(pageErrors).toEqual([]);
});

test("starts with a trigger → Claude → output workflow", async ({ page }) => {
  await expect(page.locator(".wf-node .wf-node-label")).toHaveText(["Manual trigger", "Claude", "Output"]);
});

test("draws an arrowhead where each connection ends", async ({ page }) => {
  const paths = page.locator(".svelte-flow__edge path.svelte-flow__edge-path");

  await expect(paths).toHaveCount(2);
  for (const path of await paths.all()) {
    await expect(path).toHaveAttribute("marker-end", "url(#wf-arrowhead-idle)");
  }

  const fill = (color: string) =>
    page.locator(`#wf-arrowhead-${color} polyline`).evaluate((element) => getComputedStyle(element).fill);

  expect(await fill("idle")).toBe("rgb(102, 102, 102)");

  // A selected connection's arrowhead takes its line's color.
  const first = paths.first();

  await first.click({ force: true });
  await expect(first).toHaveAttribute("marker-end", "url(#wf-arrowhead-selected)");
  await expect(paths.last()).toHaveAttribute("marker-end", "url(#wf-arrowhead-idle)");
  expect(await fill("selected")).toBe(await first.evaluate((element) => getComputedStyle(element).stroke));
});

test("loads a preset, edits a node and runs it to the end", async ({ page }) => {
  await openPreset(page, "Support ticket triage");
  await expect(page.locator(".wf-node")).toHaveCount(7);
  await expect(page.locator(".wf-name")).toHaveValue("Support ticket triage");

  // Rename the If node from its settings panel.
  await page.locator(".wf-node", { hasText: "Is urgent?" }).click();
  await page.locator(".inspector input").first().fill("Urgent check");
  await expect(page.locator(".wf-node", { hasText: "Urgent check" })).toHaveCount(1);

  // Run with mocked Claude. For JSON output the mock picks the first enum value, "urgent", so the urgent branch runs.
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".wf-node.status-success")).toHaveCount(5);
  await expect(page.locator(".wf-node.status-skipped")).toHaveCount(2);
  await expect(page.locator(".result")).toHaveCount(1);
  await expect(page.locator(".result pre")).toContainText("[mock claude-opus-5-5]");
});

test("a number can be cleared and typed again, and isn't 0 meanwhile", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  const maxTokens = page.locator(".inspector").getByLabel("Max tokens");

  await expect(maxTokens).toHaveValue("16000");

  await maxTokens.fill("");
  await expect(page.locator(".inspector .issues")).toHaveCount(0);
  await maxTokens.fill("0");
  await expect(page.locator(".inspector .issues")).toContainText("Max tokens must be a whole number");
  await maxTokens.fill("2000");
  await expect(page.locator(".inspector .issues")).toHaveCount(0);

  // Leaving it empty keeps the last number.
  await maxTokens.fill("");
  await maxTokens.blur();
  await expect(maxTokens).toHaveValue("2000");
});

test("adds a node from the palette", async ({ page }) => {
  await page.locator(".palette-item", { hasText: "HTTP request" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.locator(".inspector-kind")).toHaveText("HTTP request");
});

test("says so when a saved workflow can't be deleted, and keeps it in the list", async ({ page }) => {
  await page.locator(".wf-name").fill("Undeletable");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".list li")).toHaveText([/Undeletable/]);
  await page.route("**/api/workflows/*", (route) =>
    route.request().method() === "DELETE"
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          body: '{"message":"Disk is read-only."}',
        })
      : route.fallback(),
  );
  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".status-text")).toHaveText('Couldn\'t delete "Undeletable": Disk is read-only.');
  await expect(page.locator(".list li")).toHaveText([/Undeletable/]);

  // Delete it for real, so it doesn't stay for other tests.
  await page.unroute("**/api/workflows/*");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("saves, reopens and deletes a workflow", async ({ page }) => {
  await page.locator(".wf-name").fill("E2E workflow");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".list li")).toHaveText([/E2E workflow/]);

  await page.reload();
  await showTab(page, "Workflows");
  await page.locator(".list li .saved-name", { hasText: "E2E workflow" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("E2E workflow");

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("lists problems, blocks the run, and selects the node when a problem is clicked", async ({ page }) => {
  await expect(page.locator(".issues li")).toHaveCount(0);
  await page.locator(".palette-item", { hasText: "Output" }).click();

  // Back to the run panel.
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });

  await expect(page.locator(".run-panel .issues li.error")).toHaveText([/Nothing is connected/]);
  await expect(page.getByRole("button", { name: "▶ Run workflow" })).toBeDisabled();
  await expect(page.locator(".wf-node .wf-node-issue.error")).toHaveCount(1);

  await page.locator(".run-panel .issues button").click();
  await expect(page.locator(".inspector-kind")).toHaveText("Output");
  await expect(page.locator(".inspector .issues li.error")).toHaveCount(1);
});

test("turns on a webhook and starts the workflow from outside the editor", async ({ page, request }) => {
  await openPreset(page, "Summarize text");
  await page.locator(".wf-name").fill("Webhook test");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".list li")).toHaveText([/Webhook test/]);

  await page
    .getByRole("button", {
      name: "Webhook",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "Turn on webhook" }).click();

  const command = await page.locator(".webhook pre").innerText();
  const url = command.match(/curl -X POST (\S+)/)![1];
  const token = command.match(/Bearer ([\w-]+)/)![1];

  const response = await request.post(url, {
    headers: { authorization: `Bearer ${token}` },
    data: { input: "Notes to summarize" },
  });

  expect(response.status()).toBe(200);

  const body = await response.json();

  expect(body.ok).toBe(true);
  expect(body.results.Summary).toContain("[mock claude-opus-5-5]");

  // Clean up.
  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("keeps a history of runs and shows a past run on the canvas", async ({ page }) => {
  await openPreset(page, "Summarize text");
  await page.locator(".wf-name").fill("History test");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".list li")).toHaveText([/History test/]);

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);

  await page
    .getByRole("button", {
      name: "History",
      exact: true,
    })
    .click();
  await expect(page.locator(".runs li")).toHaveCount(1);
  await expect(page.locator(".runs li")).toContainText("editor");

  await page.reload();
  await expect(page.locator(".wf-node.status-success")).toHaveCount(0);
  await showTab(page, "Workflows");
  await page.locator(".list li .saved-name", { hasText: "History test" }).click();
  await page
    .getByRole("button", {
      name: "History",
      exact: true,
    })
    .click();
  await page.locator(".runs li .run-link").click();
  await expect(page.locator(".wf-node.status-success")).toHaveCount(3);
  await expect(page.locator(".result pre")).toContainText("[mock claude-opus-5-5]");
  await expect(page.locator(".log li").first()).toContainText("Showing a past run");

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("checks the schedule pattern as you type", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Schedule",
      exact: true,
    })
    .click();
  await expect(page.locator(".schedule")).toContainText("Next:");
  await page.locator("#schedule-cron").fill("every morning");
  await expect(page.locator(".schedule .error-text")).toContainText("isn't a valid cron pattern");
  await expect(page.locator(".schedule")).toContainText("Save the workflow to start the schedule.");
});

test("message triggers check the chats, and say when the bot's token is missing", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Messages",
      exact: true,
    })
    .click();
  const messages = page.locator(".messages");

  await messages.getByLabel("Run for each message").click();
  await expect(messages).toContainText("No chats are listed yet");
  await page.locator("#messages-chats").fill("@ada");
  await expect(messages.locator(".error-text")).toContainText("isn't a chat's id");
  await page.locator("#messages-chats").fill("42");
  await page.locator("#messages-token").fill("E2E_NO_SUCH_BOT");
  await page.keyboard.press("Control+s");
  await expect(messages.getByRole("status")).toContainText("SECRET_E2E_NO_SUCH_BOT");

  // Another service asks for other things, and starts with no chats.
  await page.locator("#messages-service").click();
  await page.getByRole("option", { name: "WhatsApp" }).click();
  await expect(page.locator("#messages-chats")).toHaveValue("");
  await expect(messages.locator(".error-text")).toContainText("phone number id");
  await page.locator("#messages-number").fill("106540352242922");
  await page.locator("#messages-app-secret").fill("E2E_NO_SUCH_APP");
  await page.keyboard.press("Control+s");
  await expect(messages.getByRole("status")).toContainText("SECRET_E2E_NO_SUCH_APP");

  // Nothing unsigned gets in.
  const unsigned = await page.request.post("/api/hooks/messages/whatsapp", { data: { object: "page" } });

  expect(unsigned.status()).toBe(403);

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("exports a workflow and imports it back as a new workflow", async ({ page }) => {
  await openPreset(page, "Code review");
  const downloadPromise = page.waitForEvent("download");

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Export" }).click();

  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("Code-review.workflow.json");

  const file = await download.path();

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page
    .getByRole("menuitem", {
      name: "New",
      exact: true,
    })
    .click();
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.locator(".wf-name")).toHaveValue("Code review");
  await expect(page.locator(".wf-node")).toHaveCount(5);
  await expect(page.locator(".status-text")).toContainText("Imported");

  await page.locator('input[type="file"]').setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"nodes": 1}'),
  });
  await expect(page.locator(".status-text")).toContainText("Import failed: nodes must be a list.");
});

test("undoes and redoes edits", async ({ page }) => {
  await page.locator(".palette-item", { hasText: "Template" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Undo" })).toBeEnabled(); // the new node is recorded

  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("marks unsaved changes and asks before discarding them", async ({ page }) => {
  await expect(page.locator(".dirty")).toHaveCount(0);
  await page.locator(".wf-name").fill("Changed");
  await expect(page.locator(".dirty")).toHaveText("● Unsaved changes");

  // Cancelling the question keeps the work.
  page.once("dialog", (dialog) => dialog.dismiss());
  await openPreset(page, "Summarize text");
  await expect(page.locator(".wf-name")).toHaveValue("Changed");

  // Saving clears the marker; then switching needs no question.
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".dirty")).toHaveCount(0);
  await openPreset(page, "Summarize text");
  await expect(page.locator(".wf-name")).toHaveValue("Summarize text");

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("places a clicked node next to the selected node and connects it", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.locator(".palette-item", { hasText: "Template" }).click();
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await expect(page.locator(".svelte-flow__edge")).toHaveCount(3);

  // No two nodes overlap.
  const boxes = await page
    .locator(".wf-node")
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
  for (let i = 0; i < boxes.length; i++) {
    for (let next = i + 1; next < boxes.length; next++) {
      const [first, second] = [boxes[i], boxes[next]];
      const overlap =
        first.left < second.right &&
        second.left < first.right &&
        first.top < second.bottom &&
        second.top < first.bottom;

      expect(overlap).toBe(false);
    }
  }
});

test("copies and pastes nodes, and duplicates the workflow", async ({ page }) => {
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(page.locator(".wf-node")).toHaveCount(4);
  await page.keyboard.press("Control+v");
  await expect(page.locator(".wf-node")).toHaveCount(5);

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.locator(".wf-name")).toHaveValue("Untitled workflow (copy)");
  await expect(page.locator(".wf-node")).toHaveCount(5);
});

test("tidies up the layout so nothing overlaps", async ({ page }) => {
  // Drop three nodes in the same spot, connected in a row.
  for (const kind of ["Template", "Template", "Output"]) {
    await page.locator(".svelte-flow__pane").click({ position: { x: 20, y: 20 } });
    await page
      .locator(".palette-item", { hasText: kind })
      .dragTo(page.locator(".svelte-flow__pane"), { targetPosition: { x: 300, y: 300 } });
  }

  await page.getByRole("button", { name: "Tidy up" }).click();

  const overlaps = () =>
    page.locator(".wf-node").evaluateAll((elements) => {
      const boxes = elements.map((element) => element.getBoundingClientRect());

      return boxes.flatMap((first, index) =>
        boxes
          .slice(index + 1)
          .filter(
            (second) =>
              first.left < second.right &&
              second.left < first.right &&
              first.top < second.bottom &&
              second.top < first.bottom,
          ),
      ).length;
    });

  await expect.poll(overlaps).toBe(0);
});

test("shows what a node received after a run", async ({ page }) => {
  await page.locator(".run-panel textarea").nth(1).fill("my question");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await page.locator(".wf-node-label", { hasText: /^Claude$/ }).click();
  await page.getByRole("button", { name: /^Input/ }).click();
  await expect(page.locator(".input-preview pre")).toHaveText("my question");
});

test("keyboard shortcuts save, run, delete and deselect", async ({ page }) => {
  await page.locator(".wf-name").fill("Shortcut test");
  await page.locator(".wf-name").press("Control+s");
  await expect(page.locator(".list li")).toHaveText([/Shortcut test/]);

  await page.locator(".run-panel textarea").nth(1).fill("hello");
  await page.keyboard.press("Control+Enter");
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);

  await page.locator(".wf-node-label", { hasText: /^Output$/ }).click();
  await expect(page.locator(".inspector")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".inspector")).toHaveCount(0);

  await page.locator(".wf-node-label", { hasText: /^Output$/ }).click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".wf-node")).toHaveCount(2);

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("hides and shows the side columns, and starts with the palette hidden on narrow screens", async ({ page }) => {
  await page.getByRole("button", { name: "Toggle the left panel" }).click();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.getByRole("button", { name: "Toggle the right panel" }).click();
  await expect(page.locator(".panel")).toHaveCount(0);

  // Selecting a node brings its settings back.
  await page.locator(".wf-node-label", { hasText: /^Output$/ }).click();
  await expect(page.locator(".inspector")).toBeVisible();

  await page.setViewportSize({
    width: 900,
    height: 700,
  });
  await page.reload();
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(page.locator(".wf-node")).toHaveCount(3);
});

test("closes the Workflow menu when clicking elsewhere", async ({ page }) => {
  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("menuitem", {
      name: "New",
      exact: true,
    }),
  ).toBeVisible();

  // The open menu blocks pointer events on the page behind it, so click by position.
  const pane = (await page.locator(".svelte-flow__pane").boundingBox())!;

  await page.mouse.click(pane.x + 20, pane.y + 20);
  await expect(
    page.getByRole("menuitem", {
      name: "New",
      exact: true,
    }),
  ).toBeHidden();
});

test("works when opened at 127.0.0.1 as well as localhost", async ({ page, baseURL }) => {
  await page.goto(baseURL!.replace("localhost", "127.0.0.1"));
  await page.locator(".wf-name").fill("Loopback test");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".list li")).toHaveText([/Loopback test/]);
  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
  await expect(page.locator(".status-text")).not.toContainText("failed");
});

test("pauses for approval and continues down the approved branch", async ({ page }) => {
  // Trigger → Approval → (approved) Output; built through the API, then opened via import.
  const workflow = {
    name: "Approval test",
    nodes: [
      {
        id: "t",
        position: { x: 0, y: 0 },
        data: { kind: "trigger", label: "Start", config: { sampleInput: "draft" } },
      },
      {
        id: "a",
        position: { x: 280, y: 0 },
        data: { kind: "approval", label: "Check", config: { message: "Publish {{input}}?" } },
      },
      {
        id: "yes",
        position: { x: 560, y: 0 },
        data: { kind: "output", label: "Published", config: { label: "Published" } },
      },
      { id: "no", position: { x: 560, y: 160 }, data: { kind: "output", label: "Held", config: { label: "Held" } } },
    ],
    edges: [
      { id: "e1", source: "t", target: "a" },
      { id: "e2", source: "a", target: "yes", sourceHandle: "approved" },
      { id: "e3", source: "a", target: "no", sourceHandle: "rejected" },
    ],
  };

  await page.locator('input[type="file"]').setInputFiles({
    name: "approval.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await expect(page.locator(".wf-name")).toHaveValue("Approval test");

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".wf-node.status-waiting")).toHaveCount(1);
  await expect(page.locator(".approvals li pre")).toHaveText("Publish draft?");

  await page
    .getByRole("button", {
      name: "Approve",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".result strong")).toHaveText(["Published"]);
  await expect(page.locator(".approvals li")).toHaveCount(0);
});

test("groups the palette and filters it by search", async ({ page }) => {
  await expect(page.locator(".palette-category")).toHaveText([
    "Start",
    "AI",
    "Connect",
    "Messaging",
    "Social",
    "Logic",
    "Lists and data",
    "Finish",
  ]);

  // A folded group stays folded after a reload, and still opens for a search.
  await page.getByRole("button", { name: /^Lists and data/ }).click();
  await expect(page.locator(".palette-item", { hasText: "CSV" })).toBeHidden();
  await page.reload();
  await expect(page.locator(".palette-item", { hasText: "CSV" })).toBeHidden();

  await page.getByRole("searchbox", { name: "Search nodes" }).fill("csv");
  await expect(page.locator(".palette-item strong")).toHaveText(["CSV"]);
  await expect(page.locator(".palette-category")).toHaveText(["Lists and data"]);
  await page.getByRole("searchbox", { name: "Search nodes" }).fill("zzz");
  await expect(page.locator(".sidebar")).toContainText('No node matches "zzz".');
});

test("sends a failure down the error branch and finishes the run", async ({ page }) => {
  const output = (
    id: string,
    y: number,
  ) => ({
    id,
    position: { x: 560, y },
    data: { kind: "output", label: id, config: { label: id } },
  });
  const workflow = {
    name: "Error branch test",
    nodes: [
      { id: "t", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Start", config: {} } },
      {
        id: "c",
        position: { x: 280, y: 0 },
        data: { kind: "code", label: "Fails", config: { code: 'throw new Error("boom")' }, errorBranch: true },
      },
      output("Done", 0),
      output("Handled", 160),
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "Done" },
      { id: "e3", source: "c", target: "Handled", sourceHandle: "error" },
    ],
  };

  await page.locator('input[type="file"]').setInputFiles({
    name: "error-branch.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(workflow)),
  });
  await expect(page.locator(".wf-name")).toHaveValue("Error branch test");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(page.locator(".wf-handle-label")).toHaveText(["ok", "error"]);

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".log")).toContainText("Fails failed, continuing down its error branch");
  await expect(page.locator(".result strong")).toHaveText(["Handled"]);

  // The setting is in the Inspector.
  await page.locator(".wf-node", { hasText: "Fails" }).click();
  const choice = page.getByLabel("If it fails");

  await expect(choice).toHaveText("Go down an error branch");

  // Going on instead: the normal path runs, with the error as the result.
  await page.locator(".svelte-flow__edge").last().click({ force: true });
  await page.keyboard.press("Delete");
  await page.locator(".wf-node", { hasText: "Fails" }).click();
  await choice.click();
  await page.getByRole("option", { name: "Go on with the error as its output" }).click();
  await expect(page.locator(".wf-handle-label")).toHaveCount(0);
  await page.locator(".wf-node", { hasText: "Handled" }).click();
  await page.keyboard.press("Delete");
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete, without: Fails/);
  await expect(page.locator(".result")).toContainText('"Fails" failed: ');
  await expect(page.locator(".result strong")).toHaveText(["Done"]);

  // History marks the run, apart from the one before, which ran as planned.
  await page
    .getByRole("button", {
      name: "History",
      exact: true,
    })
    .click();
  const runs = page.locator(".runs li");

  await expect(runs).toHaveCount(2);
  await expect(runs.first().locator(".run-status")).toHaveText("!");
  await expect(runs.first()).toContainText("Without: Fails");
  await expect(runs.last().locator(".run-status")).toHaveText("✓");
  await runs.first().locator(".run-link").click();
  await expect(page.locator(".log")).toContainText("It went on without: Fails");

  page.once("dialog", (dialog) => dialog.accept());
  await showTab(page, "Workflows");
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
});

test("preset categories collapse, stay collapsed after a reload, and open while searching", async ({ page }) => {
  await showTab(page, "Workflows");
  const support = page.getByRole("button", { name: /^Support/ }).filter({ has: page.locator(".card-count") });
  const triage = page.locator(".preset", { hasText: "Support ticket triage" });

  await expect(support).toHaveAttribute("aria-expanded", "true");
  await expect(triage).toBeVisible();

  await support.click();
  await expect(support).toHaveAttribute("aria-expanded", "false");
  await expect(triage).toBeHidden();
  await expect(page.locator(".preset", { hasText: "Summarize text" })).toBeVisible();

  await page.reload();
  await expect(support).toHaveAttribute("aria-expanded", "false");
  await expect(triage).toBeHidden();

  // A search shows every match, then the category is closed again.
  const search = page.getByRole("searchbox", { name: "Search workflows" });

  await search.fill("triage");
  await expect(triage).toBeVisible();
  await search.fill("");
  await expect(triage).toBeHidden();

  await support.click();
  await expect(triage).toBeVisible();
  await page.reload();
  await expect(triage).toBeVisible();
});

test("the sidebar has a Nodes tab and a Workflows tab with the saved workflows and presets", async ({ page }) => {
  const nodesTab = page.getByRole("tab", { name: /^Nodes/ });
  const workflowsTab = page.getByRole("tab", { name: /^Workflows/ });

  await expect(nodesTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".palette-item").first()).toBeVisible();
  await expect(page.locator(".preset").first()).toBeHidden();

  await workflowsTab.click();
  await expect(page.locator(".palette-item").first()).toBeHidden();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  await expect(page.locator(".preset", { hasText: "Support ticket triage" })).toBeVisible();

  // Saving adds the workflow to the tab and its count.
  await page.locator(".wf-name").fill("Tabs test");
  await page
    .getByRole("button", {
      name: "Save",
      exact: true,
    })
    .click();
  await expect(workflowsTab).toHaveText(/Workflows\s*1/);
  await expect(page.locator(".list li.active .saved-name")).toHaveText("Tabs test");

  // The search filters both the saved workflows and the presets.
  const search = page.getByRole("searchbox", { name: "Search workflows" });

  await search.fill("ticket triage");
  await expect(page.locator(".list li")).toHaveCount(0);
  await expect(page.getByText('No saved workflow matches "ticket triage".')).toBeVisible();
  await expect(page.locator(".preset strong")).toHaveText(["Support ticket triage"]);
  await search.fill("tabs");
  await expect(page.locator(".list li")).toHaveText([/Tabs test/]);
  await expect(page.getByText('No preset matches "tabs".')).toBeVisible();

  // The open tab is remembered after a reload.
  await page.reload();
  await expect(workflowsTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".list li")).toHaveText([/Tabs test/]);

  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".list li .delete-saved").click();
  await expect(page.locator(".list li")).toHaveCount(0);
  await expect(workflowsTab.locator(".tab-count")).toHaveCount(0);
});

test("menus animate as they open and close, and checked boxes are filled in", async ({ page }) => {
  const animation = (element: Element) => getComputedStyle(element).animationName;

  await page
    .getByRole("button", {
      name: "Workflow",
      exact: true,
    })
    .click();

  const menu = page.getByRole("menu");

  expect(await menu.evaluate(animation)).toBe("enter");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await page.locator(".wf-node", { hasText: "Claude" }).click();
  const box = page.getByLabel("Run once per item");
  const background = () => box.evaluate((element) => getComputedStyle(element).backgroundColor);
  const unchecked = await background();

  await box.click();
  await expect(box).toBeChecked();

  // The color fades in, so wait for it to change.
  await expect.poll(background).not.toBe(unchecked);
});

test("the Git node's settings follow the action and the provider", async ({ page }) => {
  const inspector = page.locator(".inspector");
  const choose = async (
    label: string,
    option: string,
  ) => {
    await inspector.getByLabel(label, { exact: true }).click();
    await page
      .getByRole("option", {
        name: option,
        exact: true,
      })
      .click();
  };

  await page.locator(".palette-item", { hasText: "Git" }).click();

  await choose("Action", "Create a pull request");
  await expect(inspector.getByLabel("Branch with the changes")).toBeVisible();
  await expect(inspector.getByLabel("Merge into")).toHaveAttribute("placeholder", "default branch");
  await expect(inspector.getByLabel("Open as a draft pull request")).toBeVisible();
  await inspector.getByLabel("Repository (owner/name)").fill("octo/repo");
  await expect(inspector.locator(".issues li.error")).toHaveText([
    "Enter the branch with the changes.",
    "Enter the pull request title.",
  ]);

  await choose("Action", "Update a pull request");
  await expect(inspector.getByLabel("Pull request number")).toBeVisible();
  await expect(inspector.getByLabel("New target branch")).toBeVisible();
  await choose("State", "Close");
  await inspector.getByLabel("Pull request number").fill("4");
  await expect(inspector.locator(".issues li.error")).toHaveCount(0);

  // Merging: a method, and an optional commit message; only GitHub rebases.
  await choose("Action", "Merge a pull request");
  await expect(inspector.getByLabel("Pull request number")).toHaveValue("4");
  await expect(inspector.getByLabel("Commit message (optional)")).toBeVisible();
  await choose("Merge method", "Rebase onto the target");
  await expect(inspector.locator(".issues li.error")).toHaveCount(0);

  // GitLab calls them merge requests.
  await choose("Provider", "GitLab");
  await expect(inspector.getByLabel("Merge request number")).toBeVisible();
  await expect(inspector.getByLabel("Token secret")).toHaveValue("GITLAB_TOKEN");
  await expect(inspector.getByLabel("Merge method", { exact: true })).toHaveText("Merge commit");
  await inspector.getByLabel("Merge method", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText(["Merge commit", "Squash into one commit"]);
  await page.getByRole("option", { name: "Squash into one commit" }).click();
  await choose("Action", "Comment on a merge request");
  await expect(inspector.getByLabel("Comment", { exact: true })).toBeVisible();
  await choose("Action", "Merge a merge request");

  // Phabricator: revisions and tasks, a server address instead of a repository.
  await choose("Provider", "Phabricator");
  await expect(inspector.getByLabel("Repository (owner/name)")).toHaveCount(0);
  await expect(inspector.getByLabel("Project (group/name)")).toHaveCount(0);
  await expect(inspector.getByLabel("New target branch")).toHaveCount(0);
  await expect(inspector.getByLabel("Revision (D34)")).toBeVisible();
  await expect(inspector.getByLabel("Token secret")).toHaveValue("PHABRICATOR_TOKEN");
  await expect(inspector.locator(".issues li.error")).toHaveText(["Enter the Phabricator server's address."]);
  await inspector.getByLabel("Action", { exact: true }).click();
  await expect(page.getByRole("option")).toHaveText([
    "List open tasks",
    "Get a task",
    "Get a revision",
    "Create a task",
    "Comment on a task or revision",
    "Create a revision",
    "Update a revision",
    "List landed revisions",
  ]);
  await page.keyboard.press("Escape");

  // By address: that says which server, number and token.
  await choose("Provider", "From the address");
  await expect(inspector.getByLabel("Token secret")).toHaveCount(0);
  await expect(inspector.getByLabel("Pull request number")).toHaveCount(0);
  await inspector.getByLabel("Address", { exact: true }).fill("https://git.example.com/a/b/-/merge_requests/8");
  await expect(inspector.locator(".issues li.error")).toHaveCount(0);
  await choose("Action", "Create a release");
  await expect(inspector.getByText("GitLab has no draft releases")).toBeVisible();
  await expect(inspector.locator(".issues li.error")).toHaveText(["Enter the release's tag."]);

  // The number from before, which the address replaced, is gone.
  await choose("Provider", "GitLab");
  await choose("Action", "Get a CI run");
  await expect(inspector.getByLabel("Pipeline number")).toHaveValue("");
  await expect(inspector.getByLabel("Token secret")).toHaveValue("GITLAB_TOKEN");
});

test("Claude nodes run on the workflow's default model unless they choose their own", async ({ page }) => {
  // With nothing selected, the panel has the workflow's settings.
  const defaultModel = page.locator("#wf-default-model");

  await expect(defaultModel).toHaveText("Server default (Claude Opus 5.5)");
  await defaultModel.click();
  await page.getByRole("option", { name: "Claude Sonnet 5.5" }).click();
  await page.locator("#run-input").fill("Hello");

  // The starter Claude node follows it.
  await page.locator(".wf-node", { hasText: "Claude" }).click();
  const nodeModel = page.locator(".inspector [id$='-model']").first();

  await expect(nodeModel).toHaveText("Workflow default (Claude Sonnet 5.5)");

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);

  const reply = page.locator(".wf-node").nth(1).locator(".wf-node-preview");

  await expect(reply).toContainText("[mock claude-sonnet-5-5]");

  // A node's own choice wins.
  await page.locator(".wf-node").nth(1).click();
  await nodeModel.click();
  await page.getByRole("option", { name: "Claude Haiku 5.5" }).click();
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(reply).toContainText("[mock claude-haiku-5-5]");
});

test("a node can take its model from the run input", async ({ page }) => {
  await page.locator("#run-input").fill('{"model": "claude-haiku-5-5", "text": "Hello"}');
  await page.locator(".wf-node").nth(1).click();

  const nodeModel = page.locator(".inspector [id$='-model']").first();

  await nodeModel.click();
  await page.getByRole("option", { name: "Other model id…" }).click();
  await page.locator(".inspector [id$='-model-id']").first().fill("{{input.model}}");
  await expect(page.getByText("Filled in when the node runs")).toBeVisible();

  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/Run complete/);
  await expect(page.locator(".wf-node").nth(1).locator(".wf-node-preview")).toContainText("[mock claude-haiku-5-5]");

  // A model the list doesn't allow stops the node.
  await page.locator(".svelte-flow__pane").click({ position: { x: 5, y: 5 } });
  await page.locator("#run-input").fill('{"model": "not a model"}');
  await page
    .getByRole("button", {
      name: "▶ Run",
      exact: true,
    })
    .click();
  await expect(page.locator(".log li").last()).toHaveText(/isn't one this account can use/);
});

test("a social media node asks for a connected account, and is in the Social group", async ({ page }) => {
  const social = page
    .locator(".card-group")
    .filter({ has: page.locator(".palette-category", { hasText: /^Social$/ }) });

  await expect(social.locator(".palette-item strong")).toHaveText([
    "Facebook",
    "Instagram",
    "X",
    "Reddit",
    "LinkedIn",
    "TikTok",
  ]);

  await page
    .locator(".palette-item")
    .filter({ has: page.locator("strong", { hasText: /^X$/ }) })
    .click();

  const inspector = page.locator(".inspector");

  await expect(inspector.getByLabel("Account")).toHaveText("No account connected");
  await expect(inspector.getByText("Settings › Connected accounts")).toBeVisible();
  await expect(inspector.locator(".issues li.error")).toContainText([
    "Choose the X account to use (connect one under Settings).",
  ]);
});

test("social media nodes show the fields a reply to a comment needs", async ({ page }) => {
  const inspector = page.locator(".inspector");
  const open = async (
    title: string,
    action: string,
  ) => {
    await page
      .locator(".palette-item")
      .filter({ has: page.locator("strong", { hasText: new RegExp(`^${title}$`) }) })
      .click();
    await inspector.getByLabel("Action", { exact: true }).click();
    await page
      .getByRole("option", {
        name: action,
        exact: true,
      })
      .click();
  };

  for (const title of ["Facebook", "Instagram"]) {
    await open(title, "Reply to a comment");
    await inspector.getByLabel("Comment id").fill("99_7");
    await expect(inspector.getByLabel("Reply", { exact: true })).toHaveValue("{{input}}");
  }

  await open("Reddit", "Read a post's comments");
  await expect(inspector.getByLabel("Post (t3_…, or its address)")).toBeVisible();
  await expect(inspector.getByLabel("Subreddit")).toHaveCount(0);

  await open("LinkedIn", "Comment on a post or comment");
  await expect(inspector.getByLabel("Post or comment to answer (address or URN)")).toBeVisible();
  await expect(inspector.getByLabel("Comment as")).toBeVisible();
  await expect(inspector.getByLabel("Image (optional)")).toHaveCount(0);
});

test("the Messaging group has the chat services, and Teams can send as a connected account", async ({ page }) => {
  const messaging = page
    .locator(".card-group")
    .filter({ has: page.locator(".palette-category", { hasText: /^Messaging$/ }) });

  await expect(messaging.locator(".palette-item strong")).toHaveText([
    "Slack message",
    "Discord message",
    "Teams message",
    "Telegram",
    "WhatsApp",
    "Messenger",
    "Viber",
    "Email",
  ]);

  await page
    .locator(".palette-item")
    .filter({ has: page.locator("strong", { hasText: /^Teams message$/ }) })
    .click();

  const inspector = page.locator(".inspector");

  await expect(inspector.getByLabel("Webhook URL secret")).toHaveValue("TEAMS_WEBHOOK_URL");
  await inspector.getByLabel("Send with").click();
  await page.getByRole("option", { name: "A connected account" }).click();
  await expect(inspector.getByLabel("Account")).toHaveText("No account connected");
  await expect(inspector.getByLabel("Webhook URL secret")).toHaveCount(0);
  await expect(inspector.locator(".issues li.error")).toContainText([
    "Choose the Microsoft account to use (connect one under Settings).",
    "Enter the channel's link (its ⋯ menu › Get link to channel).",
  ]);
});

test("the settings panel follows the selection, and dragging a node doesn't open a hidden panel", async ({ page }) => {
  const claude = page.locator(".wf-node", { hasText: "Claude" });
  const nameField = page.locator(".inspector input").first();

  await claude.click();
  await expect(nameField).toHaveValue("Claude");

  // Undo keeps the node selected, with its settings open.
  await nameField.fill("Summary");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(nameField).toHaveValue("Claude");
  await expect(page.locator(".svelte-flow__node.selected")).toHaveCount(1);

  // With several nodes selected there's no single node to show the settings of.
  await page.locator(".svelte-flow__pane").click({ position: { x: 40, y: 40 } });
  await expect(page.locator(".inspector")).toHaveCount(0);
  await page.keyboard.press("Control+a");
  await expect(page.locator(".svelte-flow__node.selected")).toHaveCount(3);
  await expect(page.locator(".inspector")).toHaveCount(0);

  await page.locator(".svelte-flow__pane").click({ position: { x: 40, y: 40 } });
  await page.getByRole("button", { name: "Toggle the right panel" }).click();
  const box = (await claude.boundingBox())!;

  await page.mouse.move(box.x + 60, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator(".svelte-flow__node.selected")).toHaveCount(1);
  await expect(page.locator(".inspector")).toHaveCount(0);

  await claude.click();
  await expect(nameField).toHaveValue("Claude");
});
