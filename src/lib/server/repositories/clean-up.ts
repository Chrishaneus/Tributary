// Removes the worktrees that failed, rejected and stopped runs leave behind. Nothing that was changed is lost.
import { existsSync } from "node:fs";
import { git } from "#lib/server/repositories/git.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { commitWorkspace, hasUncommitted } from "#lib/server/repositories/workspace-changes.ts";
import { isOldCopy, removeWorkspace } from "#lib/server/repositories/workspaces.ts";
import { lastUsed, workspaces } from "#lib/server/repositories/workspace-records.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Longer than a run can wait for an approval (MAX_APPROVAL_MINUTES), so none still needs it. */
const UNUSED_DAYS = 14;
const TIMEOUT_MS = 5 * 60_000;
const COMMIT_MESSAGE = `Unfinished changes

Tributary committed what was left in this worktree before removing it.`;

const isOld = async (workspace: Workspace) =>
  isOldCopy(workspace) ||
  (Boolean(workspace.branch) && Date.now() - (await lastUsed(workspace)) > UNUSED_DAYS * DAY_MS);

/** Commits what wasn't yet, so that it stays on the branch. Throws when that isn't possible. */
async function keepChanges(
  workspace: Workspace,
  signal: AbortSignal,
): Promise<void> {
  const { branch, folder: cwd } = workspace;
  if (!branch || !existsSync(cwd)) {
    return;
  }

  const checkedOut = await git({
    args: ["rev-parse", "--symbolic-full-name", "HEAD"],
    cwd,
    signal,
  });
  if (checkedOut.trim() !== `refs/heads/${branch}`) {
    throw new Error(`it isn't on its branch ${branch} anymore.`);
  }

  if (await hasUncommitted(workspace, signal)) {
    await commitWorkspace(workspace, COMMIT_MESSAGE, signal);
  }
}

/**
 * Removes worktrees no run has used for two weeks, and day-old copies to read. Uncommitted changes are committed
 * first, and a branch with commits that weren't pushed is kept. One that can't be removed safely stays.
 */
export async function removeOldWorkspaces(): Promise<void> {
  for (const workspace of await workspaces()) {
    const { id, branch, folder } = workspace;
    try {
      if (!(await isOld(workspace))) {
        continue;
      }

      const signal = AbortSignal.timeout(TIMEOUT_MS);

      await keepChanges(workspace, signal);

      const { keptBranch } = await removeWorkspace(workspace, signal);

      console.info(
        `Removed the unused worktree ${id}${keptBranch ? `; its changes are on the branch ${branch}` : ""}.`,
      );
    } catch (error) {
      console.warn(`Left the unused worktree ${folder} in place: ${(error as Error).message}`);
    }
  }
}

/** Cleans up now and once a day, without holding up the server's start or its end. */
export function startCleaningUp(): void {
  const cleanUp = () =>
    removeOldWorkspaces().catch((error: Error) => console.error("Couldn't clean up old worktrees:", error.message));

  void cleanUp();
  setInterval(cleanUp, DAY_MS).unref();
}
