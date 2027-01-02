import type { Workflow } from "#lib/common/types";
import { inTurn } from "#lib/server/in-turn.ts";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  mkdir,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import path from "node:path";

/** Where workflows are saved. WORKFLOWS_DIR overrides it (the tests use a temporary folder). */
const folder = () => dataPath("WORKFLOWS_DIR", "data/workflows");
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

export class InvalidIdError extends Error {}

function fileFor(id: string): string {
  if (!ID_PATTERN.test(id)) {
    throw new InvalidIdError("Invalid workflow id");
  }

  return path.join(folder(), `${id}.json`);
}

export async function listWorkflows(): Promise<Workflow[]> {
  await mkdir(folder(), { recursive: true });
  const files = (await readdir(folder())).filter((file) => file.endsWith(".json"));
  const workflows = await Promise.all(
    files.map(async (file) => {
      try {
        const workflow = JSON.parse(await readFile(path.join(folder(), file), "utf8")) as Workflow;
        if (typeof workflow?.id !== "string" || !Array.isArray(workflow.nodes)) {
          throw new Error("not a workflow");
        }

        return workflow;
      } catch (error) {
        // One damaged file shouldn't hide every other workflow.
        console.error(`Skipping ${file} in the workflows folder: ${(error as Error).message}`);
        return null;
      }
    }),
  );

  return workflows
    .filter((workflow): workflow is Workflow => workflow !== null)
    .sort((first, second) => (second.updatedAt ?? "").localeCompare(first.updatedAt ?? ""));
}

export async function getWorkflow(id: string): Promise<Workflow | null> {
  try {
    return JSON.parse(await readFile(fileFor(id), "utf8")) as Workflow;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }
}

async function write(workflow: Workflow): Promise<Workflow> {
  await mkdir(folder(), { recursive: true });
  const saved = { ...workflow, updatedAt: new Date().toISOString() };

  await writeFileWhole(fileFor(workflow.id), JSON.stringify(saved, null, 2));
  return saved;
}

export async function saveWorkflow(workflow: Workflow): Promise<Workflow> {
  return inTurn(fileFor(workflow.id), () => write(workflow));
}

/** Saves a workflow with the webhook it has: its token only changes through setWebhook, never by saving from the editor. */
export async function saveKeepingWebhook({
  webhook: _ignored,
  ...workflow
}: Workflow): Promise<Workflow> {
  return inTurn(fileFor(workflow.id), async () => {
    const webhook = (await getWorkflow(workflow.id))?.webhook;
    return write({
      ...workflow,
      ...(webhook ? { webhook } : {}),
    });
  });
}

/** Turns the webhook on (with a new random token) or off, and saves the workflow. */
export async function setWebhook(
  id: string,
  enabled: boolean,
): Promise<Workflow | null> {
  return inTurn(fileFor(id), async () => {
    const workflow = await getWorkflow(id);
    if (!workflow) {
      return null;
    }

    const { webhook: _old, ...rest } = workflow;

    return write(enabled ? { ...rest, webhook: { token: randomBytes(24).toString("base64url") } } : rest);
  });
}

/** Compares a presented token with the workflow's webhook token in constant time. */
export function webhookTokenMatches(
  workflow: Workflow,
  presented: string | null,
): boolean {
  if (!workflow.webhook || !presented) {
    return false;
  }

  const expected = Buffer.from(workflow.webhook.token);
  const actual = Buffer.from(presented);

  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export async function deleteWorkflow(id: string): Promise<void> {
  const file = fileFor(id);

  await inTurn(file, () => rm(file, { force: true }));
}
