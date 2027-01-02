// Saving a workflow that an MCP client's model wrote.
import type { Workflow } from "#lib/common/types";
import { randomBytes } from "node:crypto";
import { layOut } from "#lib/server/generator/layout.ts";
import { checkGenerated, isObject } from "#lib/server/generator/reply.ts";

/**
 * Checks a workflow an MCP client's model wrote, lays it out and saves it as a new workflow, switched
 * off: no webhook, schedule, message trigger or MCP offer. A reply in the generator's form ({ workflow, … }) works too.
 */
export async function createFromClient(
  raw: unknown,
  save: (workflow: Workflow) => Promise<Workflow>,
): Promise<
  | {
      ok: true;
      workflow: Workflow;
    }
  | {
      ok: false;
      problems: string[];
    }
> {
  const inner = isObject(raw) && isObject(raw.workflow) && !("nodes" in raw) ? raw.workflow : raw;
  const { workflow, problems } = checkGenerated(inner);
  if (!workflow || problems.length) {
    return { ok: false, problems };
  }

  const { schedule: _s, messages: _t, mcp: _m, webhook: _w, ...rest } = workflow;
  const id = `wf-${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const saved = await save({
    ...rest,
    id,
    nodes: layOut(workflow),
  });

  return { ok: true, workflow: saved };
}
