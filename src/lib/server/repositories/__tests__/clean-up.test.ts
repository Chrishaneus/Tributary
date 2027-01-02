import { removeOldWorkspaces } from "#lib/server/repositories/clean-up.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { commitWorkspace, pushWorkspace } from "#lib/server/repositories/workspace-changes.ts";
import { findWorkspace } from "#lib/server/repositories/workspace-records.ts";
import { prepareWorkspace } from "#lib/server/repositories/workspaces.ts";
import {
  gitIn,
  newRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";
import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  vi,
} from "vitest";

const DAY_MS = 24 * 60 * 60 * 1000;
const signal = new AbortController().signal;
const start = Date.now();

let mine: string;

beforeEach(async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  ({ folder: mine } = newRepository());
  await writeRepositories({ repositories: [repositorySettings({ folder: mine })] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const prepare = (branch: string) =>
  prepareWorkspace({
    repository: "shop",
    branch,
    base: "",
    signal,
    onProgress: () => {},
  });

const afterDays = (days: number) =>
  vi.useFakeTimers({
    toFake: ["Date"],
    now: start + days * DAY_MS,
  });

const branches = () => gitIn(mine, "branch", "--format=%(refname:short)").split("\n");

it("removes what no run has used for two weeks, and keeps every change on its branch", async () => {
  const untouched = await prepare("untouched");
  const unfinished = await prepare("unfinished");
  const pushed = await prepare("pushed");

  await writeFile(path.join(unfinished.folder, "answer.txt"), "42\n");
  await writeFile(path.join(unfinished.folder, "new.txt"), "new\n");
  await writeFile(path.join(pushed.folder, "answer.txt"), "42\n");
  await commitWorkspace(pushed, "Fix", signal);
  await pushWorkspace(pushed, signal);

  afterDays(13);
  await removeOldWorkspaces();
  expect([untouched, unfinished, pushed].every(({ folder }) => existsSync(folder))).toBe(true);

  afterDays(15);
  await removeOldWorkspaces();
  expect([untouched, unfinished, pushed].some(({ folder }) => existsSync(folder))).toBe(false);
  expect(branches()).toEqual(["main", "unfinished"]);
  expect(gitIn(mine, "show", "unfinished:answer.txt")).toBe("42");
  expect(gitIn(mine, "show", "unfinished:new.txt")).toBe("new");
  await expect(findWorkspace(unfinished.id)).rejects.toThrow("is gone");
});

it("counts from the last time a run used it", async () => {
  const workspace = await prepare("waiting");

  afterDays(10);
  await findWorkspace(workspace.id);
  afterDays(20);
  await removeOldWorkspaces();
  expect(existsSync(workspace.folder)).toBe(true);

  afterDays(25);
  await removeOldWorkspaces();
  expect(existsSync(workspace.folder)).toBe(false);
});

it("removes copies to read after a day", async () => {
  const copy = await prepare("");

  afterDays(2);
  await removeOldWorkspaces();
  expect(existsSync(copy.folder)).toBe(false);
});

it("leaves one whose changes it can't keep, and goes on with the others", async () => {
  const detached = await prepare("detached");
  const other = await prepare("other");

  gitIn(detached.folder, "checkout", "--quiet", "--detach");
  gitIn(detached.folder, "commit", "--quiet", "--allow-empty", "--message", "Only here");

  afterDays(15);
  await removeOldWorkspaces();
  expect(existsSync(detached.folder)).toBe(true);
  expect(existsSync(other.folder)).toBe(false);
});

it("leaves a worktree whose repository was moved", async () => {
  const workspace = await prepare("moved");

  await writeFile(path.join(workspace.folder, "answer.txt"), "42\n");
  await rename(mine, `${mine}-elsewhere`);

  afterDays(15);
  await removeOldWorkspaces();
  expect(existsSync(path.join(workspace.folder, "answer.txt"))).toBe(true);
});
