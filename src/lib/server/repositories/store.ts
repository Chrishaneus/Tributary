// repositories.json: the repositories Local repository nodes may work on, and the commands that may run in them.
// Commands come only from here, never from a workflow, so importing a workflow can't start a program.
// REPOSITORIES_CONFIG names the file; by default it sits next to the workflows folder (data/repositories.json).
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { repositoryProblems } from "#lib/common/repositories/checks.ts";
import type { RepositorySettings } from "#lib/common/types";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";

export class RepositoriesConfigError extends Error {}

const DEFAULT_TIMEOUT_MINUTES = 20;

export function repositoriesPath(): string {
  if (process.env.REPOSITORIES_CONFIG) {
    return path.resolve(process.env.REPOSITORIES_CONFIG);
  }

  return path.join(path.dirname(dataPath("WORKFLOWS_DIR", "data/workflows")), "repositories.json");
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

const lines = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** A repository from the file or the settings page, with only the fields it may have, trimmed. */
export function cleanRepository(raw: unknown): RepositorySettings {
  const fields = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    name: text(fields.name),
    remote: text(fields.remote),
    folder: text(fields.folder),
    defaultBranch: text(fields.defaultBranch),
    tokenSecret: text(fields.tokenSecret),
    setupCommands: lines(fields.setupCommands),
    testCommands: lines(fields.testCommands),
    updateCommands: lines(fields.updateCommands),
    image: text(fields.image),
    testNetwork: fields.testNetwork === true,
    timeoutMinutes: fields.timeoutMinutes === undefined ? DEFAULT_TIMEOUT_MINUTES : Number(fields.timeoutMinutes),
  };
}

/** Checks a whole file's contents; throws saying what's wrong. */
function checkFile(raw: unknown): RepositorySettings[] {
  const list = (raw as { repositories?: unknown } | null)?.repositories;
  if (!Array.isArray(list)) {
    throw new RepositoriesConfigError('The file must have a list called "repositories".');
  }

  const repositories: RepositorySettings[] = [];
  for (const entry of list) {
    const repository = cleanRepository(entry);
    const [problem] = repositoryProblems(repository, repositories);
    if (problem) {
      throw new RepositoriesConfigError(`Repository "${repository.name || "?"}": ${problem}`);
    }

    repositories.push(repository);
  }

  return repositories;
}

/** The repositories set up; none when there's no file. */
export async function readRepositories(): Promise<RepositorySettings[]> {
  const file = repositoriesPath();
  let contents: string;
  try {
    contents = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }

    throw new RepositoriesConfigError(`Couldn't read ${path.basename(file)}: ${(error as Error).message}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(contents);
  } catch (error) {
    throw new RepositoriesConfigError(`${path.basename(file)} isn't valid JSON: ${(error as Error).message}`);
  }

  return checkFile(raw);
}

/** Replaces the repositories set up, after checking them. */
export async function writeRepositories(next: unknown): Promise<RepositorySettings[]> {
  const repositories = checkFile(next);
  const file = repositoriesPath();

  await mkdir(path.dirname(file), { recursive: true });
  await writeFileWhole(file, JSON.stringify({ repositories }, null, 2) + "\n");

  return repositories;
}

/** A remote's host and path in one form, so https:// and SSH addresses of the same repository match. */
const comparable = (
  address: string,
  ignoreCase = true,
) =>
  (ignoreCase ? address.toLowerCase() : address)
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^[^/@]*@/, "")
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/")
    .replace(/(?:\.git)?\/*$/, "");

/** A remote's address without a user name or token in it. */
export const publicAddress = (address: string): string => address.trim().replace(/^(https?:\/\/)[^/@]*@/i, "$1");

/** Whether two addresses are of the same repository. SSH has a port of its own, so ports don't count. */
export const isSameRepository = (
  one: string,
  other: string,
): boolean => {
  const [first, second] = [one, other].map((address) => comparable(address).replace(/^([^/:]+):\d+\//, "$1/"));
  return first === second;
};

/** A repository's "owner/name" on its server, as Git nodes take it; empty for a folder on this machine. */
export const projectOf = (address: string): string => {
  const isLocal = /^(?:file:|[/.~]|[a-z]:[\\/])/i.test(address);
  const [, project = ""] = comparable(address, false).match(/^[^/]+\/(.+)$/) ?? [];

  return isLocal ? "" : project;
};

/** The repository set up under a name, in a folder, or with an address; "owner/name" matches the end of an address. */
export async function findRepository(wanted: string): Promise<RepositorySettings> {
  const repositories = await readRepositories();
  const exact = repositories.find(
    ({ name, folder }) =>
      name.toLowerCase() === wanted.trim().toLowerCase() ||
      (folder && folder === wanted.trim().replace(/(.)\/$/, "$1")),
  );
  if (exact) {
    return exact;
  }

  const address = comparable(wanted);
  const matches = repositories.filter(({ remote }) => {
    const own = comparable(remote);
    return Boolean(own && address) && (own === address || (address.includes("/") && own.endsWith(`/${address}`)));
  });
  if (matches.length > 1) {
    const names = matches.map((repository) => repository.name).join(", ");
    throw new Error(`"${wanted}" could be any of these repositories: ${names}. Use its name.`);
  }

  if (!matches.length) {
    throw new Error(`The repository "${wanted}" isn't set up. Add it under Settings › Repositories.`);
  }

  return matches[0];
}
