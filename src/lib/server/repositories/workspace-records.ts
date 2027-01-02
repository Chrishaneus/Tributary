// The app's list of its worktrees: a JSON file for each, beside its folder.
import {
  readdir,
  readFile,
  stat,
  utimes,
} from "node:fs/promises";
import path from "node:path";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import { repositoriesRoot } from "#lib/server/repositories/remotes.ts";

const WORKSPACE_ID = /^[\w.-]+-[0-9a-f]{8}$/;

export const workspacesFolder = () => path.join(repositoriesRoot(), "workspaces");

export const recordFile = (id: string) => path.join(workspacesFolder(), `${id}.json`);

/** Every worktree and copy the app has made and not removed yet. */
export async function workspaces(): Promise<Workspace[]> {
  const files = await readdir(workspacesFolder()).catch(() => []);
  const records = files.filter((file) => file.endsWith(".json") && WORKSPACE_ID.test(file.slice(0, -5)));

  return Promise.all(
    records.map(async (file) => JSON.parse(await readFile(path.join(workspacesFolder(), file), "utf8")) as Workspace),
  );
}

export const saveRecord = (workspace: Workspace) =>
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
