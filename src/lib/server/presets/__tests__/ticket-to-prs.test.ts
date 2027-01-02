// The Ticket to pull requests preset on real git repositories, with GitHub and the models replaced by stand-ins. The
// mocked Agent adds a file instead of doing the task, so the repositories' tests keep failing.
import { runCode } from "#lib/server/nodes/logic/code.ts";
import { KEEP_CHANGED, WRITE_UP } from "#lib/server/presets/repository-changes-code.ts";
import { CHECK_PLAN } from "#lib/server/presets/ticket-to-prs-code.ts";
import { ticketToPrs } from "#lib/server/presets/ticket-to-prs.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { runPreset, startGithub } from "#lib/testing/preset-runs.ts";
import {
  gitIn,
  newGithubRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";
import type { GithubStandIn } from "#lib/testing/types.ts";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// Each run starts git and node dozens of times, which takes a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

vi.mock("$app/env/private", () => ({
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

const runClaude = vi.hoisted(() => vi.fn());

vi.mock("#lib/server/claude/client.ts", () => ({ runClaude }));

const change = (patch: object) => ({
  id: "a",
  repository: "shop",
  title: "Round prices",
  instructions: "Round them.",
  reason: "Only change",
  dependsOn: [],
  testPlan: "Unit tests.",
  rollout: "Any time.",
  undo: "Revert it.",
  ...patch,
});

/** What the models answer: which repositories, and the plan. */
let choice: object;
let plan: object;
/** The ticket's history on GitHub. */
let timeline: object[];
let github: GithubStandIn;
let shop: ReturnType<typeof newGithubRepository>;
let api: ReturnType<typeof newGithubRepository>;

const TICKET = "https://github.com/acme/shop/issues/7";
const pullRequest = (number: number) => ({ number, html_url: `https://github.com/acme/pull/${number}` });

beforeEach(async () => {
  vi.stubEnv("SECRET_GITHUB_TOKEN", "github-test-token");
  timeline = [];
  github = await startGithub({
    "GET /repos/acme/shop/issues/7": { number: 7, title: "Prices", body: "Round {{input}} prices" },
    "GET /repos/acme/shop/issues/7/comments": [{ user: { login: "ann" }, body: "Please" }],
    "GET /repos/acme/shop/issues/7/timeline": timeline,
    "POST /repos/acme/shop/issues/7/comments": { html_url: `${TICKET}#1` },
    "POST /repos/acme/shop/pulls": pullRequest(8),
    "POST /repos/acme/api/pulls": pullRequest(9),
  });
  shop = newGithubRepository("acme/shop");
  api = newGithubRepository("acme/api");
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

  choice = { questions: [], repositories: ["shop", "api", "made-up"] };
  plan = { questions: [], summary: "Round them.", changes: [change({})], followUps: [] };
  runClaude.mockImplementation(async ({ prompt }: { prompt: string }) => {
    const answers: [string, string][] = [
      ["named_by_the_person", JSON.stringify(choice)],
      ["<reports>", JSON.stringify(plan)],
    ];
    const [, text] = answers.find(([part]) => prompt.includes(part)) ?? ["", "No problems found."];

    return { text, meta: {} };
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.GIT_SERVERS;
  github.close();
});

const run = (
  approve?: (message: string) => boolean,
  input = TICKET,
) =>
  runPreset({
    preset: ticketToPrs,
    input,
    githubUrl: github.url,
    approve,
  });

const branches = (folder: string) => gitIn(folder, "branch", "--format=%(refname:short)").split("\n");

describe("Ticket to pull requests", () => {
  it("opens draft pull requests in two repositories, and stacks changes in one", async () => {
    const before = [shop, api].map(({ folder }) => gitIn(folder, "status", "--porcelain=v2", "--branch"));

    plan = {
      questions: [],
      summary: "The API rounds, then the shop shows it.",
      changes: [
        change({
          id: "use",
          title: "Show rounded prices",
          dependsOn: ["add"],
        }),
        change({
          id: "add",
          repository: "api",
          title: "Add a rounded price",
        }),
        change({
          id: "more",
          repository: "api",
          title: "Document it for @ann",
          instructions: "Write it down.",
          dependsOn: ["add"],
        }),
      ],
      followUps: ["Remove the old price."],
    };

    const { outputs, asked, error } = await run();

    expect(error).toBeUndefined();
    expect(asked[0]).toContain("1. Add a rounded price [api]");
    expect(asked[1]).toContain("LOOK AT THIS FIRST\n- Add a rounded price: FAIL, but they also failed before");
    expect(asked[1]).toContain("+++ b/mock-agent.txt");
    expect(asked[1]).toMatch(/Review:\n\[mock agent [^\]]+\] Review this diff/);

    const pulls = github.posted.filter(({ path }) => path.endsWith("/pulls"));
    const [add, use, more] = pulls.map(({ body }) => body);

    expect(pulls.map(({ path }) => path)).toEqual([
      "/repos/acme/api/pulls",
      "/repos/acme/shop/pulls",
      "/repos/acme/api/pulls",
    ]);
    expect(add).toMatchObject({
      title: "Add a rounded price",
      base: "main",
      draft: true,
    });
    expect(use).toMatchObject({ base: "main" });
    expect(use.body).not.toContain("Review this diff");
    expect(use.body).toContain("**Merge after:** Add a rounded price (api)");
    expect(more.base).toBe(add.head);

    const comment = github.posted.at(-1)!;

    expect(comment.path).toBe("/repos/acme/shop/issues/7/comments");
    expect(comment.body.body).toContain(
      "Merge them in this order:\n\n1. [Add a rounded price](https://github.com/acme/pull/9)",
    );
    expect(comment.body.body).toContain("- Remove the old price.");
    expect(comment.body.body).not.toContain("@ann");
    expect(outputs["out-comment"]).toBe(comment.body.body);

    // The branches are on the remotes, and the person's own copies are as they were.
    expect(gitIn(api.remote, "log", "--format=%s", String(more.head))).toBe(
      "Document it for @ann\nAdd a rounded price\nStart",
    );
    expect([shop, api].map(({ folder }) => gitIn(folder, "status", "--porcelain=v2", "--branch"))).toEqual(before);
    expect([shop, api].flatMap(({ folder }) => branches(folder))).toEqual(["main", "main"]);
  });

  it("asks instead of guessing when the ticket is vague", async () => {
    choice = { questions: ["Round to what?"], repositories: [] };

    const { outputs, asked, error } = await run();

    expect(error).toBeUndefined();
    expect(outputs["out-questions"]).toContain("- Round to what?");
    expect(asked).toEqual([]);
    expect(github.posted).toEqual([]);
  });

  it("points out the pull requests the ticket already has, above the plan", async () => {
    const mention = (issue: object) =>
      timeline.push({
        event: "cross-referenced",
        source: { issue: { title: "Round prices", pull_request: {}, ...issue } },
      });

    mention({
      number: 4,
      html_url: "https://github.com/acme/shop/pull/4",
      state: "closed",
    });
    mention({
      number: 5,
      html_url: "https://github.com/acme/shop/pull/5",
      state: "open",
      draft: true,
    });

    const { asked, outputs } = await run(() => false);

    expect(asked[0]).toMatch(/^Make these changes[^\n]+\n\nLOOK AT THIS FIRST\nPull requests that already mention/);
    expect(asked[0]).toContain(
      "- open draft: Round prices https://github.com/acme/shop/pull/5\n- closed: Round prices https://github.com/acme/shop/pull/4\n",
    );
    expect(asked[0].indexOf("LOOK AT THIS")).toBeLessThan(asked[0].indexOf("1. Round prices [shop]"));
    expect(outputs["out-plan"]).toContain("/pull/5");
  });

  it("changes nothing when the plan is rejected", async () => {
    const { outputs, asked } = await run(() => false);

    expect(asked).toHaveLength(1);
    expect(asked[0]).not.toMatch(/LOOK AT THIS|Couldn't check/);
    expect(outputs["out-plan"]).toContain("1. Round prices [shop]");
    expect(branches(shop.folder)).toEqual(["main"]);
    expect(github.posted).toEqual([]);
  });

  it("pushes nothing when the diffs are rejected, and says where they are", async () => {
    const { outputs, error } = await run((message) => message.startsWith("Make these"));

    expect(error).toBeUndefined();

    const [, branch] = outputs["out-rejected"].match(/- (ticket-7-\S+\/1-round-prices) \[shop\]/) ?? [];

    expect(branches(shop.folder)).toContain(branch);
    expect(branches(shop.remote)).toEqual(["main"]);
    expect(github.posted).toEqual([]);
  });

  it("works on the repositories the person names, by name or folder", async () => {
    choice = { questions: [], repositories: [] };

    const { outputs } = await run(() => false, `${TICKET}\n${shop.folder}/\napi`);

    expect(JSON.parse(outputs.items)).toMatchObject([{ repository: "shop" }, { repository: "api" }]);
    expect((await run(undefined, `${TICKET}\nelsewhere`)).error).toContain("Not set up under Settings");
    expect((await run(undefined, "acme/shop")).error).toContain("isn't the address of an issue");
  });
});

describe("checking a plan", () => {
  const check = async (changes: object[]) => {
    const data = {
      number: 7,
      ticket: { pullRequests: null },
      items: [{ repository: "shop" }, { repository: "api" }],
      plan: { questions: [], summary: "", changes, followUps: [] },
    };
    const { text } = await runCode(CHECK_PLAN, JSON.stringify(data), 5);

    expect(JSON.parse(text).text).toMatch(/^Couldn't check whether the ticket already has pull requests\./);

    return JSON.parse(text).changes as {
      id: string;
      branch: string;
      base: string;
    }[];
  };

  it("refuses plans that can't work", async () => {
    await expect(
      check([
        change({ dependsOn: ["b"] }),
        change({
          id: "b",
          dependsOn: ["a"],
        }),
      ]),
    ).rejects.toThrow("circle");
    await expect(check([change({ dependsOn: ["z"] })])).rejects.toThrow("isn't in the plan");
    await expect(check([change({}), change({})])).rejects.toThrow("same id");
    await expect(check([change({ repository: "other" })])).rejects.toThrow("wasn't looked at");
    await expect(check(Array.from({ length: 9 }, (_, index) => change({ id: `c${index}` })))).rejects.toThrow(
      "at most 8",
    );
  });

  it("puts all of a repository's changes on top of each other when one needs several", async () => {
    const [first, second, third] = await check([
      change({ id: "a" }),
      change({
        id: "b",
        title: "--Zwölf/../x",
      }),
      change({
        id: "c",
        dependsOn: ["a", "b"],
      }),
    ]);

    expect([first.base, second.base, third.base]).toEqual(["", first.branch, second.branch]);
    expect(second.branch).toMatch(/^ticket-7-[a-z0-9]+\/2-zw-lf-x$/);
  });
});

it("tells new test failures from old ones, and from missing tests", async () => {
  const failed = { passed: false, commands: [{ command: "npm test", passed: false, output: "boom" }] };
  const passed = { passed: true, commands: [{ command: "npm test", passed: true, output: "" }] };
  const made = { ...change({}), branch: "b", after: [], diff: "+x", files: ["x"], summary: "Done" };
  const changes = [
    { ...made, title: "Good", testsBefore: failed, tests: passed },
    { ...made, title: "Broke it", testsBefore: passed, tests: failed },
    { ...made, title: "Untested", tests: { passed: false, commands: [] } },
  ];
  const { text } = await runCode(
    WRITE_UP,
    JSON.stringify({
      url: TICKET,
      changes,
      all: changes.map((change) => ({ ...change, commit: "abc" })),
      reviews: changes.map((change) => ({ ...change, summary: `Checked ${change.title}.` })),
    }),
    5,
  );
  const written = JSON.parse(text).text as string;

  expect(written).toMatch(
    /^LOOK AT THIS FIRST\n- Broke it: FAIL\. They passed before this change\.\n- Untested: NOT TESTED/,
  );
  expect(written.indexOf("=== Broke it")).toBeLessThan(written.indexOf("=== Good"));
  expect(written).toContain("$ npm test\nboom");
  expect(written).toContain("Review:\nChecked Good.");
  expect(JSON.parse(text).changes[0].prBody).toContain("Done");
});

it("goes on without a change that the agent didn't make, and says why", async () => {
  const made = { ...change({}), branch: "b", diff: "+x", files: ["x"], summary: "Done", commit: "abc" };
  const left = { ...change({ title: "Left" }), branch: "c", summary: "I couldn't confirm the Node version." };
  const after = ["Left", "Earlier"].map((title) => `${title} (${left.repository})`);
  const all = [{ ...made, title: "Made", after }, left];
  const kept = JSON.parse((await runCode(KEEP_CHANGED, JSON.stringify(all), 5)).text);

  expect(kept).toEqual([all[0]]);
  await expect(runCode(KEEP_CHANGED, JSON.stringify([left]), 5)).rejects.toThrow("couldn't confirm the Node version");

  const passed = { passed: true, commands: [{ command: "npm test", passed: true, output: "" }] };
  const changes = [{ ...all[0], testsBefore: passed, tests: passed }];
  const { text } = await runCode(
    WRITE_UP,
    JSON.stringify({
      changes,
      reviews: changes,
      all,
    }),
    5,
  );
  const written = JSON.parse(text);

  expect(written.text).toMatch(/^LOOK AT THIS FIRST\n- Left: NOT MADE/);
  expect(written.text).toMatch(/=== Not made: Left \[.*\]\n\nI couldn't confirm the Node version\.$/);
  expect(written.changes).toHaveLength(1);
  // It can't wait for a pull request that there won't be.
  expect(written.changes[0].prBody).toContain(`**Merge after:** Earlier (${left.repository})\n`);
});

it("opens a change on the nearest branch below it that was made", async () => {
  const passed = { passed: true, commands: [{ command: "npm test", passed: true, output: "" }] };
  const planned = (
    title: string,
    base: string,
    commit?: string,
  ) => ({
    ...change({ title }),
    branch: `t/${title}`,
    base,
    diff: "+x",
    files: ["x"],
    summary: "Done",
    tests: passed,
    ...(commit ? { commit } : {}),
  });
  const all = [
    planned("first", "", "a1"),
    planned("second", "t/first"),
    planned("third", "t/second"),
    planned("fourth", "t/third", "a4"),
    planned("lonely", ""),
    planned("last", "t/lonely", "a6"),
  ];
  const changes = all.filter((item) => item.commit);
  const { text } = await runCode(
    WRITE_UP,
    JSON.stringify({
      changes,
      reviews: changes,
      all,
    }),
    5,
  );
  const bases = (JSON.parse(text).changes as { base: string }[]).map((item) => item.base);

  expect(bases).toEqual(["", "t/first", ""]);
});
