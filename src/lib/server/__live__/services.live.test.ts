// Runs nodes against the real servers in compose.test.yaml. Start them first:
//   docker compose -f compose.test.yaml up -d --wait            (add --profile gitlab for GitLab)
//   npm run test:live
// GitLab's tests are skipped when it isn't running; the other services must be up.
import { describe, expect, it } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import { toolsFor } from "#lib/server/agent";
import { runQuery } from "#lib/server/nodes/database/database.ts";
import { sendEmail } from "#lib/server/nodes/messaging/email.ts";
import { runGit, type GitRequest } from "#lib/server/nodes/git";

// Secrets already in the environment win over the file's.
process.loadEnvFile("docker/test-services/secrets.env");

// The services are on 127.0.0.1, which the network rules may block by default.
const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => AbortSignal.timeout(60_000);
const PHORGE = "http://127.0.0.1:8090";
const GITLAB = "http://127.0.0.1:8929";
const MAILPIT = "http://127.0.0.1:8025";
const START = "Start them with: docker compose -f compose.test.yaml up -d --wait";

async function reachable(url: string) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

/** A different value on every run, so runs don't trip over what earlier ones made. */
const runId = `${Date.now().toString(36)}`;

const gitRequest = (patch: Partial<GitRequest>): GitRequest => ({
  ...NODE_DEFAULTS.git.config,
  ...patch,
});

const git = async (patch: Partial<GitRequest>) => {
  const result = await runGit(gitRequest(patch), signal(), open);
  try {
    return JSON.parse(result.text);
  } catch {
    return result.text;
  }
};

describe("Postgres (Database node)", () => {
  const query = (
    sql: string,
    params = "",
  ) =>
    runQuery({
      config: {
        ...NODE_DEFAULTS.database.config,
        engine: "postgres",
        connectionSecret: "DATABASE_URL",
        query: sql,
        params,
      },
      params: params ? params.split("\n") : [],
      signal: signal(),
      policy: open,
    });

  it("reads the sample data with parameters", async () => {
    const result = await query("SELECT name FROM customers WHERE plan = $1 ORDER BY id", "pro").catch((error) => {
      throw new Error(`${(error as Error).message} ${START}`);
    });
    expect(JSON.parse(result.text)).toEqual([{ name: "Ada Byron" }, { name: "Katherine Johnson" }]);
  });

  it("can't change anything", async () => {
    await expect(query("DELETE FROM orders")).rejects.toThrow();
    // Closing the subquery and ending the read-only transaction would let the rest write.
    await expect(query("SELECT 1) AS a; COMMIT; DELETE FROM orders; SELECT * FROM (SELECT 1")).rejects.toThrow(
      /multiple commands/,
    );
    const left = await query("SELECT count(*)::int AS n FROM orders");

    expect(JSON.parse(left.text)).toEqual([{ n: 5 }]);
  });
});

describe("Mailpit (Email node)", () => {
  it("delivers a message", async () => {
    const subject = `Live test ${runId}`;

    await sendEmail(
      {
        to: "someone@example.com",
        subject,
        body: "Hello from the live tests.",
        html: false,
        from: "tributary@example.com",
        smtpSecret: "SMTP_URL",
      },
      signal(),
      open,
    ).catch((error) => {
      throw new Error(`${(error as Error).message} ${START}`);
    });

    const found = await (
      await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`subject:"${subject}"`)}`)
    ).json();

    expect(found.messages).toHaveLength(1);
    expect(found.messages[0]).toMatchObject({
      Subject: subject,
      To: [{ Address: "someone@example.com" }],
    });
  });
});

describe("Phorge (Git node, Phabricator)", () => {
  const phabricator = (patch: Partial<GitRequest>) =>
    git({
      provider: "phabricator",
      baseUrl: PHORGE,
      tokenSecret: "PHABRICATOR_TOKEN",
      ...patch,
    });
  const DIFF = [
    "diff --git a/hello.txt b/hello.txt",
    "--- a/hello.txt",
    "+++ b/hello.txt",
    "@@ -1 +1 @@",
    "-hello",
    `+hello, ${runId}`,
    "",
  ].join("\n");

  it("makes, lists and comments on tasks", async () => {
    if (!(await reachable(PHORGE))) {
      throw new Error(`Phorge isn't running. ${START}`);
    }

    const task = await phabricator({
      action: "create-issue",
      title: `Task ${runId}`,
      body: "From the live tests",
    });

    expect(task.number).toMatch(/^T\d+$/);

    const tasks = await phabricator({ action: "list-issues" });

    expect(tasks).toContainEqual(
      expect.objectContaining({
        number: task.number,
        title: `Task ${runId}`,
      }),
    );
    expect(
      await phabricator({
        action: "comment",
        number: task.number,
        body: "A comment",
      }),
    ).toMatchObject({
      number: task.number,
    });
  });

  it("makes a revision from a diff, reads, comments on, abandons and reclaims it", async () => {
    await expect(
      phabricator({
        action: "create-pr",
        diff: DIFF,
        title: "No test plan",
      }),
    ).rejects.toThrow(/Test plan/);
    const revision = await phabricator({
      action: "create-pr",
      diff: DIFF,
      title: `Revision ${runId}`,
      body: "Why",
      testPlan: "Ran it",
    });

    expect(revision.number).toMatch(/^D\d+$/);

    const got = await phabricator({
      action: "get-pr",
      number: revision.number,
    });

    expect(got).toMatchObject({
      number: revision.number,
      title: `Revision ${runId}`,
      body: "Why",
    });
    expect(got.diff).toContain(`+hello, ${runId}`);

    await phabricator({
      action: "comment",
      number: revision.number,
      body: "Looks good",
    });
    await phabricator({
      action: "update-pr",
      number: revision.number,
      title: `Renamed ${runId}`,
      state: "close",
    });
    expect(
      (
        await phabricator({
          action: "get-pr",
          number: revision.number,
        })
      ).state,
    ).toBe("abandoned");
    await phabricator({
      action: "update-pr",
      number: revision.number,
      state: "reopen",
    });
    expect(
      await phabricator({
        action: "get-pr",
        number: revision.number,
      }),
    ).toMatchObject({
      title: `Renamed ${runId}`,
      state: "needs-review",
    });

    // The Agent's read-only tool reads the same revision.
    const config = {
      ...NODE_DEFAULTS.agent.config,
      httpTool: false,
      gitTool: true,
      phabricatorUrl: PHORGE,
      phabricatorTokenSecret: "PHABRICATOR_TOKEN",
    };

    const [tool] = await toolsFor(config, open);
    const read = await tool.run(
      {
        provider: "phabricator",
        action: "get-pr",
        number: revision.number,
      },
      {
        signal: signal(),
        policy: open,
        config,
      },
    );

    expect(read).toContain(`+hello, ${runId}`);
  });

  it("keeps a bad token out of the error", async () => {
    process.env.SECRET_LIVE_BAD_TOKEN = "api-badbadbadbadbadbadbadbadbadbad";
    const error = await phabricator({ tokenSecret: "LIVE_BAD_TOKEN" }).catch((error: Error) => error.message);

    expect(error).toMatch(/ERR-INVALID-AUTH/);
    expect(error).not.toContain("api-badbad");
  });
});

describe.skipIf(!(await reachable(`${GITLAB}/-/readiness`)))("GitLab (Git node)", () => {
  const gitlab = (patch: Partial<GitRequest>) =>
    git({
      provider: "gitlab",
      baseUrl: `${GITLAB}/api/v4`,
      repo: "root/sandbox",
      tokenSecret: "GITLAB_TOKEN",
      ...patch,
    });

  const branch = `live-${runId}`;

  /** Pushes a commit on a new branch through GitLab's API, so there's something to merge. */
  async function commitOnBranch() {
    const response = await fetch(`${GITLAB}/api/v4/projects/root%2Fsandbox/repository/commits`, {
      method: "POST",
      headers: { "PRIVATE-TOKEN": process.env.SECRET_GITLAB_TOKEN!, "Content-Type": "application/json" },
      body: JSON.stringify({
        branch,
        start_branch: "main",
        commit_message: `Add ${runId}.txt`,
        actions: [{ action: "create", file_path: `${runId}.txt`, content: "hello\n" }],
      }),
    });
    expect(response.status, await response.clone().text()).toBe(201);
  }

  it("reads a file, and makes, lists and comments on issues", async () => {
    expect(
      await gitlab({
        action: "get-file",
        path: "README.md",
      }),
    ).toContain("sandbox");
    const issue = await gitlab({
      action: "create-issue",
      title: `Issue ${runId}`,
      body: "From the live tests",
    });
    const issues = await gitlab({ action: "list-issues" });

    expect(issues).toContainEqual(
      expect.objectContaining({
        number: issue.number,
        title: `Issue ${runId}`,
      }),
    );
    expect(
      await gitlab({
        action: "comment",
        number: String(issue.number),
        body: "A comment",
      }),
    ).toHaveProperty("id");
  });

  it("opens, comments on, updates and merges a merge request", async () => {
    await commitOnBranch();
    const mergeRequest = await gitlab({
      action: "create-pr",
      sourceBranch: branch,
      title: `MR ${runId}`,
      draft: true,
    });

    expect(mergeRequest).toMatchObject({
      title: `Draft: MR ${runId}`,
      draft: true,
      sourceBranch: branch,
      targetBranch: "main",
    });

    const number = String(mergeRequest.number);

    expect(
      await gitlab({
        action: "comment-pr",
        number,
        body: "Looks good",
      }),
    ).toHaveProperty("id");
    expect(
      (
        await gitlab({
          action: "get-pr",
          number,
        })
      ).diff,
    ).toContain(`${runId}.txt`);

    // A draft can't be merged, so take the draft off by renaming it.
    expect(
      await gitlab({
        action: "update-pr",
        number,
        title: `MR ${runId}`,
      }),
    ).toMatchObject({ draft: false });

    await expect(
      gitlab({
        action: "merge-pr",
        number,
        mergeMethod: "rebase",
      }),
    ).rejects.toThrow(/can't rebase/);

    // The node waits while GitLab works out whether it can merge.
    const merged = await gitlab({
      action: "merge-pr",
      number,
      mergeMethod: "squash",
      title: `Squash ${runId}`,
    });

    expect(merged).toMatchObject({
      merged: true,
      sha: expect.any(String),
    });
  }, 60_000);
});
