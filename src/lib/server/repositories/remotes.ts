// Where a repository is: its folder on this machine, its remote, and the branches there.
import type { RepositorySettings } from "#lib/common/types";
import { inTurn } from "#lib/server/in-turn.ts";
import { serverOf } from "#lib/server/nodes/git";
import { git, gitSucceeds } from "#lib/server/repositories/git.ts";
import {
  findRepository,
  isSameRepository,
  projectOf,
  publicAddress,
  readRepositories,
} from "#lib/server/repositories/store.ts";
import type { ListedRepository, Remote } from "#lib/server/repositories/types.ts";
import { requireSecret } from "#lib/server/security";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Where the app keeps its clones and worktrees. REPOSITORIES_DIR overrides it. */
export const repositoriesRoot = () => dataPath("REPOSITORIES_DIR", "data/repositories");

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

  const clone = path.join(repositoriesRoot(), "clones", `${name.toLowerCase()}.git`);

  await inTurn(`making ${clone}`, () => makeClone(clone, signal));

  return clone;
}

/** Makes an empty clone, once: git locks the clone's settings to do so, and a second run would fail on that. */
async function makeClone(
  cwd: string,
  signal: AbortSignal,
): Promise<void> {
  await mkdir(cwd, { recursive: true });
  // This folder itself, not a repository that it's inside of.
  const isMade = await gitSucceeds({
    args: ["--git-dir=.", "rev-parse", "--git-dir"],
    cwd,
    signal,
  });
  if (!isMade) {
    await git({
      args: ["init", "--quiet", "--bare"],
      cwd,
      signal,
    });
  }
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
export async function remoteCommit({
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
export async function findRepositoryOrOrigin(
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
