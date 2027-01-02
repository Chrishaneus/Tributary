import {
  expect,
  it,
  vi,
} from "vitest";

vi.mock("$app/env/private", () => ({ APP_PASSWORD: undefined }));
vi.mock("#lib/server/engine/scheduler.ts", () => ({ startScheduler: vi.fn() }));

const { handle } = await import("../hooks.server");

async function statusAt(
  host: string,
  path: string,
  {
    method = "GET",
    origin,
  }: {
    method?: string;
    origin?: string;
  } = {},
) {
  const event = {
    url: new URL(path, `http://${host}`),
    request: {
      method,
      headers: new Headers({
        host,
        ...(origin ? { origin } : {}),
      }),
    },
    cookies: { get: () => undefined },
  };
  const response = await (handle as (input: unknown) => Promise<Response>)({
    event,
    resolve: async () => new Response("ok"),
  });

  return { status: response.status, noSniff: response.headers.get("x-content-type-options") };
}

it("without a password, answers only at an address no website can take", async () => {
  expect(await statusAt("localhost:3000", "/api/workflows")).toEqual({
    status: 200,
    noSniff: "nosniff",
  });
  expect((await statusAt("evil.example:3000", "/api/workflows")).status).toBe(403);
  expect((await statusAt("evil.example:3000", "/")).status).toBe(403);
});

it("still takes webhooks at any address, since they carry their own token", async () => {
  expect((await statusAt("flows.example.com", "/api/hooks/some-id")).status).toBe(200);
});

it.each(["/api/settings", "/%61pi/settings", "/api/%73ettings"])(
  "refuses changes from another site at %s",
  async (path) => {
    const change = (origin: string) =>
      statusAt("localhost:3000", path, {
        method: "PUT",
        origin,
      });

    expect((await change("http://evil.example")).status).toBe(403);
    expect((await change("http://localhost:3000")).status).toBe(200);
  },
);
