// Test helpers for the social media nodes: a temporary accounts file with a connected account, and a fake
// network that answers by URL and records what it was sent.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import type { AccountProvider } from "#lib/common/types.ts";
import { accountKey, updateAccount } from "#lib/server/accounts/store.ts";

export interface SentCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** The body parsed as JSON, or as a form. */
  json?: Record<string, unknown>;
  form?: Record<string, string>;
}

export const reply = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

export const open = { blockPrivate: false, allowedHosts: [] };
export const signal = () => AbortSignal.timeout(10_000);

/**
 * Sets up a temporary accounts file and a fake network for the test file. `routes` maps "METHOD url-start"
 * (or just a URL start) to an answer; tests replace it as they go.
 */
export function fakeNetwork() {
  const state = {
    calls: [] as SentCall[],
    routes: {} as Record<string, (call: SentCall) => Response | Promise<Response>>,
  };

  let temporaryFolder = "";

  beforeAll(async () => {
    temporaryFolder = await mkdtemp(path.join(tmpdir(), "social-"));
    process.env.ACCOUNTS_FILE = path.join(temporaryFolder, "accounts.json");
  });
  afterAll(async () => {
    delete process.env.ACCOUNTS_FILE;
    await rm(temporaryFolder, {
      recursive: true,
      force: true,
    });
  });
  beforeEach(() => {
    state.calls = [];
    state.routes = {};
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const body = init?.body as string | undefined;
      const call: SentCall = {
        url: String(input),
        method: init?.method ?? "GET",
        headers: (init?.headers as Record<string, string>) ?? {},
        body,
      };

      if (body) {
        try {
          call.json = JSON.parse(body);
        } catch {
          call.form = Object.fromEntries(new URLSearchParams(body));
        }
      }

      state.calls.push(call);
      const route = Object.entries(state.routes)
        .filter(([pattern]) => {
          const [method, prefix] = pattern.includes(" ") ? pattern.split(" ") : [undefined, pattern];
          return (!method || method === call.method) && call.url.startsWith(prefix);
        })
        .sort(([first], [second]) => second.length - first.length)[0];
      if (!route) {
        throw new Error(`No fake answer for ${call.method} ${call.url}`);
      }

      const [, answer] = route;

      return answer(call);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(process.env.ACCOUNTS_FILE!, { force: true });
  });

  return state;
}

/** Stores a connected account with a token that's good for an hour; returns its key. */
export async function connectAccount({
  provider,
  id,
  name,
  extra,
  token = "account-token-1",
}: {
  provider: AccountProvider;
  id: string;
  name: string;
  extra?: Record<string, unknown>;
  token?: string;
}): Promise<string> {
  const key = accountKey(provider, id);

  await updateAccount(key, () => ({
    provider,
    id,
    name,
    connectedAt: new Date().toISOString(),
    tokens: { accessToken: token, expiresAt: Date.now() + 3_600_000 },
    ...(extra ? { extra } : {}),
  }));

  return key;
}
