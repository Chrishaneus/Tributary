import {
  expect,
  it,
  vi,
} from "vitest";

vi.mock("$app/env/private", () => ({ APP_PASSWORD: "", MOCK_CLAUDE: true, NO_SCHEDULES: true }));

const routes: Record<string, () => Promise<unknown>> = {
  "PUT settings": async () => (await import("../settings/+server")).PUT,
  "PUT secrets": async () => (await import("../secrets/[variable]/+server")).PUT,
  "PUT providers": async () => (await import("../providers/+server")).PUT,
  "POST providers/test": async () => (await import("../providers/test/+server")).POST,
  "PUT repositories": async () => (await import("../repositories/+server")).PUT,
  "POST repositories/check": async () => (await import("../repositories/check/+server")).POST,
  "POST mcp-servers": async () => (await import("../mcp-servers/+server")).POST,
  "PUT mcp-servers": async () => (await import("../mcp-servers/[name]/+server")).PUT,
  "POST mcp-test": async () => (await import("../mcp-test/+server")).POST,
};

// A page on another site can send plain text without the browser asking this server first.
it.each(Object.keys(routes))("%s only takes JSON that says it's JSON", async (name) => {
  const handler = (await routes[name]()) as (event: unknown) => Promise<Response>;
  const request = new Request("http://localhost:3000/api", {
    method: name.split(" ")[0],
    headers: { host: "localhost:3000", "content-type": "text/plain" },
    body: "{}",
  });

  await expect(
    handler({
      request,
      getClientAddress: () => "127.0.0.1",
      params: { variable: "CONTENT_TYPE_TEST", name: "content-type-test" },
    }),
  ).rejects.toMatchObject({ status: 415 });
});
