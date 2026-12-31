// Test helpers for providers: a temporary providers.json, and server-sent event replies.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll } from "vitest";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { forgetProviders, writeProviders } from "#lib/server/providers/store.ts";
import type { ProviderConfig } from "#lib/common/providers/types.ts";

/** Points PROVIDERS_CONFIG at a temporary file for the test file; returns a function that writes it. */
export function temporaryProviders() {
  let temporaryFolder = "";

  beforeAll(async () => {
    temporaryFolder = await mkdtemp(path.join(tmpdir(), "providers-"));
    process.env.PROVIDERS_CONFIG = path.join(temporaryFolder, "providers.json");
  });
  afterEach(async () => {
    await rm(process.env.PROVIDERS_CONFIG!, { force: true });
    forgetProviders();
    forgetModelLists();
  });
  afterAll(async () => {
    delete process.env.PROVIDERS_CONFIG;
    forgetProviders();
    await rm(temporaryFolder, {
      recursive: true,
      force: true,
    });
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
