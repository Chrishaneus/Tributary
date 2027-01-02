import { createSession, SESSION_COOKIE } from "#lib/server/security";
import { isRedirect } from "@sveltejs/kit";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("$app/env/private", () => ({ APP_PASSWORD: "secret", ANTHROPIC_API_KEY: undefined, MOCK_CLAUDE: true }));
vi.mock("#lib/server/engine/scheduler.ts", () => ({ startScheduler: vi.fn() }));

const { handle } = await import("../hooks.server");

const BASE = "http://localhost:3000";
const resolve = vi.fn(async () => new Response("ok"));

async function request(
  pathname: string,
  cookie?: string,
) {
  const event = {
    url: new URL(pathname, BASE),
    request: new Request(BASE + pathname),
    cookies: { get: (name: string) => (name === SESSION_COOKIE ? cookie : undefined) },
  };
  try {
    return await (handle as (input: unknown) => Promise<Response>)({
      event,
      resolve,
    });
  } catch (error) {
    if (isRedirect(error)) {
      return { status: error.status, location: error.location };
    }

    throw error;
  }
}

describe("sign-in", () => {
  it("sends pages to the sign-in page, keeping where you were going", async () => {
    expect(await request("/?a=1")).toEqual({
      status: 303,
      location: "/login?next=%2F%3Fa%3D1",
    });
  });

  it("answers 401 for API calls without a session", async () => {
    expect((await request("/api/workflows")).status).toBe(401);
    // SvelteKit answers this address from the same route.
    expect((await request("/%61pi/workflows")).status).toBe(401);
  });

  it("lets signed-in requests through", async () => {
    expect((await request("/api/workflows", createSession("secret").value)).status).toBe(200);
  });

  it("rejects a session made with another password", async () => {
    expect((await request("/api/workflows", createSession("guess").value)).status).toBe(401);
  });

  it("keeps the sign-in page and webhooks reachable", async () => {
    expect((await request("/login")).status).toBe(200);
    expect((await request("/api/hooks/some-id")).status).toBe(200);
  });
});
