import { runGit, type GitRequest } from "#lib/server/nodes/git/index.ts";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
  sourceBranch: "",
  targetBranch: "",
  diff: "",
  testPlan: "",
  since: "",
  draft: false,
  state: "",
  mergeMethod: "merge",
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

/** The JSON body of the n-th call. */
const sentBody = (
  api: ReturnType<typeof fakeApi>,
  index: number,
) => JSON.parse(api.mock.calls[index][1]!.body as string);
const sent = (
  api: ReturnType<typeof fakeApi>,
  index: number,
) => `${api.mock.calls[index][1]!.method} ${String(api.mock.calls[index][0])}`;

describe("Git node on GitHub", () => {
  it("reads a file as raw text from a branch", async () => {
    const api = fakeApi("# Hello");
    const result = await runGit(
      request({
        action: "get-file",
        path: "docs/read me.md",
        ref: "dev",
      }),
      signal(),
      open,
    );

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
      {
        number: 3,
        title: "Fix",
        body: "b",
        user: { login: "bo" },
        html_url: "u",
        state: "open",
      },
      "diff --git a b",
    );

    const result = await runGit(
      request({
        action: "get-pr",
        number: "3",
      }),
      signal(),
      open,
    );

    expect((api.mock.calls[1][1]!.headers as Record<string, string>).Accept).toBe("application/vnd.github.diff");
    expect(JSON.parse(result.text)).toMatchObject({
      number: 3,
      title: "Fix",
      diff: "diff --git a b",
    });
  });

  it("creates an issue with the token from its secret", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({
      number: 9,
      html_url: "u9",
    });
    const result = await runGit(
      request({
        action: "create-issue",
        title: "T",
        body: "B",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    const init = api.mock.calls[0][1]!;

    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      title: "T",
      body: "B",
    });
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer ghp_test");
    expect(JSON.parse(result.text)).toEqual({
      number: 9,
      url: "u9",
    });
  });

  it("reads without a token when the secret isn't set, but won't write without one", async () => {
    const api = fakeApi([]);

    await runGit(request({ tokenSecret: "GH" }), signal(), open);
    expect(api.mock.calls[0][1]!.headers).not.toHaveProperty("Authorization");
    await expect(
      runGit(
        request({
          action: "comment",
          number: "1",
          body: "hi",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/SECRET_GH/);
  });

  it("opens a pull request into the default branch when no target is given", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi(
      { default_branch: "trunk" },
      {
        number: 12,
        title: "Fix",
        html_url: "u12",
        state: "open",
        draft: true,
        head: { ref: "fix" },
        base: { ref: "trunk" },
      },
    );

    const result = await runGit(
      request({
        action: "create-pr",
        sourceBranch: "fix",
        title: "Fix",
        body: "Why",
        draft: true,
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("GET https://api.github.com/repos/octo/repo");
    expect(sent(api, 1)).toBe("POST https://api.github.com/repos/octo/repo/pulls");
    expect(sentBody(api, 1)).toEqual({
      title: "Fix",
      head: "fix",
      base: "trunk",
      body: "Why",
      draft: true,
    });
    expect(JSON.parse(result.text)).toEqual({
      number: 12,
      title: "Fix",
      url: "u12",
      state: "open",
      draft: true,
      sourceBranch: "fix",
      targetBranch: "trunk",
    });
  });

  it("opens a pull request into the given branch with one call", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({ number: 1 });

    await runGit(
      request({
        action: "create-pr",
        sourceBranch: "fix",
        targetBranch: "dev",
        title: "T",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );
    expect(api).toHaveBeenCalledTimes(1);
    expect(sentBody(api, 0)).toMatchObject({
      head: "fix",
      base: "dev",
      draft: false,
    });
  });

  it("updates only what was filled in on a pull request", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({
      number: 5,
      state: "closed",
    });
    const result = await runGit(
      request({
        action: "update-pr",
        number: "5",
        title: " New title ",
        state: "close",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("PATCH https://api.github.com/repos/octo/repo/pulls/5");
    expect(sentBody(api, 0)).toEqual({
      title: "New title",
      state: "closed",
    });
    expect(JSON.parse(result.text)).toMatchObject({
      number: 5,
      state: "closed",
    });
  });

  it("refuses an update that changes nothing, and pull request actions without a token", async () => {
    process.env.SECRET_GH = "ghp_test";
    await expect(
      runGit(
        request({
          action: "update-pr",
          number: "5",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/at least one change/);
    await expect(
      runGit(
        request({
          action: "create-pr",
          sourceBranch: "a",
          title: "T",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/needs a token/);
  });

  it("comments on a pull request through its issue comments", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({ html_url: "c1" });
    const result = await runGit(
      request({
        action: "comment-pr",
        number: "5",
        body: "Looks good",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("POST https://api.github.com/repos/octo/repo/issues/5/comments");
    expect(sentBody(api, 0)).toEqual({ body: "Looks good" });
    expect(JSON.parse(result.text)).toEqual({ url: "c1" });
  });

  it("merges a pull request with the chosen method and commit title", async () => {
    process.env.SECRET_GH = "ghp_test";
    const api = fakeApi({
      sha: "abc123",
      merged: true,
      message: "Pull Request successfully merged",
    });
    const result = await runGit(
      request({
        action: "merge-pr",
        number: "5",
        mergeMethod: "squash",
        title: " Fix it ",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("PUT https://api.github.com/repos/octo/repo/pulls/5/merge");
    expect(sentBody(api, 0)).toEqual({
      merge_method: "squash",
      commit_title: "Fix it",
    });
    expect(JSON.parse(result.text)).toEqual({
      number: 5,
      merged: true,
      sha: "abc123",
      message: "Pull Request successfully merged",
    });

    await runGit(
      request({
        action: "merge-pr",
        number: "6",
        mergeMethod: "rebase",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );
    expect(sentBody(api, 1)).toEqual({ merge_method: "rebase" });
    await expect(
      runGit(
        request({
          action: "merge-pr",
          number: "6",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/needs a token/);
  });

  it("explains a pull request that can't be merged", async () => {
    process.env.SECRET_GH = "ghp_test";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response('{"message":"Pull Request is not mergeable"}', { status: 405 }),
    );
    await expect(
      runGit(
        request({
          action: "merge-pr",
          number: "5",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/GitHub answered 405\. It can't be merged as it is.*not mergeable/);
  });

  it("explains common errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Not Found", { status: 404 }));
    await expect(runGit(request({}), signal(), open)).rejects.toThrow(/GitHub answered 404\. Check the repository/);
  });

  it("checks numbers and required fields", async () => {
    await expect(
      runGit(
        request({
          action: "get-pr",
          number: "abc",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/isn't an issue/);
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
    fakeApi({
      iid: 2,
      title: "MR",
      changes: [{ new_path: "a.ts", diff: "@@ -1 +1 @@" }],
    });
    const result = await runGit(
      request({
        provider: "gitlab",
        action: "get-pr",
        number: "2",
      }),
      signal(),
      open,
    );

    expect(JSON.parse(result.text).diff).toBe("--- a.ts\n@@ -1 +1 @@");
  });

  it("waits for a new merge request's diff to be ready", async () => {
    vi.useFakeTimers();
    try {
      const api = fakeApi(
        {
          iid: 2,
          prepared_at: null,
          changes: [],
        },
        {
          iid: 2,
          prepared_at: null,
          changes: [],
        },
        {
          iid: 2,
          prepared_at: "2026-12-22T02:23:11Z",
          changes: [{ new_path: "a.ts", diff: "+x" }],
        },
      );

      const result = runGit(
        request({
          provider: "gitlab",
          action: "get-pr",
          number: "2",
        }),
        signal(),
        open,
      );

      await vi.advanceTimersByTimeAsync(2000);
      expect(JSON.parse((await result).text).diff).toBe("--- a.ts\n+x");
      expect(api).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a draft merge request and updates one", async () => {
    process.env.SECRET_GH = "glpat";
    const api = fakeApi(
      { default_branch: "main" },
      {
        iid: 8,
        title: "Draft: Fix",
        web_url: "u8",
        state: "opened",
        draft: true,
        source_branch: "fix",
        target_branch: "main",
      },
      {
        iid: 8,
        state: "closed",
        target_branch: "release",
      },
    );

    const created = await runGit(
      request({
        provider: "gitlab",
        action: "create-pr",
        sourceBranch: "fix",
        title: "Fix",
        draft: true,
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("GET https://gitlab.com/api/v4/projects/octo%2Frepo");
    expect(sentBody(api, 1)).toEqual({
      source_branch: "fix",
      target_branch: "main",
      title: "Draft: Fix",
      description: "",
    });
    expect(JSON.parse(created.text)).toEqual({
      number: 8,
      title: "Draft: Fix",
      url: "u8",
      state: "opened",
      draft: true,
      sourceBranch: "fix",
      targetBranch: "main",
    });

    await runGit(
      request({
        provider: "gitlab",
        action: "update-pr",
        number: "8",
        targetBranch: "release",
        state: "close",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 2)).toBe("PUT https://gitlab.com/api/v4/projects/octo%2Frepo/merge_requests/8");
    expect(sentBody(api, 2)).toEqual({
      target_branch: "release",
      state_event: "close",
    });
  });

  it("comments on a merge request through its own notes, apart from issues", async () => {
    process.env.SECRET_GH = "glpat";
    const api = fakeApi({ id: 31 }, { id: 32 });
    const mergeRequest = await runGit(
      request({
        provider: "gitlab",
        action: "comment-pr",
        number: "8",
        body: "Looks good",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("POST https://gitlab.com/api/v4/projects/octo%2Frepo/merge_requests/8/notes");
    expect(sentBody(api, 0)).toEqual({ body: "Looks good" });
    expect(JSON.parse(mergeRequest.text)).toEqual({ id: 31 });
    await runGit(
      request({
        provider: "gitlab",
        action: "comment",
        number: "8",
        body: "On the issue",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );
    expect(sent(api, 1)).toBe("POST https://gitlab.com/api/v4/projects/octo%2Frepo/issues/8/notes");
  });

  it("merges a merge request, squashed or not, and can't rebase", async () => {
    process.env.SECRET_GH = "glpat";
    const api = fakeApi(
      {
        iid: 8,
        detailed_merge_status: "mergeable",
      },
      {
        iid: 8,
        title: "Fix",
        web_url: "u8",
        state: "merged",
        source_branch: "fix",
        target_branch: "main",
        merge_commit_sha: null,
        squash_commit_sha: "def456",
      },
      {
        iid: 9,
        merge_status: "can_be_merged",
      },
      {
        iid: 9,
        state: "merged",
        merge_commit_sha: "aaa111",
      },
    );

    const squashed = await runGit(
      request({
        provider: "gitlab",
        action: "merge-pr",
        number: "8",
        mergeMethod: "squash",
        title: "Fix",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );

    expect(sent(api, 0)).toBe("GET https://gitlab.com/api/v4/projects/octo%2Frepo/merge_requests/8");
    expect(sent(api, 1)).toBe("PUT https://gitlab.com/api/v4/projects/octo%2Frepo/merge_requests/8/merge");
    expect(sentBody(api, 1)).toEqual({
      squash: true,
      squash_commit_message: "Fix",
    });
    expect(JSON.parse(squashed.text)).toMatchObject({
      number: 8,
      merged: true,
      sha: "def456",
      targetBranch: "main",
    });

    await runGit(
      request({
        provider: "gitlab",
        action: "merge-pr",
        number: "9",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    );
    expect(sentBody(api, 3)).toEqual({ squash: false });

    await expect(
      runGit(
        request({
          provider: "gitlab",
          action: "merge-pr",
          number: "9",
          mergeMethod: "rebase",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/GitLab can't rebase while merging/);
    expect(api).toHaveBeenCalledTimes(4);
  });

  it("waits until GitLab knows a merge request can be merged", async () => {
    process.env.SECRET_GH = "glpat";
    vi.useFakeTimers();

    try {
      const api = fakeApi(
        {
          iid: 8,
          detailed_merge_status: "checking",
        },
        {
          iid: 8,
          detailed_merge_status: "unchecked",
        },
        {
          iid: 8,
          detailed_merge_status: "mergeable",
        },
        {
          iid: 8,
          state: "merged",
          merge_commit_sha: "abc",
        },
      );

      const merged = runGit(
        request({
          provider: "gitlab",
          action: "merge-pr",
          number: "8",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      );

      await vi.advanceTimersByTimeAsync(2000);
      expect(JSON.parse((await merged).text)).toMatchObject({
        merged: true,
        sha: "abc",
      });
      expect(sent(api, 3)).toBe("PUT https://gitlab.com/api/v4/projects/octo%2Frepo/merge_requests/8/merge");
    } finally {
      vi.useRealTimers();
    }
  });

  it("explains a merge GitLab refuses", async () => {
    process.env.SECRET_GH = "glpat";
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        Response.json({
          iid: 8,
          detailed_merge_status: "conflict",
        }),
      )
      .mockResolvedValueOnce(new Response('{"message":"Branch cannot be merged"}', { status: 422 }));
    await expect(
      runGit(
        request({
          provider: "gitlab",
          action: "merge-pr",
          number: "8",
          tokenSecret: "GH",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/GitLab answered 422\. It can't be merged as it is/);
  });

  it("follows the network rules", async () => {
    await expect(runGit(request({ baseUrl: "http://169.254.169.254/api" }), signal(), open)).rejects.toThrow(
      /link-local/,
    );
  });
});

describe("Git node on Phabricator", () => {
  const phabricator = (patch: Partial<GitRequest>) =>
    request({
      provider: "phabricator",
      baseUrl: "https://phab.example.com/api/",
      repo: "",
      tokenSecret: "GH",
      ...patch,
    });

  /** The method and parameters of the n-th Conduit call. */
  const conduitCall = (
    api: ReturnType<typeof fakeApi>,
    index: number,
  ) => {
    const form = new URLSearchParams(api.mock.calls[index][1]!.body as string);
    return {
      url: String(api.mock.calls[index][0]),
      params: JSON.parse(form.get("params")!),
      output: form.get("output"),
    };
  };

  const ok = (result: unknown) => ({ result, error_code: null, error_info: null });

  it("lists open tasks, with the token inside the parameters", async () => {
    process.env.SECRET_GH = "api-token";
    const api = fakeApi(ok({ data: [{ id: 12, fields: { title: "Crash", status: { value: "open" } } }] }));
    const result = await runGit(phabricator({}), signal(), open);
    const call = conduitCall(api, 0);

    expect(call.url).toBe("https://phab.example.com/api/maniphest.search");
    expect(call.output).toBe("json");
    expect(call.params).toEqual({
      queryKey: "open",
      order: "newest",
      limit: 30,
      __conduit__: { token: "api-token" },
    });
    expect(api.mock.calls[0][1]!.headers).not.toHaveProperty("Authorization");
    expect(JSON.parse(result.text)).toEqual([
      { number: "T12", title: "Crash", url: "https://phab.example.com/T12", labels: [], status: "open" },
    ]);
  });

  it("gets a revision with its latest diff", async () => {
    process.env.SECRET_GH = "api-token";
    const api = fakeApi(
      ok({
        data: [
          {
            id: 34,
            fields: { title: "Fix", summary: "Why", diffPHID: "PHID-DIFF-1", status: { value: "needs-review" } },
          },
        ],
      }),
      ok({ data: [{ id: 99 }] }),
      ok("diff --git a b"),
    );

    const result = await runGit(
      phabricator({
        action: "get-pr",
        number: "D34",
      }),
      signal(),
      open,
    );

    expect(conduitCall(api, 0).params.constraints).toEqual({ ids: [34] });
    expect(conduitCall(api, 1).params.constraints).toEqual({ phids: ["PHID-DIFF-1"] });
    expect(conduitCall(api, 2)).toMatchObject({ url: "https://phab.example.com/api/differential.getrawdiff" });
    expect(conduitCall(api, 2).params.diffID).toBe(99);
    expect(JSON.parse(result.text)).toEqual({
      number: "D34",
      title: "Fix",
      body: "Why",
      url: "https://phab.example.com/D34",
      state: "needs-review",
      diff: "diff --git a b",
    });
  });

  it("comments on a task or a revision, and abandons or retitles a revision", async () => {
    process.env.SECRET_GH = "api-token";
    const api = fakeApi(ok({}), ok({}), ok({}));

    await runGit(
      phabricator({
        action: "comment",
        number: "t7",
        body: "hi",
      }),
      signal(),
      open,
    );
    await runGit(
      phabricator({
        action: "comment",
        number: "D8",
        body: "hi",
      }),
      signal(),
      open,
    );
    await runGit(
      phabricator({
        action: "update-pr",
        number: "8",
        title: "New",
        state: "close",
      }),
      signal(),
      open,
    );
    expect(conduitCall(api, 0).url).toMatch(/maniphest\.edit$/);
    expect(conduitCall(api, 0).params).toMatchObject({
      objectIdentifier: "T7",
      transactions: [{ type: "comment", value: "hi" }],
    });
    expect(conduitCall(api, 1).url).toMatch(/differential\.revision\.edit$/);
    expect(conduitCall(api, 2).params).toMatchObject({
      objectIdentifier: "D8",
      transactions: [
        { type: "title", value: "New" },
        { type: "abandon", value: true },
      ],
    });
  });

  it("creates a revision from a raw diff", async () => {
    process.env.SECRET_GH = "api-token";
    const api = fakeApi(
      ok({
        id: 77,
        phid: "PHID-DIFF-7",
      }),
      ok({ object: { id: 40, phid: "PHID-DREV-1" } }),
    );
    const result = await runGit(
      phabricator({
        action: "create-pr",
        diff: "diff --git a b",
        title: "Fix",
        body: "Why",
        testPlan: "Ran the tests",
        repo: "PHID-REPO-1",
      }),
      signal(),
      open,
    );

    expect(conduitCall(api, 0).url).toMatch(/differential\.createrawdiff$/);
    expect(conduitCall(api, 0).params).toMatchObject({
      diff: "diff --git a b",
      repositoryPHID: "PHID-REPO-1",
    });
    expect(conduitCall(api, 1).url).toMatch(/differential\.revision\.edit$/);
    expect(conduitCall(api, 1).params).not.toHaveProperty("objectIdentifier");
    expect(conduitCall(api, 1).params.transactions).toEqual([
      { type: "update", value: "PHID-DIFF-7" },
      { type: "title", value: "Fix" },
      { type: "summary", value: "Why" },
      { type: "testPlan", value: "Ran the tests" },
      { type: "repositoryPHID", value: "PHID-REPO-1" },
    ]);
    expect(JSON.parse(result.text)).toEqual({
      number: "D40",
      url: "https://phab.example.com/D40",
      diff: 77,
    });
  });

  it("creates a task", async () => {
    process.env.SECRET_GH = "api-token";
    const api = fakeApi(ok({ object: { id: 51, phid: "PHID-TASK-1" } }));
    const result = await runGit(
      phabricator({
        action: "create-issue",
        title: "Bug",
        body: "Steps",
      }),
      signal(),
      open,
    );

    expect(conduitCall(api, 0).params.transactions).toEqual([
      { type: "title", value: "Bug" },
      { type: "description", value: "Steps" },
    ]);
    expect(JSON.parse(result.text)).toEqual({
      number: "T51",
      url: "https://phab.example.com/T51",
    });
  });

  it("reports Conduit errors, which come back with status 200", async () => {
    process.env.SECRET_GH = "api-token";
    fakeApi({
      result: null,
      error_code: "ERR-INVALID-AUTH",
      error_info: "API token is invalid.",
    });
    await expect(runGit(phabricator({}), signal(), open)).rejects.toThrow(
      "Phabricator answered ERR-INVALID-AUTH: API token is invalid. Check the API token.",
    );
  });

  it("never repeats the token from an error that quotes it", async () => {
    process.env.SECRET_GH = "api-secretvalue";
    fakeApi({
      result: null,
      error_code: "ERR-INVALID-AUTH",
      error_info: 'API token "api-secretvalue" is not valid.',
    });

    const error = await runGit(phabricator({}), signal(), open).catch((error: Error) => error.message);

    expect(error).toBe(
      'Phabricator answered ERR-INVALID-AUTH: API token "[the token]" is not valid. Check the API token.',
    );

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("bad credentials api-secretvalue", { status: 401 }));

    const http = await runGit(phabricator({}), signal(), open).catch((error: Error) => error.message);

    expect(http).not.toContain("api-secretvalue");
  });

  it("needs a server, a token and fitting actions", async () => {
    await expect(runGit(phabricator({ baseUrl: "" }), signal(), open)).rejects.toThrow(/server's address/);
    await expect(runGit(phabricator({ tokenSecret: "" }), signal(), open)).rejects.toThrow(/needs a token/);
    process.env.SECRET_GH = "api-token";
    await expect(
      runGit(
        phabricator({
          action: "create-pr",
          title: "T",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/Enter the diff/);
    await expect(
      runGit(
        phabricator({
          action: "comment",
          number: "12",
          body: "x",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/T12 for a task/);
    await expect(
      runGit(
        phabricator({
          action: "get-pr",
          number: "T3",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/isn't a revision/);
    await expect(
      runGit(
        phabricator({
          action: "merge-pr",
          number: "D3",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/arc land/);
    await expect(
      runGit(
        phabricator({
          action: "comment-pr",
          number: "D3",
          body: "x",
        }),
        signal(),
        open,
      ),
    ).rejects.toThrow(/Comment on a task or revision/);
  });
});

describe("Get an issue", () => {
  /** An event in a GitHub issue's history: a pull request mentions it. */
  const mention = ({
    number,
    ...rest
  }: { number: number } & Record<string, unknown>) => ({
    event: "cross-referenced",
    source: { issue: { number, title: "Fix it", html_url: `p${number}`, pull_request: { merged_at: null }, ...rest } },
  });

  const issue = (
    provider: GitRequest["provider"],
    number: string,
  ) =>
    runGit(
      request({
        provider,
        action: "get-issue",
        number,
        baseUrl: provider === "phabricator" ? "https://phab.example.com" : "",
        tokenSecret: "GH",
      }),
      signal(),
      open,
    ).then((result) => JSON.parse(result.text));

  it("reads its text, labels and comments on GitHub", async () => {
    const about = { number: 7, title: "Bug", html_url: "u", user: { login: "ann" }, state: "open" };
    const api = fakeApi(
      {
        ...about,
        body: "It fails.",
        labels: [{ name: "bug" }],
      },
      [{ user: { login: "bo" }, body: "Here too." }],
      [
        { event: "labeled" },
        {
          event: "cross-referenced",
          source: { issue: { number: 3, title: "An issue", html_url: "i3", state: "open" } },
        },
        mention({
          number: 8,
          state: "open",
          draft: true,
        }),
        mention({
          number: 9,
          state: "closed",
          pull_request: { merged_at: "2027-01-01T10:00:00Z" },
        }),
        mention({
          number: 10,
          state: "closed",
        }),
        mention({
          number: 10,
          state: "closed",
        }),
      ],
    );

    expect(await issue("github", "7")).toEqual({
      number: 7,
      title: "Bug",
      body: "It fails.",
      author: "ann",
      url: "u",
      state: "open",
      labels: ["bug"],
      comments: [{ author: "bo", body: "Here too." }],
      pullRequests: [
        { number: 8, title: "Fix it", url: "p8", state: "open", draft: true },
        { number: 9, title: "Fix it", url: "p9", state: "merged", draft: false },
        { number: 10, title: "Fix it", url: "p10", state: "closed", draft: false },
      ],
    });
    expect(sent(api, 1)).toBe("GET https://api.github.com/repos/octo/repo/issues/7/comments?per_page=100");
    expect(sent(api, 2)).toBe("GET https://api.github.com/repos/octo/repo/issues/7/timeline?per_page=100&page=1");
  });

  it("finds a pull request at the end of a long history", async () => {
    const api = fakeApi({ number: 7 }, [], Array(100).fill({ event: "labeled" }), [
      mention({
        number: 8,
        state: "open",
      }),
    ]);

    expect((await issue("github", "7")).pullRequests).toMatchObject([{ number: 8 }]);
    expect(sent(api, 3)).toContain("&page=2");
  });

  it("still reads the issue when the server doesn't tell its pull requests", async () => {
    fakeApi(
      {
        number: 7,
        title: "Bug",
      },
      [],
      { message: "Not Found" },
    );

    expect(await issue("github", "7")).toMatchObject({
      title: "Bug",
      pullRequests: null,
    });
  });

  it("leaves out GitLab's own notes", async () => {
    fakeApi(
      {
        iid: 7,
        title: "Bug",
        description: "It fails.",
        labels: ["bug"],
      },
      [
        { system: true, body: "added ~bug label" },
        { system: false, author: { username: "bo" }, body: "Here too." },
      ],
      [
        { iid: 8, title: "Fix it", web_url: "m8", state: "opened", draft: true },
        { iid: 9, title: "Fix it", web_url: "m9", state: "merged" },
      ],
    );

    expect(await issue("gitlab", "7")).toMatchObject({
      number: 7,
      body: "It fails.",
      comments: [{ author: "bo", body: "Here too." }],
      pullRequests: [
        { number: 8, title: "Fix it", url: "m8", state: "open", draft: true },
        { number: 9, title: "Fix it", url: "m9", state: "merged", draft: false },
      ],
    });
  });

  it("reads a Phabricator task with its comments, oldest first", async () => {
    process.env.SECRET_GH = "api-token";
    fakeApi(
      { result: { data: [{ id: 12, fields: { name: "Bug", description: { raw: "It fails." } } }] } },
      {
        result: {
          data: [
            { type: "comment", comments: [{ content: { raw: "Second, edited" } }, { content: { raw: "Second" } }] },
            { type: "status" },
            { type: "comment", comments: [{ content: { raw: "First" } }] },
          ],
        },
      },
    );

    expect(await issue("phabricator", "T12")).toMatchObject({
      number: "T12",
      title: "Bug",
      body: "It fails.",
      comments: [{ body: "First" }, { body: "Second, edited" }],
    });
    await expect(issue("phabricator", "D12")).rejects.toThrow("isn't a task (T12)");
  });

  it("finds a Phabricator task's revisions, attached or named in a comment", async () => {
    process.env.SECRET_GH = "api-token";

    const revision = (
      id: number,
      value: string,
    ) => ({ id, fields: { title: "Fix it", status: { value }, isDraft: false } });
    const comment = "Ready: https://phab.example.com/D34, https://phab.example.com/D35 and https://other.example/D36";
    const api = fakeApi(
      { result: { data: [{ id: 12, phid: "PHID-TASK-1", fields: { name: "Bug" } }] } },
      { result: { data: [{ type: "comment", comments: [{ content: { raw: comment } }] }] } },
      { result: { data: [{ destinationPHID: "PHID-DREV-1" }] } },
      { result: { data: [revision(34, "needs-review")] } },
      { result: { data: [revision(34, "needs-review"), revision(35, "published")] } },
    );

    expect((await issue("phabricator", "T12")).pullRequests).toEqual([
      { number: "D34", title: "Fix it", url: "https://phab.example.com/D34", state: "open", draft: false },
      { number: "D35", title: "Fix it", url: "https://phab.example.com/D35", state: "merged", draft: false },
    ]);
    expect(decodeURIComponent(String(api.mock.calls[4][1]!.body))).toContain('"ids":[34,35]');
  });
});
