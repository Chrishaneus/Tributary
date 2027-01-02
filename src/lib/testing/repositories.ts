// Real git repositories for tests: a remote with one commit, and the settings that point at it.
import type { RepositorySettings } from "#lib/common/types";
import { newFolder } from "#lib/testing/test-folder.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const IDENTITY = ["-c", "user.name=Tester", "-c", "user.email=tester@example.com"];

/** Runs git in a folder and returns what it printed. */
export const gitIn = (
  folder: string,
  ...args: string[]
) =>
  execFileSync("git", [...IDENTITY, ...args], {
    cwd: folder,
    encoding: "utf8",
  }).trim();

/** Passes when answer.txt says 42, and leaves a file behind, as test runners do. */
const TEST_SCRIPT = `const fs = require("node:fs");
fs.writeFileSync("report.txt", "left behind");
const answer = fs.readFileSync("answer.txt", "utf8").trim();
console.log("the answer is " + answer);
process.exit(answer === "42" ? 0 : 1);
`;

/** A person's copy of a repository, and the bare remote it came from. */
export function newRepository(): {
  folder: string;
  remote: string;
} {
  const parent = newFolder();
  const folder = path.join(parent, "mine");
  const remote = path.join(parent, "remote.git");

  mkdirSync(folder);
  gitIn(folder, "init", "--quiet", "--initial-branch=main");
  writeFileSync(path.join(folder, "answer.txt"), "41\n");
  writeFileSync(path.join(folder, "test.cjs"), TEST_SCRIPT);
  gitIn(folder, "add", "--all");
  gitIn(folder, "commit", "--quiet", "--message", "Start");
  gitIn(parent, "clone", "--quiet", "--bare", folder, remote);
  gitIn(folder, "remote", "add", "origin", remote);
  // Worktrees take the repository's identity, so commits work on machines without one.
  gitIn(folder, "config", "user.name", "Tester");
  gitIn(folder, "config", "user.email", "tester@example.com");

  return { folder, remote };
}

export const repositorySettings = (settings: Partial<RepositorySettings>): RepositorySettings => ({
  name: "shop",
  remote: "",
  folder: "",
  defaultBranch: "",
  tokenSecret: "",
  setupCommands: [],
  testCommands: ["node test.cjs"],
  updateCommands: [],
  image: "",
  testNetwork: false,
  timeoutMinutes: 1,
  ...settings,
});

/**
 * Like newRepository, but git takes it for one on GitHub (or another server): its address is
 * https://github.com/<project>.git, and the folder's settings send git to the local remote instead.
 */
export function newGithubRepository(
  project: string,
  server = "https://github.com",
): {
  folder: string;
  remote: string;
  address: string;
} {
  const { folder, remote } = newRepository();
  const address = `${server}/${project}.git`;

  gitIn(folder, "remote", "set-url", "origin", address);
  gitIn(folder, "config", `url.${remote}.insteadOf`, address);

  return { folder, remote, address };
}
