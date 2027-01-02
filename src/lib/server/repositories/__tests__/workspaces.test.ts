import { existsSync } from "node:fs";
import {
  readFile,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import {
  catchUp,
  prepareWorkspace,
  removeWorkspace,
} from "#lib/server/repositories/workspaces.ts";
import {
  commitWorkspace,
  diffOf,
  pushWorkspace,
} from "#lib/server/repositories/workspace-changes.ts";
import { findWorkspace } from "#lib/server/repositories/workspace-records.ts";
import { listRepositories } from "#lib/server/repositories/remotes.ts";
import { testWorkspace } from "#lib/server/repositories/workspace-commands.ts";
import {
  gitIn,
  newGithubRepository,
  newRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";

const signal = new AbortController().signal;
const quiet = () => {};

let mine: string;
let remote: string;

beforeEach(async () => {
  ({ folder: mine, remote } = newRepository());
  await writeRepositories({ repositories: [repositorySettings({ folder: mine })] });
});

const prepare = (
  branch: string,
  base = "",
) =>
  prepareWorkspace({
    repository: "shop",
    branch,
    base,
    signal,
    onProgress: quiet,
  });

const answer = (
  { folder }: Workspace,
  text: string,
) => writeFile(path.join(folder, "answer.txt"), text);

describe("a worktree of a person's own copy", () => {
  it("goes from branch to push without touching their files, branches or uncommitted changes", async () => {
    await writeFile(path.join(mine, "answer.txt"), "my unfinished work\n");
    await writeFile(path.join(mine, "notes.txt"), "mine\n");
    const before = gitIn(mine, "status", "--porcelain=v2", "--branch");

    const workspace = await prepare("fix/answer");

    expect(await readFile(path.join(workspace.folder, "answer.txt"), "utf8")).toBe("41\n");
    expect(existsSync(path.join(workspace.folder, "notes.txt"))).toBe(false);

    await answer(workspace, "42\n");
    await writeFile(path.join(workspace.folder, "new.txt"), "new\n");

    const { diff, files } = await diffOf(workspace, signal);

    expect(files).toEqual(["answer.txt", "new.txt"]);
    expect(diff).toContain("-41\n+42");

    const commit = await commitWorkspace(workspace, "Fix the answer\n\n# 1 thing", signal);

    expect(await pushWorkspace(workspace, signal)).toBe(commit);
    expect(gitIn(remote, "rev-parse", "fix/answer")).toBe(commit);
    expect(gitIn(remote, "log", "-1", "--format=%B", "fix/answer")).toBe("Fix the answer\n\n# 1 thing");

    expect(gitIn(mine, "status", "--porcelain=v2", "--branch")).toBe(before);

    // Everything was pushed, so nothing is lost when the branch goes too.
    expect(await removeWorkspace(await findWorkspace(workspace.id), signal)).toEqual({ keptBranch: false });
    expect(existsSync(workspace.folder)).toBe(false);
    expect(gitIn(mine, "branch", "--format=%(refname:short)")).toBe("main");
    expect(gitIn(mine, "for-each-ref", "refs/tributary")).toBe("");
  });

  it("starts from the remote's newest commit, not the copy's", async () => {
    const other = await prepare("first");

    await answer(other, "newer\n");
    await commitWorkspace(other, "Newer", signal);
    gitIn(other.folder, "push", "--quiet", remote, "HEAD:main");

    const workspace = await prepare("second");

    expect(await readFile(path.join(workspace.folder, "answer.txt"), "utf8")).toBe("newer\n");
  });

  it("keeps a branch whose commits weren't pushed", async () => {
    const workspace = await prepare("unpushed");

    await answer(workspace, "42\n");
    await commitWorkspace(workspace, "Fix", signal);

    expect(await removeWorkspace(workspace, signal)).toEqual({ keptBranch: true });
    expect(gitIn(mine, "log", "-1", "--format=%s", "unpushed")).toBe("Fix");
  });

  it("doesn't run the repository's hooks", async () => {
    const marker = path.join(mine, "hook-ran");
    for (const hook of ["post-checkout", "pre-commit", "pre-push"]) {
      await writeFile(path.join(mine, ".git/hooks", hook), `#!/bin/sh\ntouch "${marker}"\n`, { mode: 0o755 });
    }

    const workspace = await prepare("hooks");

    await answer(workspace, "42\n");
    await commitWorkspace(workspace, "Fix", signal);
    await pushWorkspace(workspace, signal);

    expect(existsSync(marker)).toBe(false);
  });
});

describe("a clone of the app's own", () => {
  it("is made from the address, and used again", async () => {
    await writeRepositories({ repositories: [repositorySettings({ remote: `file://${remote}` })] });

    const first = await prepare("one");
    const second = await prepare("two");

    expect(first.repositoryFolder).toBe(second.repositoryFolder);
    expect(first.repositoryFolder).toContain(process.env.REPOSITORIES_DIR);
    expect(first).toMatchObject({
      base: "main",
      defaultBranch: "main",
    });
    expect(await readFile(path.join(second.folder, "answer.txt"), "utf8")).toBe("41\n");
  });
});

describe("a repository named by where its folder came from", () => {
  const prepareNamed = (repository: string) =>
    prepareWorkspace({
      repository,
      branch: "",
      base: "",
      signal,
      onProgress: quiet,
    });

  it("is found by owner/name or address, when only one folder has it", async () => {
    const { folder } = newGithubRepository("acme/shop");
    const settings = repositorySettings({
      name: "store",
      folder,
    });

    await writeRepositories({ repositories: [settings, repositorySettings({ folder: mine })] });

    for (const wanted of ["Acme/Shop", "https://github.com/acme/shop.git"]) {
      expect((await prepareNamed(wanted)).repository).toBe("store");
    }

    await expect(prepareNamed("acme/other")).rejects.toThrow("acme/other");

    await writeRepositories({ repositories: [settings, { ...settings, name: "store-again" }] });
    await expect(prepareNamed("acme/shop")).rejects.toThrow("acme/shop");
  });
});

describe("branches", () => {
  it.each([
    ["main", "need a branch of their own"],
    ["--force", "can't be a branch's name"],
    ["a b", "can't be a branch's name"],
    ["a..b", "can't be a branch's name"],
  ])("refuses %s", async (branch, message) => {
    await expect(prepare(branch)).rejects.toThrow(message);
  });

  it("refuses one that exists here or on the remote", async () => {
    gitIn(mine, "branch", "here");
    gitIn(remote, "branch", "there");

    await expect(prepare("here")).rejects.toThrow("already a branch called here");
    await expect(prepare("there")).rejects.toThrow("already a branch called there");
  });

  it("never pushes over a branch someone else made meanwhile", async () => {
    const workspace = await prepare("race");

    await answer(workspace, "42\n");
    await commitWorkspace(workspace, "Fix", signal);
    gitIn(remote, "branch", "race");

    await expect(pushWorkspace(workspace, signal)).rejects.toThrow("someone else's commits");
  });

  it("only pushes what was committed", async () => {
    const workspace = await prepare("partly");

    await expect(pushWorkspace(workspace, signal)).rejects.toThrow("nothing was committed");
    await expect(commitWorkspace(workspace, "Nothing", signal)).rejects.toThrow("nothing to commit");
    await answer(workspace, "42\n");
    await expect(pushWorkspace(workspace, signal)).rejects.toThrow("aren't committed yet");
  });

  it("builds on another worktree's branch, also when that changes later", async () => {
    const first = await prepare("step-1");
    const second = await prepare("step-2", "step-1");

    await answer(first, "42\n");
    const commit = await commitWorkspace(first, "Step 1", signal);

    const moved = await catchUp(second, signal, quiet);

    expect(moved.baseCommit).toBe(commit);
    expect(await readFile(path.join(second.folder, "answer.txt"), "utf8")).toBe("42\n");
    expect((await diffOf(moved, signal)).files).toEqual([]);

    // A worktree with changes of its own stays where it is.
    await answer(moved, "43\n");
    await answer(first, "44\n");
    await commitWorkspace(first, "More", signal);
    expect(await catchUp(moved, signal, quiet)).toEqual(moved);
  });
});

describe("commands", () => {
  it("tests the changes, and puts back what the tests leave behind", async () => {
    const workspace = await prepare("tested");
    const before = await testWorkspace(workspace, signal, quiet);

    expect(before.passed).toBe(false);
    expect(before.commands).toMatchObject([{ command: "node test.cjs", exitCode: 1, output: "the answer is 41\n" }]);

    await answer(workspace, "42\n");

    expect((await testWorkspace(workspace, signal, quiet)).passed).toBe(true);
    expect((await diffOf(workspace, signal)).files).toEqual(["answer.txt"]);
  });

  it("removes the worktree when a setup command fails, and says why", async () => {
    const setupCommands = [`node -e "console.log('no network'); process.exit(3)"`];

    await writeRepositories({
      repositories: [
        repositorySettings({
          folder: mine,
          setupCommands,
        }),
      ],
    });

    await expect(prepare("setup")).rejects.toThrow(/failed:\nno network/);
    expect(gitIn(mine, "worktree", "list").split("\n")).toHaveLength(1);
    expect(gitIn(mine, "branch", "--list", "setup")).toBe("");
  });

  it("get neither the app's secrets nor its shell's", async () => {
    Object.assign(process.env, {
      SECRET_TEST_TOKEN: "secret-value",
      OPENAI_API_KEY: "shell-key",
    });
    const testCommands = [`node -e "console.log(JSON.stringify(process.env))"`];

    await writeRepositories({
      repositories: [
        repositorySettings({
          folder: mine,
          testCommands,
        }),
      ],
    });

    const { commands } = await testWorkspace(await prepare("env"), signal, quiet);

    expect(commands[0].output).toContain('"CI":"1"');
    expect(commands[0].output).not.toMatch(/secret-value|shell-key/);
  });

  it("end with the run, and so does what they started", async () => {
    const script = `const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
require("node:fs").writeFileSync(process.argv[2], String(child.pid));
setInterval(() => {}, 1000);`;
    const scriptFile = path.join(path.dirname(mine), "slow.cjs");
    const pidFile = path.join(path.dirname(mine), "pid");

    await writeFile(scriptFile, script);
    const testCommands = [`node ${scriptFile} ${pidFile}`];

    await writeRepositories({
      repositories: [
        repositorySettings({
          folder: mine,
          testCommands,
        }),
      ],
    });
    const workspace = await prepare("cancelled");
    const controller = new AbortController();
    const testing = testWorkspace(workspace, controller.signal, quiet);

    await expect.poll(() => existsSync(pidFile) && readFile(pidFile, "utf8")).toMatch(/^\d+$/);
    controller.abort(new Error("Run cancelled."));
    await expect(testing).rejects.toThrow("Run cancelled.");

    const pid = Number(await readFile(pidFile, "utf8"));

    await expect.poll(() => isRunning(pid)).toBe(false);
  });
});

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("a copy to read", () => {
  it("has the files, but no branch, setup or way to commit", async () => {
    const setupCommands = [`node -e "process.exit(1)"`];

    await writeRepositories({
      repositories: [
        repositorySettings({
          folder: mine,
          setupCommands,
        }),
      ],
    });
    const copy = await prepare("");

    expect(await readFile(path.join(copy.folder, "answer.txt"), "utf8")).toBe("41\n");
    expect(gitIn(mine, "branch", "--format=%(refname:short)")).toBe("main");

    await answer(copy, "42\n");
    await expect(commitWorkspace(copy, "Fix", signal)).rejects.toThrow("only for reading");
    await expect(pushWorkspace(copy, signal)).rejects.toThrow("only for reading");

    expect(await removeWorkspace(copy, signal)).toEqual({ keptBranch: false });
    expect(existsSync(copy.folder)).toBe(false);
  });

  it("is deleted after a day when its run didn't, unlike a branch's", async () => {
    const copy = await prepare("");
    const branch = await prepare("kept");

    vi.useFakeTimers({
      toFake: ["Date"],
      now: Date.now() + 25 * 60 * 60 * 1000,
    });
    try {
      await prepare("later");
    } finally {
      vi.useRealTimers();
    }

    expect(existsSync(copy.folder)).toBe(false);
    expect(existsSync(branch.folder)).toBe(true);
  });
});

it("without test commands nothing counts as passed", async () => {
  await writeRepositories({
    repositories: [
      repositorySettings({
        folder: mine,
        testCommands: [],
      }),
    ],
  });

  expect(await testWorkspace(await prepare("untested"), signal, quiet)).toEqual({
    passed: false,
    commands: [],
  });
});

it("lists what's set up", async () => {
  await writeRepositories({
    repositories: [
      repositorySettings({ folder: mine }),
      repositorySettings({
        name: "API",
        remote: "git@gitlab.com:Acme/tools/API.git",
        testCommands: [],
      }),
    ],
  });

  expect(await listRepositories(signal)).toEqual([
    { repository: "shop", project: "", address: remote, provider: "", folder: mine, hasTests: true },
    {
      repository: "API",
      project: "Acme/tools/API",
      address: "git@gitlab.com:Acme/tools/API.git",
      provider: "gitlab",
      folder: "",
      hasTests: false,
    },
  ]);
});

describe("findWorkspace", () => {
  it("takes an id or a node's output, and nothing that could be another path", async () => {
    const { id } = await prepare("found");

    expect((await findWorkspace(id)).id).toBe(id);
    expect(
      (
        await findWorkspace(
          JSON.stringify({
            title: "x",
            workspace: id,
          }),
        )
      ).id,
    ).toBe(id);
    for (const text of ["", "../../etc/passwd", '{"workspace":"../x-00000000"}', "{}", "[1]"]) {
      await expect(findWorkspace(text)).rejects.toThrow("Enter the output of the node that prepared");
    }

    await expect(findWorkspace("shop-00000000")).rejects.toThrow("is gone");
  });
});

it("says when a folder has no repository", async () => {
  const folder = path.join(path.dirname(mine), "link");

  await symlink(path.join(path.dirname(mine), "missing"), folder);
  await writeRepositories({ repositories: [repositorySettings({ folder })] });

  await expect(prepare("x")).rejects.toThrow("There's no git repository in");
});
