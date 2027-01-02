// Running a repository's setup, test and update commands in a worktree.
import { runCommands } from "#lib/server/repositories/commands.ts";
import { CLEAN_UP_TIMEOUT_MS, git } from "#lib/server/repositories/git.ts";
import { findRepository } from "#lib/server/repositories/store.ts";
import type { CommandResult, Workspace } from "#lib/server/repositories/types.ts";
import { stage } from "#lib/server/repositories/workspace-changes.ts";

/** Runs the repository's setup commands in a worktree. */
export async function setUp(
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
