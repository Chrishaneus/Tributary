import type { RepositoryConfig } from "#lib/common/types";
import { serverOf } from "#lib/server/nodes/git";
import type { RepositoryResult, Workspace } from "#lib/server/repositories/types.ts";
import {
  commitWorkspace,
  diffOf,
  pushWorkspace,
  wasChanged,
} from "#lib/server/repositories/workspace-changes.ts";
import { findWorkspace } from "#lib/server/repositories/workspace-records.ts";
import { listRepositories } from "#lib/server/repositories/remotes.ts";
import { prepareWorkspace, removeWorkspace } from "#lib/server/repositories/workspaces.ts";
import { testWorkspace } from "#lib/server/repositories/workspace-commands.ts";

/** A result made of fields: the text is the same as JSON, with the worktree's id for the next node. */
function result(
  {
    id,
    repository,
    project,
    address = "",
    branch,
    base,
  }: Workspace,
  fields: Record<string, unknown> = {},
): RepositoryResult {
  const provider = serverOf(address)?.provider ?? "";
  const all = { workspace: id, repository, project, address, provider, branch, base, ...fields };

  return { text: JSON.stringify(all, null, 2), meta: { repository, branch }, itemFields: all };
}

const needed = (
  value: string,
  message: string,
) => {
  if (!value.trim()) {
    throw new Error(message);
  }

  return value.trim();
};

/** Does a Local repository node's work. The settings have their placeholders filled in. */
export async function runRepository(
  config: RepositoryConfig,
  signal: AbortSignal,
  onProgress: (line: string) => void,
): Promise<RepositoryResult> {
  if (config.action === "list") {
    const repositories = await listRepositories(signal);
    return { text: JSON.stringify(repositories, null, 2), meta: {}, itemFields: { repositories } };
  }

  if (config.action === "prepare") {
    return result(
      await prepareWorkspace({
        repository: needed(config.repository, "Enter the repository."),
        branch: config.branch.trim(),
        base: config.base.trim(),
        signal,
        onProgress,
      }),
    );
  }

  const workspace = await findWorkspace(config.workspace);
  switch (config.action) {
    case "test": {
      const isBefore = !(await wasChanged(workspace, signal));
      const tests = await testWorkspace(workspace, signal, onProgress);

      // Tests of the untouched code are kept apart, to tell failures that were already there from new ones.
      return { ...result(workspace, tests), itemFields: { [isBefore ? "testsBefore" : "tests"]: tests } };
    }
    case "diff": {
      const { diff, files } = await diffOf(workspace, signal);
      return { text: diff, meta: { repository: workspace.repository, files }, itemFields: { diff, files } };
    }
    case "commit": {
      const message = needed(config.message, "Enter the commit message.");
      return result(workspace, { commit: await commitWorkspace(workspace, message, signal) });
    }
    case "push":
      if (config.skipPhabricator && serverOf(workspace.address ?? "")?.provider === "phabricator") {
        return result(workspace, { pushed: false });
      }

      return result(workspace, { commit: await pushWorkspace(workspace, signal) });
    case "remove":
      return result(workspace, await removeWorkspace(workspace, signal));
  }
}
