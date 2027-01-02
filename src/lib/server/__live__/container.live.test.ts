// Runs a repository's commands in real containers. Needs Docker, like the other live tests.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  expect,
  it,
  vi,
} from "vitest";
import type { RepositorySettings } from "#lib/common/types";
import { containerHome } from "#lib/server/repositories/container.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { diffOf } from "#lib/server/repositories/workspace-changes.ts";
import { prepareWorkspace, removeWorkspace } from "#lib/server/repositories/workspaces.ts";
import { testWorkspace } from "#lib/server/repositories/workspace-commands.ts";
import { newRepository, repositorySettings } from "#lib/testing/repositories.ts";

// Starting containers takes a while on a busy machine, and one test waits 3 seconds for a blocked request.
vi.setConfig({ testTimeout: 30_000 });

const IMAGE = "node:24-alpine";
const signal = AbortSignal.timeout(300_000);
const quiet = () => {};

const containers = () =>
  execFileSync("docker", ["ps", "--quiet", "--filter", "name=^tributary-[0-9a-f]{16}$"], { encoding: "utf8" });

/** A worktree whose test command runs this script. */
async function prepare(
  script: string,
  settings: Partial<RepositorySettings> = {},
): Promise<Workspace> {
  const { folder } = newRepository();

  await writeRepositories({
    repositories: [
      repositorySettings({
        folder,
        image: IMAGE,
        testCommands: ["node check.cjs"],
        ...settings,
      }),
    ],
  });
  const workspace = await prepareWorkspace({
    repository: "shop",
    branch: "in-container",
    base: "",
    signal,
    onProgress: quiet,
  });

  await writeFile(path.join(workspace.folder, "check.cjs"), script);

  return workspace;
}

/** Runs the script and returns what it printed as JSON. */
async function answerOf(workspace: Workspace): Promise<unknown> {
  const { commands } = await testWorkspace(workspace, signal, quiet);
  return JSON.parse(commands[0].output);
}

it("keeps this machine's files, secrets and network out of reach", async () => {
  process.env.SECRET_IN_APP = "secret-value";

  const outside = path.join(path.dirname((await prepare("")).folder), "outside.txt");

  await writeFile(outside, "mine");
  const workspace = await prepare(`const fs = require("node:fs");
const tried = (work) => { try { work(); return "done"; } catch (error) { return error.code; } };
fetch("http://1.1.1.1", { signal: AbortSignal.timeout(3000) }).then(() => "reached", () => "none").then((network) =>
  console.log(JSON.stringify({
    network,
    outside: tried(() => fs.readFileSync(${JSON.stringify(outside)})),
    git: tried(() => fs.writeFileSync(".git", "gitdir: /tmp/evil")),
    removeGit: tried(() => fs.unlinkSync(".git")),
    moveGit: tried(() => fs.renameSync(".git", "old")),
    docker: fs.existsSync("/var/run/docker.sock"),
    secret: JSON.stringify(process.env).includes("secret-value"),
    user: process.getuid(),
  })));`);

  expect(await answerOf(workspace)).toEqual({
    network: "none",
    outside: "ENOENT",
    git: "EROFS",
    removeGit: "EBUSY",
    moveGit: "EBUSY",
    docker: false,
    secret: false,
    user: process.getuid?.(),
  });
});

it("shares what setup installs with the tests, leaves files the person owns, and cleans up after itself", async () => {
  const workspace = await prepare(
    `const fs = require("node:fs");
console.log(JSON.stringify(fs.readFileSync(process.env.HOME + "/tool.txt", "utf8") + fs.readFileSync("made.txt", "utf8")));`,
    {
      setupCommands: [
        `node -e "const fs = require('fs'); fs.writeFileSync(process.env.HOME + '/tool.txt', 'a'); fs.writeFileSync('made.txt', 'b')"`,
      ],
    },
  );

  expect(await answerOf(workspace)).toBe("ab");
  expect(statSync(path.join(workspace.folder, "made.txt")).uid).toBe(process.getuid?.());
  expect((await diffOf(workspace, signal)).files).toEqual(["check.cjs", "made.txt"]);

  await removeWorkspace(workspace, signal);
  expect(existsSync(containerHome(workspace.folder))).toBe(false);
});

it("ends the container when the run is cancelled", async () => {
  const workspace = await prepare("setInterval(() => {}, 1000)");
  const controller = new AbortController();
  const testing = testWorkspace(workspace, controller.signal, quiet);
  const cancelled = expect(testing).rejects.toThrow("Run cancelled.");

  await expect.poll(containers, { timeout: 20_000 }).not.toBe("");
  controller.abort(new Error("Run cancelled."));
  await cancelled;
  expect(containers()).toBe("");
});

it("says when the image doesn't have the program", async () => {
  const workspace = await prepare("", { testCommands: ["no-such-program --version"] });

  await expect(testWorkspace(workspace, signal, quiet)).rejects.toThrow(/Couldn't run "no-such-program --version"/);
});
