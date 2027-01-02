import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: true, APP_PASSWORD: "" }));

vi.mock("$app/env/private", () => env);

const repositories = await import("../repositories/+server");
const check = await import("../repositories/check/+server");
const { newRepository, repositorySettings } = await import("#lib/testing/repositories.ts");

const call = async (
  handler: unknown,
  body?: unknown,
  host = "localhost:3000",
) => {
  const request = new Request(`http://${host}/api/repositories`, {
    method: body ? "POST" : "GET",
    headers: { host, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const response = await (handler as (event: unknown) => Promise<Response>)({
    request,
    getClientAddress: () => "127.0.0.1",
  });

  return { status: response.status, body: await response.json() };
};

let mine: string;

beforeEach(() => {
  mine = newRepository().folder;
});

describe("/api/repositories", () => {
  it("saves and lists the repositories", async () => {
    const shop = repositorySettings({ folder: mine });

    expect(await call(repositories.PUT, { repositories: [shop] })).toEqual({
      status: 200,
      body: { repositories: [shop] },
    });
    expect((await call(repositories.GET)).body).toMatchObject({
      canEdit: true,
      repositories: [shop],
    });
  });

  it("refuses changes and checks from an address that isn't this machine's, since commands run programs", async () => {
    const body = { repositories: [], repository: repositorySettings({ folder: mine }) };

    for (const handler of [repositories.PUT, check.POST]) {
      expect((await call(handler, body, "evil.example:3000")).status).toBe(403);
    }

    expect((await call(repositories.GET, undefined, "evil.example:3000")).body.canEdit).toBe(false);
  });

  it("explains a problem, and keeps what was saved", async () => {
    await call(repositories.PUT, { repositories: [repositorySettings({ folder: mine })] });
    const answer = await call(repositories.PUT, { repositories: [repositorySettings({ testCommands: ["a | b"] })] });

    expect(answer.status).toBe(400);
    expect((await call(repositories.GET)).body.repositories).toHaveLength(1);
  });
});

describe("/api/repositories/check", () => {
  it("says what it found, and suggests commands from the files", async () => {
    const { writeFile } = await import("node:fs/promises");

    await writeFile(`${mine}/package.json`, JSON.stringify({ scripts: { test: "vitest run" } }));
    await writeFile(`${mine}/pnpm-lock.yaml`, "");

    expect(
      (
        await call(check.POST, {
          repository: repositorySettings({
            name: "",
            folder: mine,
          }),
        })
      ).body,
    ).toEqual({
      message: "The remote answers. Its default branch is main.",
      suggested: {
        setupCommands: ["pnpm install --frozen-lockfile"],
        testCommands: ["pnpm test"],
        updateCommands: ["pnpm install --no-frozen-lockfile --ignore-scripts"],
      },
    });
  });

  it("says when there's nothing there", async () => {
    const answer = await call(check.POST, { repository: repositorySettings({ remote: "file:///nowhere/x.git" }) });

    expect(answer.status).toBe(502);
    expect(answer.body.message).toContain("git ls-remote failed");
  });
});
