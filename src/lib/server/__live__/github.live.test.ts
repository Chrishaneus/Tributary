// The Git node against real GitHub, which has no local stand-in. Opt in: it changes a repository, so
// it runs only when given a throwaway one and a token for it, and is skipped otherwise.
//
//   GITHUB_TEST_REPO=you/tributary-sandbox SECRET_GITHUB_TEST_TOKEN=github_pat_… npm run test:live
//
// Use a fine-grained token limited to that one repository, with read and write access to Contents,
// Issues and Pull requests. The repository needs at least one commit on its default branch, and squash
// merging allowed (the default). Each run leaves behind a closed issue and two closed pull requests,
// one of them merged (adding a file under live-tests/); its branches are deleted.
import { afterAll, describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import { runGit, type GitRequest } from "#lib/server/nodes/git/index.ts";

const REPO = process.env.GITHUB_TEST_REPO ?? "";
const TOKEN_SECRET = "GITHUB_TEST_TOKEN";
const enabled = Boolean(REPO && process.env[`SECRET_${TOKEN_SECRET}`]);

const API = "https://api.github.com";
const runId = Date.now().toString(36);
const open = { blockPrivate: true, allowedHosts: [] };

const git = async (patch: Partial<GitRequest>) => {
  const request: GitRequest = {
    ...NODE_DEFAULTS.git.config,
    provider: "github",
    repo: REPO,
    tokenSecret: TOKEN_SECRET,
    ...patch,
  };

  const result = await runGit(request, AbortSignal.timeout(60_000), open);
  try {
    return JSON.parse(result.text);
  } catch {
    return result.text;
  }
};

/** Calls GitHub's API directly, for setting up and cleaning up around the node. */
async function api(
  path: string,
  init: {
    method?: string;
    body?: unknown;
  } = {},
) {
  const response = await fetch(`${API}/repos/${REPO}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${process.env[`SECRET_${TOKEN_SECRET}`]}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!response.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} answered ${response.status}: ${await response.text()}`);
  }

  return response.status === 204 ? null : response.json();
}

const branches: string[] = [];
const issues: number[] = [];

/** Makes a branch off the default branch with one new file on it. */
async function branchWithFile(name: string): Promise<{
  branch: string;
  file: string;
}> {
  const branch = `live-${name}-${runId}`;
  const { default_branch: base } = await api("");
  const { object } = await api(`/git/ref/heads/${encodeURIComponent(base)}`);

  await api("/git/refs", {
    method: "POST",
    body: { ref: `refs/heads/${branch}`, sha: object.sha },
  });
  branches.push(branch);

  const file = `live-tests/${branch}.txt`;

  await api(`/contents/${file}`, {
    method: "PUT",
    body: {
      message: `Add ${file}`,
      content: Buffer.from(`Added by a live test (${runId})\n`).toString("base64"),
      branch,
    },
  });

  return { branch, file };
}

afterAll(async () => {
  if (!enabled) {
    return;
  }

  for (const issue of issues) {
    await api(`/issues/${issue}`, {
      method: "PATCH",
      body: { state: "closed" },
    }).catch(() => {});
  }

  for (const branch of branches) {
    await api(`/git/refs/heads/${branch}`, { method: "DELETE" }).catch(() => {});
  }
});

describe.skipIf(!enabled)("GitHub (Git node)", () => {
  it("makes, lists and comments on issues", async () => {
    const issue = await git({
      action: "create-issue",
      title: `Issue ${runId}`,
      body: "From Tributary's live tests",
    });

    issues.push(issue.number);
    expect(issue.url).toMatch(new RegExp(`^https://github.com/${REPO}/issues/\\d+$`));

    const list = await git({ action: "list-issues" });

    expect(list).toContainEqual(
      expect.objectContaining({
        number: issue.number,
        title: `Issue ${runId}`,
      }),
    );

    const comment = await git({
      action: "comment",
      number: String(issue.number),
      body: "A comment",
    });

    expect(comment.url).toContain(`/issues/${issue.number}#issuecomment-`);
  });

  it("reads a file from a branch", async () => {
    const { branch, file } = await branchWithFile("file");

    expect(
      await git({
        action: "get-file",
        path: file,
        ref: branch,
      }),
    ).toBe(`Added by a live test (${runId})\n`);
    await expect(
      git({
        action: "get-file",
        path: `${file}.missing`,
        ref: branch,
      }),
    ).rejects.toThrow(/404/);
  });

  it("opens, comments on, updates and squash-merges a pull request", async () => {
    const { branch, file } = await branchWithFile("merge");
    const pullRequest = await git({
      action: "create-pr",
      sourceBranch: branch,
      title: `PR ${runId}`,
    });

    expect(pullRequest).toMatchObject({
      title: `PR ${runId}`,
      draft: false,
      sourceBranch: branch,
      state: "open",
    });

    const number = String(pullRequest.number);

    expect(
      (
        await git({
          action: "comment-pr",
          number,
          body: "Looks good",
        })
      ).url,
    ).toContain("#issuecomment-");
    const got = await git({
      action: "get-pr",
      number,
    });

    expect(got.diff).toContain(file);
    expect(
      await git({
        action: "update-pr",
        number,
        title: `PR ${runId} (renamed)`,
      }),
    ).toMatchObject({
      title: `PR ${runId} (renamed)`,
    });

    const merged = await git({
      action: "merge-pr",
      number,
      mergeMethod: "squash",
      title: `Squash ${runId}`,
    });

    expect(merged).toMatchObject({
      merged: true,
      sha: expect.any(String),
    });
    expect((await api(`/pulls/${number}`)).merged).toBe(true);
  }, 60_000);

  it("opens a draft pull request and closes it", async () => {
    const { branch } = await branchWithFile("draft");
    const pullRequest = await git({
      action: "create-pr",
      sourceBranch: branch,
      title: `Draft ${runId}`,
      draft: true,
    });

    expect(pullRequest).toMatchObject({
      draft: true,
      state: "open",
    });
    expect(
      await git({
        action: "update-pr",
        number: String(pullRequest.number),
        state: "close",
      }),
    ).toMatchObject({
      state: "closed",
    });
  }, 60_000);

  it("keeps the token out of a failure", async () => {
    const error = await git({
      action: "get-pr",
      number: "999999999",
    }).catch((error: Error) => error.message);

    expect(error).toMatch(/404/);
    expect(error).not.toContain(process.env[`SECRET_${TOKEN_SECRET}`]);
  });
});
