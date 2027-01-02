// What was changed in a worktree: comparing, committing and pushing it.
import { git, gitSucceeds } from "#lib/server/repositories/git.ts";
import { remoteCommit, remoteOf } from "#lib/server/repositories/remotes.ts";
import { findRepository } from "#lib/server/repositories/store.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { saveRecord } from "#lib/server/repositories/workspace-records.ts";
import { existsSync } from "node:fs";
import path from "node:path";

export const headOf = async (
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

/** Takes every change into the index, new files included, so they can be compared and put back to. */
export async function stage(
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
  await saveRecord({
    ...workspace,
    pushedCommit: commit,
  });

  return commit;
}
