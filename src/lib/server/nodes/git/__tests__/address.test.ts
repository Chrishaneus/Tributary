import { placeOf } from "#lib/server/nodes/git/address.ts";
import { runGit, type GitRequest } from "#lib/server/nodes/git/index.ts";
import { gitServers } from "#lib/server/nodes/git/servers.ts";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const SERVERS = `git.example.com gitlab WORK_TOKEN; http://phab.example.com:8080 phabricator;
  acme.ghe.com github SECRET_GHE https://api.acme.ghe.com/`;

beforeEach(() => vi.stubEnv("GIT_SERVERS", SERVERS));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GIT_SERVERS", () => {
  it("names servers, their tokens and APIs, before the public ones", () => {
    expect(gitServers()).toEqual([
      {
        host: "git.example.com",
        provider: "gitlab",
        tokenSecret: "WORK_TOKEN",
        api: "https://git.example.com/api/v4",
      },
      {
        host: "phab.example.com:8080",
        provider: "phabricator",
        tokenSecret: "PHABRICATOR_TOKEN",
        api: "http://phab.example.com:8080",
      },
      { host: "acme.ghe.com", provider: "github", tokenSecret: "GHE", api: "https://api.acme.ghe.com" },
      expect.objectContaining({ host: "github.com" }),
      expect.objectContaining({ host: "gitlab.com" }),
    ]);
  });

  it("says which entry is wrong", () => {
    vi.stubEnv("GIT_SERVERS", "git.example.com bitbucket");
    expect(() => gitServers()).toThrow('"git.example.com bitbucket"');
  });
});

describe("placeOf", () => {
  it.each([
    ["https://github.com/acme/shop", "github", "acme/shop", undefined, ""],
    ["https://github.com/acme/shop/issues?q=is%3Aopen", "github", "acme/shop", undefined, ""],
    ["https://github.com/acme/shop/issues/7#issuecomment-1", "github", "acme/shop", "issue", "7"],
    ["https://github.com/acme/shop/pull/8/files", "github", "acme/shop", "request", "8"],
    ["https://github.com/acme/shop/actions/runs/5/job/6?pr=1", "github", "acme/shop", "run", "5"],
    ["git@github.com:acme/shop.git", "github", "acme/shop", undefined, ""],
    ["https://git.example.com/a/b/shop/-/issues/7", "gitlab", "a/b/shop", "issue", "7"],
    ["https://git.example.com/a/shop/issues/7", "gitlab", "a/shop", "issue", "7"],
    ["https://git.example.com/a/issues/-/work_items/7", "gitlab", "a/issues", "issue", "7"],
    ["https://git.example.com/a/shop/-/merge_requests/8/diffs", "gitlab", "a/shop", "request", "8"],
    ["https://git.example.com/a/shop/-/pipelines/9", "gitlab", "a/shop", "run", "9"],
    ["https://git.example.com/a/shop/-/jobs/10", "gitlab", "a/shop", "job", "10"],
    ["ssh://git@git.example.com:2222/a/b/shop.git", "gitlab", "a/b/shop", undefined, ""],
    ["http://phab.example.com:8080/T12#34", "phabricator", "", "issue", "T12"],
    ["http://phab.example.com:8080/D34", "phabricator", "", "request", "D34"],
    ["http://phab.example.com:8080/", "phabricator", "", undefined, ""],
    ["http://phab.example.com:8080/source/shop/", "phabricator", "shop", undefined, ""],
    ["ssh://vcs@phab.example.com/diffusion/SHOP/shop.git", "phabricator", "SHOP", undefined, ""],
    // Without a server, the first one in the list.
    ["acme/shop", "gitlab", "acme/shop", undefined, ""],
  ])("reads %s", (address, provider, repo, kind, number) => {
    const place = placeOf(address);

    expect({
      ...place,
      provider: place.server.provider,
    }).toMatchObject({
      provider,
      repo,
      number,
    });
    expect(place.kind).toBe(kind);
  });

  it("puts owner/name on github.com when no server is listed", () => {
    vi.stubEnv("GIT_SERVERS", "");
    expect(placeOf("acme/shop").server.host).toBe("github.com");
  });

  it.each([
    "https://evil.example/acme/shop/issues/7",
    "https://github.com.evil.example/acme/shop/issues/7",
    "https://github.com@evil.example/acme/shop/issues/7",
    "https://github.com:8443/acme/shop/issues/7",
    "git@evil.example:acme/shop.git",
  ])("refuses a server that isn't listed: %s", (address) => {
    expect(() => placeOf(address)).toThrow("isn't a Git server this app knows");
  });

  it.each(["", "shop", "acme/../shop", "https://github.com/acme", "https://github.com/acme/%2e%2e%2fshop"])(
    'refuses "%s", which names no repository',
    (address) => expect(() => placeOf(address)).toThrow("isn't an address"),
  );
});

describe("a Git node that goes by the address", () => {
  const request = (patch: Partial<GitRequest>): GitRequest => ({
    provider: "auto",
    action: "get-issue",
    baseUrl: "https://elsewhere.example",
    repo: "",
    path: "",
    ref: "",
    number: "",
    title: "",
    body: "",
    sourceBranch: "",
    targetBranch: "",
    diff: "",
    testPlan: "",
    since: "",
    draft: false,
    state: "",
    mergeMethod: "merge",
    tokenSecret: "OTHER_TOKEN",
    ...patch,
  });
  const send = (patch: Partial<GitRequest>) =>
    runGit(request(patch), new AbortController().signal, {
      blockPrivate: false,
      allowedHosts: [],
    });
  const replyWith = (...replies: (string | object)[]) =>
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      const reply = replies.shift() ?? {};
      return new Response(typeof reply === "string" ? reply : JSON.stringify(reply));
    });

  it("calls that server with its own token, whatever else the settings say", async () => {
    vi.stubEnv("SECRET_WORK_TOKEN", "work-token-value");
    vi.stubEnv("SECRET_OTHER_TOKEN", "other-token-value");

    const api = replyWith({ id: 1 });

    await send({
      action: "comment",
      repo: "https://git.example.com/a/shop/-/merge_requests/8",
      body: "Hi",
    });

    const [url, init] = api.mock.calls[0];

    // A comment goes to what the address is about.
    expect(String(url)).toBe("https://git.example.com/api/v4/projects/a%2Fshop/merge_requests/8/notes");
    expect(init!.headers).toMatchObject({ "PRIVATE-TOKEN": "work-token-value" });
    expect(JSON.stringify(init)).not.toContain("other-token-value");
  });

  it("sends nothing when the address is of something else or of an unknown server", async () => {
    const api = replyWith();

    await expect(send({ repo: "https://github.com/acme/shop/pull/8" })).rejects.toThrow(
      "isn't the address of an issue",
    );
    await expect(send({ repo: "https://evil.example/acme/shop/issues/8" })).rejects.toThrow("isn't a Git server");
    expect(api).not.toHaveBeenCalled();
  });

  it("lists GitLab merge requests by the day they were merged, not last changed", async () => {
    const api = replyWith([
      { iid: 1, title: "Old", merged_at: "2026-12-01T10:00:00Z" },
      { iid: 2, title: "That day", merged_at: "2027-01-01T10:00:00Z" },
      { iid: 3, title: "New", merged_at: "2027-01-02T10:00:00Z", description: null, labels: ["fix"] },
    ]);
    const { text } = await send({
      action: "list-merged",
      repo: "a/shop",
      since: "2027-01-01",
    });

    expect(JSON.parse(text)).toEqual([{ number: 3, title: "New", labels: ["fix"], body: "" }]);
    expect(String(api.mock.calls[0][0])).toContain("state=merged&updated_after=2027-01-01T00:00:00Z");
    await expect(
      send({
        action: "list-merged",
        repo: "a/shop",
        since: "last week",
      }),
    ).rejects.toThrow("isn't a day");
  });

  it("takes the source branch of a merge request's pipeline, and tells when that's in a fork", async () => {
    replyWith(
      {
        id: 9,
        status: "failed",
        ref: "refs/merge-requests/8/head",
        web_url: "https://git.example.com/a/shop/-/pipelines/9",
      },
      [],
      {
        source_branch: "fix",
        source_project_id: 2,
        target_project_id: 1,
      },
    );

    const { text } = await send({
      action: "get-run",
      repo: "https://git.example.com/a/shop/-/pipelines/9",
    });

    expect(JSON.parse(text)).toMatchObject({
      status: "failure",
      branch: "fix",
      fork: "project 2",
      repository: "https://git.example.com/a/shop",
    });
  });

  it("keeps the end of a long log", async () => {
    replyWith(
      {
        id: 5,
        conclusion: "failure",
        head_branch: "main",
        repository: { full_name: "a/b", html_url: "u" },
      },
      { jobs: [{ id: 6, name: "test", conclusion: "failure" }] },
      `${"2027-01-01T10:00:00.1234567Z fine\n".repeat(50_000)}2027-01-01T10:00:00.1234567Z boom`,
    );

    const { text } = await send({
      action: "get-run",
      repo: "https://github.com/a/b/actions/runs/5",
    });
    const [{ log }] = (JSON.parse(text) as { failed: { log: string }[] }).failed;

    expect(log.length).toBeGreaterThan(30_000);
    expect(log.length).toBeLessThanOrEqual(40_000);
    expect(log.endsWith("fine\nboom")).toBe(true);
  });

  it("finds a Phabricator repository by its short name, and has no releases there", async () => {
    vi.stubEnv("SECRET_PHABRICATOR_TOKEN", "phabricator-token");

    const api = replyWith({ result: { data: [{ phid: "PHID-REPO-1" }] } }, { result: { data: [] } });

    await send({
      action: "list-merged",
      repo: "http://phab.example.com:8080/source/shop/",
      since: "2027-01-01",
    });
    expect(String(api.mock.calls[1][1]!.body)).toContain("PHID-REPO-1");
    await expect(
      send({
        action: "create-release",
        repo: "http://phab.example.com:8080/source/shop/",
        ref: "v1",
      }),
    ).rejects.toThrow("has no releases");
  });
});
