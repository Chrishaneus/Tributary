// Worktrees for changes. Each has its own folder and branch, so the files and uncommitted changes in a
// person's own copy of the repository aren't touched; the repository itself does gain the branch.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, stat, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { RepositorySettings } from "#lib/common/types";
import { runCommands } from "#lib/server/repositories/commands.ts";
import { containerHome } from "#lib/server/repositories/container.ts";
import { git, gitSucceeds } from "#lib/server/repositories/git.ts";
import {
  findRepository,
  isSameRepository,
  projectOf,
  publicAddress,
  readRepositories,
} from "#lib/server/repositories/store.ts";
import type {
  CommandResult,
  ListedRepository,
  NewWorkspace,
  Remote,
  Workspace,
} from "#lib/server/repositories/types.ts";
import { serverOf } from "#lib/server/nodes/git";
import { requireSecret } from "#lib/server/security";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";

const WORKSPACE_ID = /^[\w.-]+-[0-9a-f]{8}$/;
const CLEAN_UP_TIMEOUT_MS = 60_000;

/** Where the app keeps its clones and worktrees. REPOSITORIES_DIR overrides it. */
const root = () => dataPath("REPOSITORIES_DIR", "data/repositories");
const workspacesFolder = () => path.join(root(), "workspaces");
const recordFile = (id: string) => path.join(workspacesFolder(), `${id}.json`);

/** How long a copy made only for reading is kept, in case the run that made it stopped before removing it. */
const READING_COPY_MS = 24 * 60 * 60 * 1000;

/** Changes to one repository's branches and worktrees happen one after the other. */
const queues = new Map<string, Promise<unknown>>();

function inTurn<T>(
  folder: string,
  work: () => Promise<T>,
): Promise<T> {
  const turn = (queues.get(folder) ?? Promise.resolve()).then(work, work);
  const settled = turn.catch(() => {});

  queues.set(folder, settled);
  void settled.then(() => {
    if (queues.get(folder) === settled) {
      queues.delete(folder);
    }
  });

  return turn;
}

/** The repository's folder: the person's own copy, or the app's clone, made here (still empty) the first time. */
export async function repositoryFolder(
  {
    name,
    folder,
  }: RepositorySettings,
  signal: AbortSignal,
): Promise<string> {
  if (folder) {
    const own = folder.replace(/^~(?=\/)/, os.homedir());
    const isRepository = await gitSucceeds({
      args: ["rev-parse", "--git-dir"],
      cwd: own,
      signal,
    }).catch(() => false);
    if (!isRepository) {
      throw new Error(`There's no git repository in ${folder}, or git isn't installed.`);
    }

    return own;
  }

  const clone = path.join(root(), "clones", `${name.toLowerCase()}.git`);

  await mkdir(clone, { recursive: true });
  await git({
    args: ["init", "--quiet", "--bare"],
    cwd: clone,
    signal,
  });

  return clone;
}

/** The address of a folder's "origin", or nothing when it has none. */
async function remoteAddress(
  cwd: string,
  signal: AbortSignal,
): Promise<string> {
  const call = { args: ["config", "remote.origin.url"], cwd, signal };
  return (await gitSucceeds(call)) ? (await git(call)).trim() : "";
}

/** Where a repository is fetched from and pushed to. Its address is empty for a folder without a remote. */
export async function remoteOf(
  {
    remote,
    tokenSecret,
  }: RepositorySettings,
  cwd: string,
  signal: AbortSignal,
): Promise<Remote> {
  return {
    address: remote || (await remoteAddress(cwd, signal)),
    token: tokenSecret ? requireSecret(tokenSecret, "repository token") : "",
  };
}

/** The commit a branch has on the remote, or nothing when it isn't there. */
async function remoteCommit({
  branch,
  remote,
  cwd,
  signal,
}: {
  branch: string;
  remote: Remote;
  cwd: string;
  signal: AbortSignal;
}): Promise<string> {
  const listed = await git({
    args: ["ls-remote", "--", remote.address, `refs/heads/${branch}`],
    cwd,
    signal,
    remote,
  });

  return listed.split(/\s/)[0];
}

/** The branch changes start from unless told otherwise: the settings', the remote's, or the one checked out. */
export async function defaultBranchOf({
  settings,
  remote,
  cwd,
  signal,
}: {
  settings: RepositorySettings;
  remote: Remote;
  cwd: string;
  signal: AbortSignal;
}): Promise<string> {
  if (settings.defaultBranch) {
    return settings.defaultBranch;
  }

  if (!remote.address) {
    return (
      await git({
        args: ["symbolic-ref", "--short", "HEAD"],
        cwd,
        signal,
      })
    ).trim();
  }

  const listed = await git({
    args: ["ls-remote", "--symref", "--", remote.address, "HEAD"],
    cwd,
    signal,
    remote,
  });
  const [, branch] = listed.match(/^ref: refs\/heads\/(\S+)\s+HEAD$/m) ?? [];
  if (!branch) {
    throw new Error("The remote doesn't say what its default branch is. Enter it in the repository's settings.");
  }

  return branch;
}

/** Every worktree and copy the app has made and not removed yet. */
export async function workspaces(): Promise<Workspace[]> {
  const files = await readdir(workspacesFolder()).catch(() => []);
  const records = files.filter((file) => file.endsWith(".json") && WORKSPACE_ID.test(file.slice(0, -5)));

  return Promise.all(
    records.map(async (file) => JSON.parse(await readFile(path.join(workspacesFolder(), file), "utf8")) as Workspace),
  );
}

const save = (workspace: Workspace) =>
  writeFileWhole(recordFile(workspace.id), JSON.stringify(workspace, null, 2) + "\n");

/** When a run last used a workspace: its record's file is touched each time. */
export const lastUsed = async ({ id }: Workspace): Promise<number> => (await stat(recordFile(id))).mtimeMs;

/** Finds a workspace by its id, or by what an earlier Local repository node put out, which has it. */
export async function findWorkspace(text: string): Promise<Workspace> {
  const trimmed = text.trim();
  let id = trimmed;
  if (trimmed.startsWith("{")) {
    try {
      id = String((JSON.parse(trimmed) as { workspace?: unknown }).workspace);
    } catch {
      id = "";
    }
  }

  // The id becomes part of a path, so nothing else may get through.
  if (!WORKSPACE_ID.test(id)) {
    throw new Error(
      'Enter the output of the node that prepared the repository, such as {{node.prepare}}, as "Worktree".',
    );
  }

  const record = await readFile(recordFile(id), "utf8").catch(() => null);
  if (record === null) {
    throw new Error(`The worktree ${id} is gone. Prepare the repository again.`);
  }

  const now = new Date();

  // Keeps it from being cleaned up as unused.
  await utimes(recordFile(id), now, now);

  return JSON.parse(record) as Workspace;
}

/** The commit to start from: another worktree's branch, so changes can build on each other, or the remote's newest. */
async function startingCommit({
  base,
  id,
  remote,
  cwd,
  signal,
}: {
  base: string;
  id: string;
  remote: Remote;
  cwd: string;
  signal: AbortSignal;
}): Promise<string> {
  const isOurs = (await workspaces()).some((other) => other.branch === base && other.repositoryFolder === cwd);
  if (isOurs || !remote.address) {
    return (
      await git({
        args: ["rev-parse", "--verify", `refs/heads/${base}^{commit}`],
        cwd,
        signal,
      })
    ).trim();
  }

  // Into a name of its own, so the person's branches and "origin/…" stay as they are.
  const fetched = `refs/tributary/${id}`;

  await git({
    args: [
      "fetch",
      "--quiet",
      "--no-tags",
      "--no-write-fetch-head",
      "--",
      remote.address,
      `+refs/heads/${base}:${fetched}`,
    ],
    cwd,
    signal,
    remote,
  });

  return (
    await git({
      args: ["rev-parse", "--verify", `${fetched}^{commit}`],
      cwd,
      signal,
    })
  ).trim();
}

async function checkNewBranch({
  branch,
  defaultBranch,
  remote,
  cwd,
  signal,
}: {
  branch: string;
  defaultBranch: string;
  remote: Remote;
  cwd: string;
  signal: AbortSignal;
}): Promise<void> {
  const isName = await gitSucceeds({
    args: ["check-ref-format", `refs/heads/${branch}`],
    cwd,
    signal,
  });
  if (!isName || branch.startsWith("-")) {
    throw new Error(`"${branch}" can't be a branch's name.`);
  }

  if (branch === defaultBranch) {
    throw new Error(`Changes need a branch of their own, not ${defaultBranch}.`);
  }

  const isHere = await gitSucceeds({
    args: ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`],
    cwd,
    signal,
  });
  if (
    isHere ||
    (remote.address &&
      (await remoteCommit({
        branch,
        remote,
        cwd,
        signal,
      })))
  ) {
    throw new Error(`There's already a branch called ${branch}. Use another name, or delete it first.`);
  }
}

/** Whether it's a copy made only for reading that was left behind by a run that stopped early. */
export const isOldCopy = ({
  branch,
  createdAt,
}: Workspace) => !branch && Date.now() - Date.parse(createdAt) > READING_COPY_MS;

async function discardOldCopies(cwd: string): Promise<void> {
  const old = (await workspaces()).filter((copy) => copy.repositoryFolder === cwd && isOldCopy(copy));
  for (const copy of old) {
    await discard(copy);
  }
}

/**
 * Makes a worktree with a new branch for one change, and runs the repository's setup commands in it; or, without
 * a branch, a copy of the files to read.
 */
export async function prepareWorkspace({
  repository,
  branch,
  base,
  signal,
  onProgress,
}: NewWorkspace): Promise<Workspace> {
  const settings = await findRepositoryOrOrigin(repository, signal);
  const cwd = await repositoryFolder(settings, signal);
  const remote = await remoteOf(settings, cwd, signal);
  const id = `${settings.name.toLowerCase()}-${randomBytes(4).toString("hex")}`;

  const workspace = await inTurn(cwd, async () => {
    const defaultBranch = await defaultBranchOf({
      settings,
      remote,
      cwd,
      signal,
    });

    await discardOldCopies(cwd);
    if (branch) {
      await checkNewBranch({
        branch,
        defaultBranch,
        remote,
        cwd,
        signal,
      });
    }

    onProgress(`Getting ${base || defaultBranch} of ${settings.name}`);

    const baseCommit = await startingCommit({
      base: base || defaultBranch,
      id,
      remote,
      cwd,
      signal,
    });
    const made: Workspace = {
      id,
      repository: settings.name,
      project: projectOf(remote.address),
      address: publicAddress(remote.address),
      branch,
      base: base || defaultBranch,
      baseCommit,
      defaultBranch,
      folder: path.join(workspacesFolder(), id),
      repositoryFolder: cwd,
      createdAt: new Date().toISOString(),
    };

    await mkdir(workspacesFolder(), { recursive: true });
    await save(made);
    try {
      await git({
        args: [
          "worktree",
          "add",
          "--quiet",
          ...(branch ? ["--no-track", "-b", branch] : ["--detach"]),
          made.folder,
          baseCommit,
        ],
        cwd,
        signal,
      });
    } catch (error) {
      await discard(made);
      throw error;
    } finally {
      await forgetFetched(made);
    }

    return made;
  });

  // A copy to read needs no dependencies installed.
  if (!branch) {
    return workspace;
  }

  try {
    await setUp(workspace, signal, onProgress);
  } catch (error) {
    await removeWorkspace(workspace, AbortSignal.timeout(CLEAN_UP_TIMEOUT_MS)).catch(() => {});
    throw error;
  }

  return workspace;
}

/** Drops the name the starting commit was fetched into; the new branch keeps the commit. */
const forgetFetched = ({
  id,
  repositoryFolder,
}: Workspace) =>
  gitSucceeds({
    args: ["update-ref", "-d", `refs/tributary/${id}`],
    cwd: repositoryFolder,
    signal: AbortSignal.timeout(CLEAN_UP_TIMEOUT_MS),
  }).catch(() => false);

/** Deletes what the app made for a workspace, apart from its branch. */
async function discard({
  id,
  folder,
  repositoryFolder,
}: Workspace): Promise<void> {
  for (const made of [folder, containerHome(folder)]) {
    await rm(made, {
      recursive: true,
      force: true,
    });
  }

  await rm(recordFile(id), { force: true });
  await gitSucceeds({
    args: ["worktree", "prune"],
    cwd: repositoryFolder,
    signal: AbortSignal.timeout(CLEAN_UP_TIMEOUT_MS),
  }).catch(() => false);
}

const headOf = async (
  { folder }: Workspace,
  signal: AbortSignal,
) =>
  (
    await git({
      args: ["rev-parse", "HEAD"],
      cwd: folder,
      signal,
    })
  ).trim();

/**
 * Throws when there's another repository in a worktree. Git goes into those, and their settings can name programs for it
 * to run: a command in a container could get out that way.
 */
async function refuseNested(
  { folder: cwd }: Workspace,
  signal: AbortSignal,
): Promise<void> {
  const [untracked, tracked] = await Promise.all([
    git({
      args: ["ls-files", "-z", "--others", "--exclude-standard"],
      cwd,
      signal,
    }),
    git({
      args: ["ls-files", "-z", "--stage"],
      cwd,
      signal,
    }),
  ]);
  // Submodules. Worktrees are made without their files, so one that has them was filled in since.
  const submodules = tracked
    .split("\0")
    .filter((line) => line.startsWith("160000 "))
    .map((line) => line.slice(line.indexOf("\t") + 1))
    .filter((name) => existsSync(path.join(cwd, name, ".git")));
  // Git lists a repository as a folder, and everything else as files.
  const [nested] = [...submodules, ...untracked.split("\0").filter((name) => name.endsWith("/"))];
  if (nested) {
    throw new Error(
      `There's another git repository in the worktree, at ${nested}. Delete it, or have .gitignore leave it out.`,
    );
  }
}

/** Whether a worktree has changes that aren't committed. */
export async function hasUncommitted(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<boolean> {
  await refuseNested(workspace, signal);

  const status = await git({
    args: ["status", "--porcelain"],
    cwd: workspace.folder,
    signal,
  });

  return Boolean(status.trim());
}

/** Whether anything was changed in a worktree since it was made, committed or not. */
export async function wasChanged(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<boolean> {
  return (await hasUncommitted(workspace, signal)) || (await headOf(workspace, signal)) !== workspace.baseCommit;
}

/**
 * Moves an untouched worktree to the newest commit of the branch it builds on, when that's another worktree's and
 * was added to since. So changes that depend on each other can be prepared together and made in order.
 */
export async function catchUp(
  workspace: Workspace,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<Workspace> {
  const { base, repositoryFolder: cwd, folder } = workspace;
  const builtOn = (await workspaces()).find((other) => other.branch === base && other.repositoryFolder === cwd);
  if (!builtOn || (await wasChanged(workspace, signal))) {
    return workspace;
  }

  const baseCommit = await headOf(builtOn, signal);
  if (baseCommit === workspace.baseCommit) {
    return workspace;
  }

  onProgress(`Starting from the changes on ${base}`);
  await git({
    args: ["reset", "--hard", "--quiet", baseCommit],
    cwd: folder,
    signal,
  });

  const moved = { ...workspace, baseCommit };

  await save(moved);
  await setUp(moved, signal, onProgress);

  return moved;
}

/** Runs the repository's setup commands in a worktree. */
async function setUp(
  workspace: Workspace,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<void> {
  const settings = await findRepository(workspace.repository);
  const results = await runCommands({
    commands: settings.setupCommands,
    settings,
    folder: workspace.folder,
    signal,
    onProgress,
  });
  const failed = results.find((result) => !result.passed);
  if (failed) {
    throw new Error(`The setup command "${failed.command}" failed:\n${failed.output.trim()}`);
  }
}

/** Takes every change into the index, new files included, so they can be compared and put back to. */
async function stage(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<void> {
  await refuseNested(workspace, signal);
  await git({
    args: ["add", "--all"],
    cwd: workspace.folder,
    signal,
  });
}

/**
 * Runs the repository's test commands on the worktree as it is. Files that they change or leave behind are put
 * back after, unless git ignores them, so testing never changes what will be committed. Without test commands
 * nothing ran, which doesn't count as passed.
 */
export async function testWorkspace(
  workspace: Workspace,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<{
  passed: boolean;
  commands: CommandResult[];
}> {
  const settings = await findRepository(workspace.repository);
  if (!settings.testCommands.length) {
    onProgress(`${settings.name} has no test commands. Add them under Settings › Repositories.`);
    return { passed: false, commands: [] };
  }

  await stage(workspace, signal);

  try {
    const commands = await runCommands({
      commands: settings.testCommands,
      settings,
      folder: workspace.folder,
      hasNetwork: settings.testNetwork,
      signal,
      onProgress,
    });

    return { passed: commands.every((command) => command.passed), commands };
  } finally {
    const cleanUp = { cwd: workspace.folder, signal: AbortSignal.timeout(CLEAN_UP_TIMEOUT_MS) };

    await git({
      ...cleanUp,
      args: ["checkout-index", "--all", "--force", "--quiet"],
    });
    await git({
      ...cleanUp,
      // Twice: also repositories they made, which git keeps otherwise.
      args: ["clean", "-d", "--force", "--force", "--quiet"],
    });
  }
}

/** Runs the repository's update commands, which install changed dependencies and refresh the lock files. */
export async function updateDependencies(
  workspace: Workspace,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<CommandResult[]> {
  const settings = await findRepository(workspace.repository);

  return runCommands({
    commands: settings.updateCommands,
    settings,
    folder: workspace.folder,
    signal,
    onProgress,
  });
}

/** Everything that changed since the worktree was made, committed or not, as a diff; and how much of it there is. */
export async function diffOf(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<{
  diff: string;
  files: string[];
}> {
  await stage(workspace, signal);

  const compare = ["diff", "--cached", "--no-color", "--no-ext-diff", "--no-textconv"];
  const call = { cwd: workspace.folder, signal };
  const names = await git({
    ...call,
    args: [...compare, "--name-only", "-z", workspace.baseCommit],
  });

  return {
    diff: await git({
      ...call,
      args: [...compare, workspace.baseCommit],
    }),
    files: names.split("\0").filter(Boolean),
  };
}

/** Throws for a copy without a branch, which is only for reading. */
function needBranch({
  branch,
  repository,
}: Workspace): void {
  if (!branch) {
    throw new Error(`This copy of ${repository} is only for reading. Prepare one with a new branch to change it.`);
  }
}

/** Commits everything that changed. */
export async function commitWorkspace(
  workspace: Workspace,
  message: string,
  signal: AbortSignal,
): Promise<string> {
  needBranch(workspace);
  await stage(workspace, signal);

  const call = { cwd: workspace.folder, signal };
  if (
    await gitSucceeds({
      ...call,
      args: ["diff", "--cached", "--quiet"],
    })
  ) {
    throw new Error("There's nothing to commit: no files changed.");
  }

  await git({
    ...call,
    args: ["commit", "--quiet", "--message", message],
  });

  return headOf(workspace, signal);
}

/** Pushes the worktree's branch. Never to the default branch, over someone else's branch, or by force. */
export async function pushWorkspace(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<string> {
  const { branch, defaultBranch, folder: cwd, baseCommit } = workspace;

  needBranch(workspace);

  const settings = await findRepository(workspace.repository);
  const remote = await remoteOf(settings, cwd, signal);
  if (!remote.address) {
    throw new Error(`${settings.name} has no remote to push to. Enter its address under Settings › Repositories.`);
  }

  if (branch === defaultBranch || branch === settings.defaultBranch) {
    throw new Error(`${branch} is the default branch, which is never pushed to.`);
  }

  if (await hasUncommitted(workspace, signal)) {
    throw new Error("There are changes that aren't committed yet. Commit them first.");
  }

  const commit = await headOf(workspace, signal);
  if (commit === baseCommit) {
    throw new Error("There's nothing to push: nothing was committed.");
  }

  const there = await remoteCommit({
    branch,
    remote,
    cwd,
    signal,
  });
  if (there && there !== workspace.pushedCommit) {
    throw new Error(`The remote already has a branch called ${branch} with someone else's commits.`);
  }

  await git({
    args: ["push", "--quiet", "--", remote.address, `${commit}:refs/heads/${branch}`],
    cwd,
    signal,
    remote,
  });
  await save({
    ...workspace,
    pushedCommit: commit,
  });

  return commit;
}

/**
 * Deletes a worktree, and its branch when that has nothing that would be lost: no commits, or all of them pushed.
 * Returns whether the branch was kept.
 */
export async function removeWorkspace(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<{ keptBranch: boolean }> {
  const { branch, repositoryFolder: cwd, baseCommit, pushedCommit } = workspace;
  return inTurn(cwd, async () => {
    if (!branch) {
      await discard(workspace);
      return { keptBranch: false };
    }

    const commit = (
      await git({
        args: ["rev-parse", "--verify", `refs/heads/${branch}`],
        cwd,
        signal,
      })
    ).trim();
    const keptBranch = commit !== baseCommit && commit !== pushedCommit;

    await discard(workspace);
    if (!keptBranch) {
      await git({
        args: ["branch", "--quiet", "--delete", "--force", "--", branch],
        cwd,
        signal,
      });
    }

    return { keptBranch };
  });
}

/** The repositories that are set up, as a list for a model or a later step to choose from. */
export async function listRepositories(signal: AbortSignal): Promise<ListedRepository[]> {
  return Promise.all(
    (await readRepositories()).map(async (settings) => {
      const { name, remote, folder, testCommands } = settings;
      const address = remote || (await remoteAddress(await repositoryFolder(settings, signal), signal));

      return {
        repository: name,
        project: projectOf(address),
        address: publicAddress(address),
        provider: serverOf(address)?.provider ?? "",
        folder,
        hasTests: testCommands.length > 0,
      };
    }),
  );
}

/** Finds a repository as findRepository does, or by the "owner/name" or address that its folder came from. */
async function findRepositoryOrOrigin(
  wanted: string,
  signal: AbortSignal,
): Promise<RepositorySettings> {
  try {
    return await findRepository(wanted);
  } catch (error) {
    const project = wanted.trim().toLowerCase();
    const isWanted = /:\/\/|@/.test(wanted)
      ? ({ address }: ListedRepository) => isSameRepository(address, wanted)
      : (entry: ListedRepository) => entry.project.toLowerCase() === project;
    const matches = project ? (await listRepositories(signal)).filter(isWanted) : [];
    if (matches.length !== 1) {
      throw error;
    }

    return findRepository(matches[0].repository);
  }
}
