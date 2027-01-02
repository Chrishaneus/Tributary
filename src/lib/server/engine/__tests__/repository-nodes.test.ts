// Local repository and Agent nodes together, as workflows use them, on real git repositories with Claude mocked.
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import {
  gitIn,
  newRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";
import {
  edge,
  makeWorkflow,
  node,
  recorder,
} from "#lib/testing/workflow-builders.ts";
import {
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

vi.setConfig({ testTimeout: 30_000 });

vi.mock("$app/env/private", () => ({
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

let remotes: Record<string, string>;

beforeEach(async () => {
  const shop = newRepository();
  const api = newRepository();

  remotes = { shop: shop.remote, api: api.remote };
  await writeRepositories({
    repositories: [
      repositorySettings({
        name: "shop",
        folder: shop.folder,
      }),
      repositorySettings({
        name: "api",
        folder: api.folder,
      }),
    ],
  });
});

const PER_ITEM = { forEach: true, workspace: "{{item}}" };

const NODES = [
  node("t", "trigger"),
  node("prepare", "repository", {
    action: "prepare",
    repository: "{{item.repository}}",
    branch: "{{item.branch}}",
    base: "{{item.base}}",
    forEach: true,
  }),
  node("before", "repository", {
    action: "test",
    ...PER_ITEM,
  }),
  node("edit", "agent", {
    task: "Do {{item.title}}",
    httpTool: false,
    commitMessage: "{{item.title}}",
    ...PER_ITEM,
  }),
  node("after", "repository", {
    action: "test",
    ...PER_ITEM,
  }),
  node("diff", "repository", {
    action: "diff",
    ...PER_ITEM,
  }),
  node("push", "repository", {
    action: "push",
    ...PER_ITEM,
  }),
  node("remove", "repository", {
    action: "remove",
    ...PER_ITEM,
  }),
  node("out", "output"),
];

const run = async (changes: unknown) => {
  const recorded = recorder();

  await runWorkflow({
    workflow: makeWorkflow(
      NODES,
      NODES.slice(1).map((target, index) => edge(NODES[index].id, target.id)),
    ),
    triggerInput: JSON.stringify(changes),
    report: recorded.emit,
    signal: new AbortController().signal,
  });

  return recorded;
};

it("carries a list of changes in two repositories, one stacked on another, from branch to push", async () => {
  const recorded = await run([
    { title: "First", repository: "api", branch: "first", base: "" },
    { title: "Second", repository: "api", branch: "second", base: "first" },
    { title: "Third", repository: "shop", branch: "third", base: "" },
  ]);

  expect(recorded.end().error).toBeUndefined();

  const changes = JSON.parse(recorded.end().outputs.out) as Record<string, unknown>[];

  expect(changes).toMatchObject([
    { title: "First", files: ["mock-agent.txt"], testsBefore: { passed: false }, tests: { passed: false } },
    { title: "Second", base: "first", files: ["mock-agent.txt"] },
    { title: "Third", repository: "shop", keptBranch: false },
  ]);

  // The second branch holds the first one's commit, and each commit says what it was for.
  expect(gitIn(remotes.api, "log", "--format=%s", "second")).toBe("Second\nFirst\nStart");
  expect(gitIn(remotes.shop, "log", "--format=%s", "third")).toBe("Third\nStart");
  expect(gitIn(remotes.shop, "log", "--format=%s", "main")).toBe("Start");
  expect(gitIn(remotes.api, "rev-parse", "first")).toBe(changes[0].commit);
});

it("stops with the reason when a repository isn't set up", async () => {
  const recorded = await run([{ title: "x", repository: "elsewhere", branch: "x", base: "" }]);

  expect(recorded.end()).toMatchObject({ ok: false });
  expect(recorded.end().error).toContain("isn't set up");
});
