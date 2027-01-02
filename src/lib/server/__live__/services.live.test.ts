// Runs nodes against the real servers in compose.test.yaml. Start them first:
//   docker compose -f compose.test.yaml up -d --wait            (add --profile gitlab for GitLab)
//   npm run test:live
// GitLab's tests are skipped when it isn't running; the other services must be up.
import { NODE_DEFAULTS } from "#lib/common/constants";
import { toolsFor } from "#lib/server/agent";
import { runQuery } from "#lib/server/nodes/database/database.ts";
import { runGit, type GitRequest } from "#lib/server/nodes/git";
import { sendEmail } from "#lib/server/nodes/messaging/email.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

// Secrets already in the environment win over the file's.
process.loadEnvFile("docker/test-services/secrets.env");

// The services are on 127.0.0.1, which the network rules may block by default.
const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => AbortSignal.timeout(60_000);
const PHORGE = "http://127.0.0.1:8090";
const GITLAB = "http://127.0.0.1:8929";
const MAILPIT = "http://127.0.0.1:8025";

// Lets nodes go by these servers' addresses.
process.env.GIT_SERVERS = `${GITLAB} gitlab; ${PHORGE} phabricator`;

/** A Git node that finds the provider, server and token from the address. */
const byAddress = (
  repo: string,
  patch: Partial<GitRequest>,
) =>
  git({
    provider: "auto",
    tokenSecret: "",
    repo,
    ...patch,
  });

/** The day before today, to list what was merged since. */
const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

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

  it("goes by addresses: a task's, a revision's, and a repository's by its short name", async () => {
    const task = await byAddress(PHORGE + "/", {
      action: "create-issue",
      title: `Ticket ${runId}`,
      body: "Why",
    });

    await byAddress(task.url, {
      action: "comment",
      body: "First",
    });
    expect(await byAddress(task.url, { action: "get-issue" })).toMatchObject({
      number: task.number,
      comments: [{ body: "First" }],
    });

    const repository = `${PHORGE}/source/sandbox/`;
    const revision = await byAddress(repository, {
      action: "create-pr",
      diff: DIFF,
      title: `By address ${runId}`,
      testPlan: "Ran it",
    });

    await byAddress(task.url, {
      action: "comment",
      body: `Ready for review: ${revision.url}`,
    });
    const attached = await byAddress(repository, {
      action: "create-pr",
      diff: DIFF,
      title: `Attached ${runId}`,
      body: `Ref ${task.number}`,
      testPlan: "Ran it",
    });
    const { pullRequests } = await byAddress(task.url, { action: "get-issue" });

    expect(pullRequests).toHaveLength(2);
    expect(pullRequests).toContainEqual(
      expect.objectContaining({
        number: revision.number,
        state: "open",
      }),
    );
    expect(pullRequests).toContainEqual(
      expect.objectContaining({
        number: attached.number,
        state: "open",
      }),
    );

    await byAddress(revision.url, {
      action: "comment-pr",
      body: "Looks good",
    });
    expect((await byAddress(revision.url, { action: "get-pr" })).diff).toContain(`+hello, ${runId}`);
    // Nothing ever lands there.
    expect(
      await byAddress(repository, {
        action: "list-merged",
        since: yesterday,
      }),
    ).toEqual([]);
    await expect(
      byAddress(`${PHORGE}/source/none-such/`, {
        action: "list-merged",
        since: yesterday,
      }),
    ).rejects.toThrow(/no repository "none-such"/);
    expect(
      await byAddress(`${PHORGE}/diffusion/SANDBOX/`, {
        action: "list-merged",
        since: yesterday,
      }),
    ).toEqual([]);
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
  const WHOLE_SERVER = "";

  /** Posts to GitLab's API, below the sandbox project unless told otherwise. */
  async function api(
    path: string,
    body: object,
    below = "/projects/root%2Fsandbox",
  ) {
    const response = await fetch(`${GITLAB}/api/v4${below}${path}`, {
      method: "POST",
      headers: { "PRIVATE-TOKEN": process.env.SECRET_GITLAB_TOKEN!, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await response.text();

    expect(response.ok, text).toBe(true);

    return text ? JSON.parse(text) : undefined;
  }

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

  it("goes by addresses, and lists what was merged", async () => {
    const project = `${GITLAB}/root/sandbox`;
    const issue = await byAddress(project, {
      action: "create-issue",
      title: `Ticket ${runId}`,
      body: "Why",
    });

    await byAddress(issue.url, {
      action: "comment",
      body: "First",
    });
    expect(await byAddress(issue.url, { action: "get-issue" })).toMatchObject({
      number: issue.number,
      comments: [{ body: "First" }],
    });

    // A merge request that gives the issue's address, as the presets write it.
    const sourceBranch = `linked-${runId}`;

    await api("/repository/branches", {
      branch: sourceBranch,
      ref: "main",
    });
    const mergeRequest = await byAddress(project, {
      action: "create-pr",
      title: `For the ticket ${runId}`,
      body: `For ${issue.url}.`,
      sourceBranch,
      targetBranch: "main",
      draft: true,
    });

    // GitLab links them in the background.
    await expect
      .poll(async () => (await byAddress(issue.url, { action: "get-issue" })).pullRequests, {
        timeout: 30_000,
        interval: 1000,
      })
      .toEqual([
        expect.objectContaining({
          number: mergeRequest.number,
          state: "open",
          draft: true,
        }),
      ]);

    // The merge request that the test before this one merged.
    expect(
      await byAddress(project, {
        action: "list-merged",
        since: yesterday,
      }),
    ).toContainEqual(expect.objectContaining({ title: `MR ${runId}` }));
  }, 60_000);

  it("makes a release for a tag that exists, and no tag of its own", async () => {
    const project = `${GITLAB}/root/sandbox`;
    const release = { action: "create-release", ref: `v-${runId}`, body: "Notes" } as const;

    await expect(byAddress(project, release)).rejects.toThrow(/the tag must exist already/);
    await api("/repository/tags", {
      tag_name: release.ref,
      ref: "main",
    });
    expect(
      await byAddress(project, {
        ...release,
        draft: true,
      }),
    ).toEqual({
      tag: release.ref,
      url: `${project}/-/releases/${release.ref}`,
      draft: false,
    });
  });

  it("reads a failed pipeline and its log, from the pipeline's address or a job's", async () => {
    const ciBranch = `ci-${runId}`;
    const script = "test:\n  stage: test\n  script: [exit 1]\n";

    // Plays the runner: takes the job, writes its log and fails it.
    const runner = await api(
      "/user/runners",
      {
        runner_type: "instance_type",
        run_untagged: true,
      },
      WHOLE_SERVER,
    );

    await api("/repository/commits", {
      branch: ciBranch,
      start_branch: "main",
      commit_message: "Add CI",
      actions: [{ action: "create", file_path: ".gitlab-ci.yml", content: script }],
    });

    let job:
      | {
          id: number;
          token: string;
        }
      | undefined;
    for (let tries = 0; !job && tries < 30; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      job = await api("/jobs/request", { token: runner.token }, WHOLE_SERVER);
    }

    const log = "\u001b[31mexpected 42, got 41\u001b[0m\n";

    await fetch(`${GITLAB}/api/v4/jobs/${job!.id}/trace`, {
      method: "PATCH",
      headers: { "JOB-TOKEN": job!.token, "Content-Type": "text/plain", "Content-Range": `0-${log.length - 1}` },
      body: log,
    });
    await fetch(`${GITLAB}/api/v4/jobs/${job!.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: job!.token,
        state: "failed",
        failure_reason: "script_failure",
      }),
    });

    const address = `${GITLAB}/root/sandbox/-/jobs/${job!.id}`;
    const isDone = async () => (await byAddress(address, { action: "get-run" })).status === "failure";
    for (let tries = 0; !(await isDone()) && tries < 20; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    const run = await byAddress(address, { action: "get-run" });

    expect(run).toMatchObject({
      status: "failure",
      branch: ciBranch,
      repository: `${GITLAB}/root/sandbox`,
      fork: "",
      failed: [{ name: "test", steps: ["test"], log: "expected 42, got 41\n" }],
    });
    expect(await byAddress(run.url, { action: "get-run" })).toEqual(run);
  }, 90_000);
});
