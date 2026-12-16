import { afterEach, describe, expect, it, vi } from "vitest";
import { runGit, type GitRequest } from "#lib/server/nodes/git/index.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => new AbortController().signal;

const request = (patch: Partial<GitRequest>): GitRequest => ({
  provider: "github",
  action: "list-issues",
  baseUrl: "",
  repo: "octo/repo",
  path: "",
  ref: "",
  number: "",
  title: "",
  body: "",
  tokenSecret: "",
  ...patch,
});

/** Answers each call in turn and records what was sent. */
function fakeApi(...replies: (string | object)[]) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    const reply = replies.shift() ?? "{}";
    return new Response(typeof reply === "string" ? reply : JSON.stringify(reply));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.SECRET_GH;
});

describe("Git node on GitHub", () => {
  it("reads a file as raw text from a branch", async () => {
    const api = fakeApi("# Hello");
    const result = await runGit(request({ action: "get-file", path: "docs/read me.md", ref: "dev" }), signal(), open);
    expect(String(api.mock.calls[0][0])).toBe(
      "https://api.github.com/repos/octo/repo/contents/docs/read%20me.md?ref=dev",
    );
    expect((api.mock.calls[0][1]!.headers as Record<string, string>).Accept).toBe("application/vnd.github.raw+json");
    expect(result.text).toBe("# Hello");
  });

  it("lists open issues in a compact form", async () => {
    fakeApi([
      { number: 7, title: "Bug", html_url: "u", user: { login: "ann" }, labels: [{ name: "bug" }], extra: "x" },
    ]);
    const result = await runGit(request({}), signal(), open);
    expect(JSON.parse(result.text)).toEqual([
      { number: 7, title: "Bug", url: "u", author: "ann", labels: ["bug"], pullRequest: false },
    ]);
  });

  it("gets a pull request with its diff", async () => {
    const api = fakeApi(
      { number: 3, title: "Fix", body: "b", user: { login: "bo" }, html_url: "u", state: "open" },
      "diff --git a b",
    );
    const result = await runGit(request({ action: "get-pr", number: "3" }), signal(), open);
    expect((api.mock.calls[1][1]!.headers as Record<string, string>).Accept).toBe("application/vnd.github.diff");
    expect(JSON.parse(result.text)).toMatchObject({ number: 3, title: "Fix", diff: "diff --git a b" });
  });

  it("creates an issue with the token from its secret", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({ number: 9, html_url: "u9" });
    const result = await runGit(
      request({ action: "create-issue", title: "T", body: "B", tokenSecret: "GH" }),
      signal(),
      open,
    );
    const init = api.mock.calls[0][1]!;
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ title: "T", body: "B" });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ghp_test");
    expect(JSON.parse(result.text)).toEqual({ number: 9, url: "u9" });
  });

  it("reads without a token when the secret isn't set, but won't write without one", async () => {
    const api = fakeApi([]);
    await runGit(request({ tokenSecret: "GH" }), signal(), open);
    expect(api.mock.calls[0][1]!.headers).not.toHaveProperty("Authorization");
    await expect(
      runGit(request({ action: "comment", number: "1", body: "hi", tokenSecret: "GH" }), signal(), open),
    ).rejects.toThrow(/SECRET_GH/);
  });

  it("explains common errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Not Found", { status: 404 }));
    await expect(runGit(request({}), signal(), open)).rejects.toThrow(/GitHub answered 404\. Check the repository/);
  });

  it("checks numbers and required fields", async () => {
    await expect(runGit(request({ action: "get-pr", number: "abc" }), signal(), open)).rejects.toThrow(
      /isn't an issue/,
    );
    await expect(runGit(request({ repo: " " }), signal(), open)).rejects.toThrow(/owner\/name/);
  });
});

describe("Git node on GitLab", () => {
  it("uses project paths, PRIVATE-TOKEN and a self-hosted URL", async () => {
    process.env.SECRET_GH = "glpat";
    const api = fakeApi([{ iid: 4, title: "T", web_url: "u", author: { username: "cy" }, labels: ["x"] }]);
    const result = await runGit(
      request({
        provider: "gitlab",
        repo: "group/sub/proj",
        baseUrl: "https://git.example.com/api/v4/",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );
    expect(String(api.mock.calls[0][0])).toBe(
      "https://git.example.com/api/v4/projects/group%2Fsub%2Fproj/issues?state=opened&per_page=30",
    );
    expect((api.mock.calls[0][1]!.headers as Record<string, string>)["PRIVATE-TOKEN"]).toBe("glpat");
    expect(JSON.parse(result.text)).toEqual([{ number: 4, title: "T", url: "u", author: "cy", labels: ["x"] }]);
  });

  it("gets a merge request with its changes as a diff", async () => {
    fakeApi({ iid: 2, title: "MR", changes: [{ new_path: "a.ts", diff: "@@ -1 +1 @@" }] });
    const result = await runGit(request({ provider: "gitlab", action: "get-pr", number: "2" }), signal(), open);
    expect(JSON.parse(result.text).diff).toBe("--- a.ts\n@@ -1 +1 @@");
  });

  it("follows the network rules", async () => {
    await expect(runGit(request({ baseUrl: "http://169.254.169.254/api" }), signal(), open)).rejects.toThrow(
      /link-local/,
    );
  });
});
