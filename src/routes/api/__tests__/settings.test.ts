import { APP_SETTINGS } from "#lib/common/constants";
import { gitServers } from "#lib/server/nodes/git/servers.ts";
import {
  loadSavedSettings,
  networkPolicy,
  settingsFile,
} from "#lib/server/security";
import {
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("$app/env/private", () => ({ APP_PASSWORD: "", MOCK_CLAUDE: true, NO_SCHEDULES: true }));

const { GET, PUT } = await import("../settings/+server");

const call = async (
  handler: unknown,
  changes?: Record<string, unknown>,
  host = "localhost:3000",
) => {
  const request = new Request(`http://${host}/api/settings`, {
    method: changes ? "PUT" : "GET",
    headers: { host, "content-type": "application/json" },
    ...(changes ? { body: JSON.stringify(changes) } : {}),
  });
  const response = await (handler as (event: unknown) => Promise<Response>)({
    request,
    getClientAddress: () => "127.0.0.1",
  });

  return { status: response.status, body: await response.json() };
};

beforeEach(() => APP_SETTINGS.forEach((name) => vi.stubEnv(name, "")));

afterEach(async () => {
  await call(PUT, Object.fromEntries(APP_SETTINGS.map((name) => [name, ""])));
  await rm(settingsFile(), { force: true });
  vi.unstubAllEnvs();
});

it("changes settings that work at once, and go back to none when they're empty", async () => {
  const { status, body } = await call(PUT, {
    HTTP_ALLOWED_HOSTS: " API.example.com\n\nother.example ",
    HTTP_BLOCK_PRIVATE: "1",
    GIT_SERVERS: "git.example.com gitlab\nphab.example.com phabricator",
  });

  expect(status).toBe(200);
  expect(body.settings.HTTP_ALLOWED_HOSTS).toEqual({
    value: "api.example.com,other.example",
    isFixed: false,
  });
  expect(networkPolicy()).toEqual({
    blockPrivate: true,
    allowedHosts: ["api.example.com", "other.example"],
  });
  expect(gitServers().map(({ host }) => host)).toEqual([
    "git.example.com",
    "phab.example.com",
    "github.com",
    "gitlab.com",
  ]);
  expect((await stat(settingsFile())).mode & 0o777).toBe(0o600);

  await call(PUT, {
    HTTP_ALLOWED_HOSTS: "",
    HTTP_BLOCK_PRIVATE: "",
  });
  expect(networkPolicy()).toEqual({
    blockPrivate: false,
    allowedHosts: [],
  });
  expect(Object.keys(JSON.parse(await readFile(settingsFile(), "utf8")))).toEqual(["GIT_SERVERS"]);
});

it("keeps what the environment sets", async () => {
  vi.stubEnv("HTTP_BLOCK_PRIVATE", "1");

  const { body } = await call(PUT, { HTTP_BLOCK_PRIVATE: "" });

  expect(body.settings.HTTP_BLOCK_PRIVATE).toEqual({
    value: "1",
    isFixed: true,
  });
  expect(networkPolicy().blockPrivate).toBe(true);
});

it("says what's wrong, and then changes nothing", async () => {
  const wrong = await call(PUT, {
    HTTP_BLOCK_PRIVATE: "1",
    GIT_SERVERS: "git.example.com bitbucket",
  });

  expect(wrong.status).toBe(400);
  expect(wrong.body.message).toContain('"git.example.com bitbucket"');
  expect((await call(PUT, { HTTP_ALLOWED_HOSTS: "https://example.com/path" })).body.message).toContain("isn't a host");
  expect(networkPolicy()).toEqual({
    blockPrivate: false,
    allowedHosts: [],
  });
});

it("refuses changes at another address without a password, and variables that aren't settings", async () => {
  const host = "rebound.example";

  expect((await call(PUT, { GIT_SERVERS: "" }, host)).status).toBe(403);
  expect((await call(GET, undefined, host)).body.canEdit).toBe(false);

  await call(PUT, { NODE_OPTIONS: "--bad" });
  await writeFile(
    settingsFile(),
    JSON.stringify({
      NODE_OPTIONS: "--bad",
      HTTP_ALLOWED_HOSTS: "kept.example",
    }),
  );
  loadSavedSettings();
  expect(process.env.NODE_OPTIONS ?? "").not.toBe("--bad");
  expect(networkPolicy().allowedHosts).toEqual(["kept.example"]);
});
