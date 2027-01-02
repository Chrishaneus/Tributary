// Worktrees for changes: making, catching up and removing them. Each has its own folder and branch, so the files and
// uncommitted changes in a person's own copy of the repository aren't touched; the repository itself does gain the branch.
import { containerHome } from "#lib/server/repositories/container.ts";
import {
  CLEAN_UP_TIMEOUT_MS,
  git,
  gitSucceeds,
} from "#lib/server/repositories/git.ts";
import {
  defaultBranchOf,
  findRepositoryOrOrigin,
  remoteCommit,
  remoteOf,
  repositoryFolder,
} from "#lib/server/repositories/remotes.ts";
import { projectOf, publicAddress } from "#lib/server/repositories/store.ts";
import type {
  NewWorkspace,
  Remote,
  Workspace,
} from "#lib/server/repositories/types.ts";
import { headOf, wasChanged } from "#lib/server/repositories/workspace-changes.ts";
import { setUp } from "#lib/server/repositories/workspace-commands.ts";
import {
  recordFile,
  saveRecord,
  workspaces,
  workspacesFolder,
} from "#lib/server/repositories/workspace-records.ts";
import { randomBytes } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";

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

/** Records a workspace and makes its worktree; when that fails, nothing of it stays. */
async function addWorktree(
  made: Workspace,
  signal: AbortSignal,
): Promise<void> {
  await mkdir(workspacesFolder(), { recursive: true });
  await saveRecord(made);
  try {
    await git({
      args: [
        "worktree",
        "add",
        "--quiet",
        ...(made.branch ? ["--no-track", "-b", made.branch] : ["--detach"]),
        made.folder,
        made.baseCommit,
      ],
      cwd: made.repositoryFolder,
      signal,
    });
  } catch (error) {
    await discard(made);
    throw error;
  } finally {
    await forgetFetched(made);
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

    await addWorktree(made, signal);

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

  await saveRecord(moved);
  await setUp(moved, signal, onProgress);

  return moved;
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
