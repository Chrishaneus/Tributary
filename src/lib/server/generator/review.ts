// What a person should look at before running a generated workflow: notes on nodes, and secrets that aren't set.
import { SECRET_PREFIX } from "#lib/common/constants";
import { connectionsOf, upstreamOf } from "#lib/common/nodes";
import type { ReviewNote, Workflow } from "#lib/common/types";
import { ACTING_KINDS } from "#lib/server/generator/format.ts";
import { isObject } from "#lib/server/generator/reply.ts";
import { ensureEnvLoaded } from "#lib/server/security";

/** The names (never values) of the secrets set in the environment. */
export function secretNames(): string[] {
  ensureEnvLoaded();
  return Object.keys(process.env)
    .filter((name) => name.startsWith(SECRET_PREFIX) && process.env[name])
    .map((name) => name.slice(SECRET_PREFIX.length))
    .sort();
}

/** Every secret the workflow names, in settings ending in "Secret" and in {{secret.NAME}}. */
export function secretsUsed(workflow: Workflow): string[] {
  const names = new Set<string>();
  for (const node of workflow.nodes) {
    for (const [key, value] of Object.entries(node.data.config as unknown as Record<string, unknown>)) {
      if (typeof value !== "string") {
        continue;
      }

      if (/Secret$/.test(key) && value.trim()) {
        names.add(value.trim());
      }

      for (const [, name] of value.matchAll(/\{\{\s*secret\.([A-Za-z0-9_]+)\s*\}\}/g)) {
        names.add(name);
      }
    }
  }

  return [...names].sort();
}

/** The model's review notes for nodes that exist, plus a note on each acting node without an approval before it. */
export function reviewNotes(
  workflow: Workflow,
  raw: unknown,
): ReviewNote[] {
  const byId = new Map(workflow.nodes.map((node) => [node.id, node]));
  const notes: ReviewNote[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!isObject(entry) || typeof entry.note !== "string") {
      continue;
    }

    const node = byId.get(String(entry.node));
    if (node) {
      notes.push({
        node: node.id,
        label: node.data.label,
        note: entry.note,
      });
    }
  }

  const connections = connectionsOf(workflow);
  for (const node of workflow.nodes) {
    if (!ACTING_KINDS.includes(node.data.kind)) {
      continue;
    }

    const before = upstreamOf(connections, node.id);
    if (![...before].some((id) => byId.get(id)?.data.kind === "approval")) {
      notes.push({
        node: node.id,
        label: node.data.label,
        note: "Sends or writes without an Approval step before it; add one if a person should check first.",
      });
    }
  }

  return notes;
}
