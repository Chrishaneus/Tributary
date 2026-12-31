import type { Workflow } from "#lib/common/types.ts";
import { getWorkflow, InvalidIdError } from "#lib/server/storage/workflows.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";

/** The saved workflow as its file has it, or null when there's none (or the id could never be one). */
export async function findSavedWorkflow(id: string): Promise<Workflow | null> {
  try {
    return await getWorkflow(id);
  } catch (error) {
    if (error instanceof InvalidIdError) {
      return null;
    }

    throw error;
  }
}

/** The saved workflow, checked and with missing settings filled in, ready to run. Throws when it can't be. */
export async function loadSavedWorkflow(id: string): Promise<Workflow> {
  const saved = await findSavedWorkflow(id);
  if (!saved) {
    throw new Error(`There is no saved workflow with the id "${id}".`);
  }

  try {
    return parseWorkflow(saved);
  } catch (error) {
    if (error instanceof SchemaError) {
      throw new Error(`The workflow "${saved.name}" can't be loaded: ${error.message}`, { cause: error });
    }

    throw error;
  }
}
