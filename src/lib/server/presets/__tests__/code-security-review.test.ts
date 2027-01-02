import {
  expect,
  it,
  vi,
} from "vitest";
import { codeSecurityReview } from "#lib/server/presets/code-security-review.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { runPreset } from "#lib/testing/preset-runs.ts";
import {
  gitIn,
  newGithubRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";

vi.setConfig({ testTimeout: 30_000 });

vi.mock("$app/env/private", () => ({
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
  CHROMIUM_PATH: undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

const runAgent = vi.hoisted(() => vi.fn(async (_call: { task: string }) => ({ text: "Looked.", meta: {} })));

vi.mock("#lib/server/agent", () => ({ runAgent }));

it("goes on with the other reviewers, and deletes its copy, when one or the recheck fails", async () => {
  const shop = newGithubRepository("acme/shop");
  const copies = () => gitIn(shop.folder, "worktree", "list").split("\n").length - 1;
  let copiesDuringReview = 0;

  await writeRepositories({
    repositories: [
      repositorySettings({
        name: "shop",
        folder: shop.folder,
      }),
    ],
  });
  runAgent.mockImplementation(async ({ task }) => {
    copiesDuringReview = copies();

    if (task.startsWith("Review the code.") || task.startsWith("Others reported")) {
      throw new Error("the model declined");
    }

    return { text: "Looked.", meta: {} };
  });

  const { error, outputs } = await runPreset({
    preset: codeSecurityReview,
    input: "shop",
    githubUrl: "",
  });
  const recheck = runAgent.mock.calls.map(([{ task }]) => task).at(-1);

  expect(error).toBeUndefined();
  expect(runAgent).toHaveBeenCalledTimes(4);
  expect(recheck).toContain('"Code" failed: the model declined');
  expect(recheck).toContain("Looked.");
  expect(outputs["out-report"]).toBeTruthy();
  expect(copiesDuringReview).toBe(1);
  expect(copies()).toBe(0);
});
