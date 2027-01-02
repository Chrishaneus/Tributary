// Test helpers for the social media nodes: a temporary accounts file with a connected account, and a fake
// network that answers by URL and records what it was sent.
import type { SentCall } from "#lib/testing/types.ts";
import { rm } from "node:fs/promises";
import {
  afterEach,
  beforeEach,
  vi,
} from "vitest";
import type { AccountProvider } from "#lib/common/types";
import { accountKey, updateAccount } from "#lib/server/accounts";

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

  beforeEach(() => {
    state.calls = [];
    state.routes = {};
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const sent = init?.body;
      const body = typeof sent === "string" ? sent : undefined;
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

      if (sent instanceof FormData) {
        const fields = [...sent.entries()];

        call.form = Object.fromEntries(
          fields.filter((field): field is [string, string] => typeof field[1] === "string"),
        );
        call.files = Object.fromEntries(
          fields.filter((field): field is [string, File] => typeof field[1] !== "string"),
        );
      } else if (sent instanceof Uint8Array) {
        call.bytes = sent;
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
