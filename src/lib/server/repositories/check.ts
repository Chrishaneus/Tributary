import os from "node:os";
import type { RepositoryCheck, RepositorySettings } from "#lib/common/types";
import { containerUser } from "#lib/server/repositories/container.ts";
import { suggestCommands } from "#lib/server/repositories/suggest.ts";
import {
  defaultBranchOf,
  remoteOf,
  repositoryFolder,
} from "#lib/server/repositories/remotes.ts";

/** Checks that a repository can be found and its remote answers, without fetching it or running its commands. */
export async function checkRepository(
  settings: RepositorySettings,
  signal: AbortSignal,
): Promise<RepositoryCheck> {
  // Without a folder there's nothing to make yet: asking the remote works from anywhere.
  const cwd = settings.folder ? await repositoryFolder(settings, signal) : os.tmpdir();
  const remote = await remoteOf(settings, cwd, signal);
  const branch = await defaultBranchOf({
    settings: { ...settings, defaultBranch: "" },
    remote,
    cwd,
    signal,
  });
  if (settings.image) {
    await containerUser(signal);
  }

  const where = remote.address ? "The remote answers" : "The folder has no remote, so changes can't be pushed";

  return {
    message: `${where}. Its default branch is ${branch}.${settings.image ? " Docker answers too." : ""}`,
    suggested: settings.folder
      ? await suggestCommands(cwd)
      : { setupCommands: [], testCommands: [], updateCommands: [] },
  };
}
