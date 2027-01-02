// Test helpers for providers: a temporary providers.json, and server-sent event replies.
import type { ProviderConfig } from "#lib/common/providers";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { forgetProviders, writeProviders } from "#lib/server/providers/store.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeAll } from "vitest";

/** Points PROVIDERS_CONFIG at a temporary file for the test file; returns a function that writes it. */
export function temporaryProviders() {
  beforeAll(() => {
    process.env.PROVIDERS_CONFIG = path.join(testFolder, "providers.json");
  });
  afterEach(async () => {
    await rm(process.env.PROVIDERS_CONFIG!, { force: true });
    forgetProviders();
    forgetModelLists();
  });

  return (
    providers: Partial<ProviderConfig>[],
    fallback = "",
  ) =>
    writeProviders({
      default: fallback,
      providers: providers.map((provider) => ({ label: "", ...provider })),
    });
}

/** A streamed reply of server-sent events, one per item (objects as JSON). */
export const eventStream = (
  events: unknown[],
  status = 200,
) =>
  new Response(
    events.map((event) => `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`).join(""),
    {
      status,
      headers: { "content-type": "text/event-stream" },
    },
  );
