// The presets that need more than sample answers from the model to get to their end, with stand-ins for GitHub, Slack
// and the models, and real git repositories.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Preset } from "#lib/common/types";
import { PRESETS } from "#lib/server/presets/index.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { runPreset, startGithub } from "#lib/testing/preset-runs.ts";
import { gitIn, newGithubRepository, repositorySettings } from "#lib/testing/repositories.ts";
import type { GithubStandIn } from "#lib/testing/types.ts";

vi.mock("$app/env/private", () => ({
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
  HTTP_BLOCK_PRIVATE: false,
  HTTP_ALLOWED_HOSTS: [],
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

const { runClaude, slackMessages } = vi.hoisted(() => ({ runClaude: vi.fn(), slackMessages: [] as string[] }));

vi.mock("#lib/server/claude/client.ts", () => ({ runClaude }));
vi.mock("#lib/server/nodes/messaging/chat-webhook.ts", () => ({
  postChatMessage: async ({ text }: { text: string }) => {
    slackMessages.push(text);
  },
}));

const RUN = {
  id: 5,
  head_branch: "main",
  conclusion: "failure",
  repository: { full_name: "acme/shop" },
  head_repository: { full_name: "acme/shop" },
};
const JOBS = {
  jobs: [
    { id: 6, name: "test", conclusion: "failure", steps: [{ name: "Run tests", conclusion: "failure" }] },
    { id: 7, name: "lint", conclusion: "success", steps: [] },
  ],
};

/** What GitHub answers; tests may change it. */
let replies: Record<string, unknown>;
/** What the model answers when it's asked for JSON. */
let answer: object;
let github: GithubStandIn;
let shop: ReturnType<typeof newGithubRepository>;

beforeEach(async () => {
  vi.stubEnv("SECRET_GITHUB_TOKEN", "github-test-token");
  slackMessages.length = 0;
  replies = {
    "GET /repos/acme/shop/actions/runs/5": RUN,
    "GET /repos/acme/shop/actions/runs/5/jobs": JOBS,
    "GET /repos/acme/shop/actions/jobs/6/logs": "2027-01-01T10:00:00.1234567Z expected 42, got 41\n",
    "POST /repos/acme/shop/pulls": { number: 8, html_url: "https://github.com/acme/shop/pull/8" },
    "POST /repos/acme/shop/issues": { number: 9, html_url: "https://github.com/acme/shop/issues/9" },
    "POST /repos/acme/shop/releases": { html_url: "https://github.com/acme/shop/releases/draft" },
    "GET /search/issues": { items: [{ number: 3, title: "Round", labels: [{ name: "fix" }], body: "x".repeat(2000) }] },
    "GET /advisories": [
      {
        ghsa_id: "GHSA-1",
        severity: "high",
        summary: "Bad <x>",
        html_url: "https://example.com/1",
        vulnerabilities: [],
      },
    ],
  };
  github = await startGithub(replies);
  shop = newGithubRepository("acme/shop");
  await writeRepositories({ repositories: [repositorySettings({ folder: shop.folder })] });
  runClaude.mockImplementation(async ({ config }: { config: { outputFormat?: string } }) => ({
    text: config.outputFormat === "json" ? JSON.stringify(answer) : 'It "works".\nFor @ann.',
    meta: {},
  }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  github.close();
});

const run = (
  id: string,
  input: string,
  approve?: (message: string) => boolean,
) => {
  const preset = PRESETS.find((candidate): candidate is Preset => candidate.id === `preset-${id}`)!;
  return runPreset({
    preset,
    input,
    githubUrl: github.url,
    approve,
  });
};

const branches = () => gitIn(shop.folder, "branch", "--format=%(refname:short)");

describe("Fix failing CI", () => {
  const ADDRESS = "https://github.com/acme/shop/actions/runs/5/job/6?pr=1";

  beforeEach(() => {
    answer = { fixable: true, cause: "The answer is off.", title: "Fix the answer", instructions: "Make it 42." };
  });

  it("opens a pull request into the branch that failed", async () => {
    const { outputs, error, asked } = await run("fix-failing-ci", ADDRESS);

    expect(error).toBeUndefined();
    expect(outputs["log-ends"]).toBe("expected 42, got 41\n");
    expect(asked).toHaveLength(1);

    const [{ body }] = github.posted;

    expect(body).toMatchObject({
      title: "Fix the answer",
      base: "main",
      draft: true,
    });
    expect(body.head).toMatch(/^fix-ci-5-/);
    expect(body.body).toContain("Fixes https://github.com/acme/shop/actions/runs/5.");
    expect(outputs["out-links"]).toContain("[Fix the answer](https://github.com/acme/shop/pull/8)");
    expect(branches()).toBe("main");
  });

  it("only explains a failure that isn't in the code", async () => {
    answer = { ...answer, fixable: false, cause: "The registry was down." };

    const { outputs, asked } = await run("fix-failing-ci", ADDRESS);

    expect(outputs["out-cause"]).toBe("The registry was down.");
    expect(asked).toEqual([]);
  });

  it("stops when nothing failed, and for a fork's branch", async () => {
    replies["GET /repos/acme/shop/actions/runs/5/jobs"] = { jobs: [JOBS.jobs[1]] };
    replies["GET /repos/acme/shop/actions/runs/5"] = { ...RUN, conclusion: "success" };
    expect((await run("fix-failing-ci", ADDRESS)).outputs["out-no-failure"]).toContain("Its result is: success");

    replies["GET /repos/acme/shop/actions/runs/5"] = { ...RUN, head_repository: { full_name: "eve/shop" } };
    expect((await run("fix-failing-ci", ADDRESS)).error).toContain("a fork (eve/shop)");
  });
});

describe.each(["dependency-updates", "docs-check", "missing-tests"])("%s", (id) => {
  const change = (title: string) => ({ title, instructions: `Do "${title}".`, testPlan: "" });

  it("opens a pull request for each change, and leaves the repository as it was", async () => {
    answer = { summary: "Two things.", changes: [change("First"), change("Second")] };

    const { error } = await run(id, "acme/shop");

    expect(error).toBeUndefined();

    // One preset takes only one change, however many the model plans.
    const titles = github.posted.map(({ body }) => body.title);

    expect(titles).toEqual(id === "docs-check" ? ["First"] : ["First", "Second"]);
    expect(github.posted.every(({ body }) => body.base === "main")).toBe(true);
    expect(branches()).toBe("main");
    expect(gitIn(shop.folder, "worktree", "list").split("\n")).toHaveLength(1);
  });

  it("says why when there's nothing to do", async () => {
    answer = { summary: "All is well.", changes: [] };

    const { outputs, asked } = await run(id, "shop");

    expect(outputs["out-nothing"]).toBe("All is well.");
    expect(asked).toEqual([]);
  });
});

describe("Code security review", () => {
  it("has agents that only read, and ask one service", () => {
    const review = PRESETS.find(({ id }) => id === "preset-code-security-review")!;
    const agents = review.nodes.flatMap(({ data }) => (data.kind === "agent" ? [data.config] : []));

    expect(agents).toHaveLength(4);
    for (const agent of agents) {
      expect(agent).toMatchObject({
        editFiles: false,
        runTests: false,
      });
      expect(agent.httpTool ? agent.allowedHosts : "api.osv.dev").toBe("api.osv.dev");
    }
  });
});

describe("Security advisory watch", () => {
  const match = (advisory: string) => ({ id: advisory, why: "You use it.", action: "Update." });

  it("posts only advisories that exist", async () => {
    answer = { matches: [match("GHSA-1"), match("GHSA-made-up")] };

    const { error } = await run("security-advisories", "npm: x");

    expect(error).toBeUndefined();
    expect(slackMessages).toEqual([
      "*Security advisories that may affect you* (1)\n\n• *high* <https://example.com/1|Bad &lt;x&gt;>\n    \n    You use it. Update.",
    ]);
  });

  it("posts nothing when none match", async () => {
    answer = { matches: [] };
    expect((await run("security-advisories", "npm: x")).outputs["out-none"]).toBeTruthy();
    expect(slackMessages).toEqual([]);
  });
});

describe("Release notes", () => {
  it("saves the approved notes as a draft, quotes and all", async () => {
    const { outputs, error } = await run("release-notes", "acme/shop\n2027-01-01\nv1.2.0");

    expect(error).toBeUndefined();
    expect(JSON.parse(outputs.pulls)[0].text).toHaveLength(600);
    expect(github.posted).toEqual([
      {
        path: "/repos/acme/shop/releases",
        body: { tag_name: "v1.2.0", name: "v1.2.0", draft: true, body: 'It "works".\nFor @ann.' },
      },
    ]);
    expect(outputs["out-release"]).toBe("https://github.com/acme/shop/releases/draft");
  });

  it("saves nothing when they're rejected, or the input is wrong", async () => {
    await run("release-notes", "acme/shop\n2027-01-01\nv1.2.0", () => false);
    expect((await run("release-notes", "acme/shop\nlast week\nv1")).error).toContain("Enter three lines");
    expect(github.posted).toEqual([]);
  });
});

describe("Meeting notes to tickets", () => {
  beforeEach(() => {
    answer = { items: [{ title: "Fix rounding", details: "Ask @ann.", owner: "Ann", due: "Friday" }] };
  });

  it("opens an issue for each action item", async () => {
    const { outputs, asked } = await run("meeting-tickets", "acme/shop\nAnn fixes rounding by Friday.");

    expect(asked[0]).toContain("1. Fix rounding\nAsk @\u200bann.\n\nOwner: Ann\n\nDue: Friday");
    expect(github.posted).toMatchObject([{ path: "/repos/acme/shop/issues", body: { title: "Fix rounding" } }]);
    expect(outputs["out-links"]).toBe("- [Fix rounding](https://github.com/acme/shop/issues/9)");
  });

  it("opens none when the list is rejected", async () => {
    await run("meeting-tickets", "acme/shop\nAnn fixes rounding.", () => false);
    expect(github.posted).toEqual([]);
  });
});
