import { hasCredentials, optedIn } from "../../playwright.real-claude.config.ts";
import {
  MODEL,
  open,
  output,
  result,
  run,
  trigger,
} from "./workflows";
import { expect, test } from "@playwright/test";

// Each test makes one to a few real Claude requests at low effort.
test.skip(!optedIn, "These tests call real Claude. Run them with REAL_CLAUDE=1 npm run test:real-claude.");
test.skip(
  !hasCredentials,
  "No Claude credentials: sign in to Claude Code (`claude`, then /login), set ANTHROPIC_API_KEY in .env, or run `ant auth login`.",
);

test("a Claude node answers, and the run shows its token use and cost", async ({ page }) => {
  await open(page, {
    name: "Real Claude",
    nodes: [
      trigger("PONG"),
      {
        id: "c",
        position: { x: 300, y: 0 },
        data: {
          kind: "claude",
          label: "Echo",
          config: {
            model: MODEL,
            effort: "low",
            maxTokens: 2000,
            prompt: "Reply with exactly this word and nothing else: {{input}}",
          },
        },
      },
      output("Answer"),
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "Answer" },
    ],
  });

  await run(page);
  await expect(result(page, "Answer")).toHaveText(/PONG/);
  await expect(page.locator(".usage")).toContainText("1 model call");
});

test("a Claude node returns JSON matching a schema", async ({ page }) => {
  const schema = {
    type: "object",
    properties: { city: { type: "string" }, country: { type: "string" } },
    required: ["city", "country"],
    additionalProperties: false,
  };

  await open(page, {
    name: "Real Claude JSON",
    nodes: [
      trigger("The Eiffel Tower"),
      {
        id: "c",
        position: { x: 300, y: 0 },
        data: {
          kind: "claude",
          label: "Where",
          config: {
            model: MODEL,
            effort: "low",
            maxTokens: 2000,
            prompt: "Where is this landmark? {{input}}",
            outputFormat: "json",
            jsonSchema: JSON.stringify(schema),
          },
        },
      },
      output("Place"),
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "Place" },
    ],
  });

  await run(page);
  const place = JSON.parse((await result(page, "Place").textContent()) ?? "");

  expect(place.city).toMatch(/Paris/i);
  expect(place.country).toMatch(/France/i);
});

test("a Classify node takes the branch of the right category", async ({ page }) => {
  await open(page, {
    name: "Real Classify",
    nodes: [
      trigger("I was charged twice for my subscription this month, please refund one of the payments."),
      {
        id: "c",
        position: { x: 300, y: 0 },
        data: {
          kind: "classify",
          label: "Sort",
          config: { model: MODEL, effort: "low", categories: ["billing", "bug report", "feature request"] },
        },
      },
      output("Billing", 0),
      output("Bug", 120),
      output("Feature", 240),
      output("Other", 360),
    ],
    edges: [
      { id: "e1", source: "t", target: "c" },
      { id: "e2", source: "c", target: "Billing", sourceHandle: "category:billing" },
      { id: "e3", source: "c", target: "Bug", sourceHandle: "category:bug report" },
      { id: "e4", source: "c", target: "Feature", sourceHandle: "category:feature request" },
      { id: "e5", source: "c", target: "Other", sourceHandle: "other" },
    ],
  });

  await run(page);
  await expect(page.locator(".result strong")).toHaveText(["Billing"]);
  await expect(result(page, "Billing")).toContainText("charged twice");
});

test("an Agent node calls its HTTP tool and answers from the result", async ({ page }) => {
  await open(page, {
    name: "Real Agent",
    nodes: [
      trigger("https://example.com"),
      {
        id: "a",
        position: { x: 300, y: 0 },
        data: {
          kind: "agent",
          label: "Reader",
          config: {
            model: MODEL,
            effort: "low",
            maxTurns: 4,
            httpTool: true,
            task: "Fetch {{input}} with the http_request tool and reply with only the page's main heading.",
          },
        },
      },
      output("Heading"),
    ],
    edges: [
      { id: "e1", source: "t", target: "a" },
      { id: "e2", source: "a", target: "Heading" },
    ],
  });

  await run(page);
  await expect(page.locator(".log")).toContainText("Reader: http_request");
  await expect(result(page, "Heading")).toHaveText(/Example Domain/);
});

/** Trigger → one Claude node → output, with these settings on the Claude node. */
const claudeWorkflow = (
  name: string,
  input: string,
  config: object,
) => ({
  name,
  nodes: [
    trigger(input),
    {
      id: "c",
      position: { x: 300, y: 0 },
      data: { kind: "claude", label: "Claude", config: { model: MODEL, effort: "low", maxTokens: 4000, ...config } },
    },
    output("Answer"),
  ],
  edges: [
    { id: "e1", source: "t", target: "c" },
    { id: "e2", source: "c", target: "Answer" },
  ],
});

test("a reply that reaches max tokens is kept, and the log says it was cut off", async ({ page }) => {
  await open(
    page,
    claudeWorkflow("Real cut-off", "300", {
      maxTokens: 300,
      prompt: "Write the whole numbers from 1 to {{input}} as English words, one per line, and nothing else.",
    }),
  );

  await run(page);
  await expect(page.locator(".log")).toContainText("cut off at the node's max tokens");
  await expect(result(page, "Answer")).toContainText(/one/i);
});

test("a Claude node searches the web", async ({ page }) => {
  await open(
    page,
    claudeWorkflow("Real web search", "Svelte", {
      webSearch: true,
      prompt:
        "Search the web for the official website of the {{input}} JavaScript framework. Reply with its address only.",
    }),
  );

  await run(page);
  await expect(result(page, "Answer")).toContainText("svelte.dev");
});

test("a Claude node fetches a page", async ({ page }) => {
  await open(
    page,
    claudeWorkflow("Real web fetch", "https://example.com", {
      webFetch: true,
      prompt: "Fetch {{input}} and reply with only the page's main heading.",
    }),
  );

  await run(page);
  await expect(result(page, "Answer")).toContainText("Example Domain");
});
