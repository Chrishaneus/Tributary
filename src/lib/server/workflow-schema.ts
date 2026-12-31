import { NODE_DEFAULTS } from "#lib/common/node-catalog.ts";
import { describeSchedule } from "#lib/common/schedule.ts";
import type { NodeKind, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData } from "#lib/common/types.ts";

/** A request body that isn't a valid workflow. The message says which field is wrong. */
export class SchemaError extends Error {}

/** Settings that only accept a fixed set of values, per node kind. */
export const ALLOWED: Partial<Record<NodeKind, Record<string, readonly string[]>>> = {
  claude: { effort: ["low", "medium", "high", "xhigh", "max"], outputFormat: ["text", "json"] },
  agent: { effort: ["low", "medium", "high", "xhigh", "max"] },
  mcp: { action: ["tool", "resource", "prompt"] },
  http: { method: ["GET", "POST", "PUT", "DELETE"] },
  browser: { action: ["text", "html", "selector", "links"] },
  git: {
    provider: ["github", "gitlab", "phabricator"],
    action: [
      "get-file",
      "list-issues",
      "get-pr",
      "create-issue",
      "comment",
      "comment-pr",
      "create-pr",
      "update-pr",
      "merge-pr",
    ],
    state: ["", "close", "reopen"],
    mergeMethod: ["merge", "squash", "rebase"],
  },
  condition: { mode: ["contains", "equals", "regex", "field"] },
  split: { mode: ["lines", "separator", "json"] },
  merge: { mode: ["object", "list", "text"] },
  filter: { mode: ["contains", "equals", "regex", "field"], keep: ["matching", "non-matching"] },
  switch: { mode: ["equals", "contains"] },
  extract: { pattern: ["emails", "urls", "numbers", "custom"] },
  sort: { order: ["asc", "desc"], compareAs: ["auto", "text", "number", "date"] },
  limit: { from: ["start", "end"] },
  aggregate: { operation: ["count", "sum", "average", "min", "max", "distinct"] },
  csv: { direction: ["parse", "format"] },
  datetime: {
    source: ["now", "input"],
    shiftUnit: ["minutes", "hours", "days", "weeks", "months"],
    format: ["iso", "date", "time", "datetime", "weekday", "unix"],
  },
  file: { action: ["read", "write", "append", "list"] },
  database: { engine: ["postgres", "sqlite"] },
  aws: { action: ["s3-get", "s3-put", "s3-list", "lambda-invoke", "sqs-send"] },
  gcp: { action: ["gcs-get", "gcs-put", "gcs-list", "run-call", "pubsub-publish"], method: ["POST", "GET"] },
  x: { action: ["post", "reply", "mentions"] },
  facebook: { action: ["post", "comments"] },
  instagram: { action: ["image", "reel", "comments"] },
  reddit: { action: ["post", "comment", "new"], kind: ["self", "link"] },
  linkedin: { author: ["person", "organization"], visibility: ["PUBLIC", "CONNECTIONS"] },
  teams: {
    via: ["webhook", "account"],
    action: ["channel", "reply", "chat", "read-channel", "read-chat", "list"],
    format: ["text", "html"],
  },
  messenger: {
    action: ["send", "conversations"],
    tag: ["none", "HUMAN_AGENT", "ACCOUNT_UPDATE", "CONFIRMED_EVENT_UPDATE", "POST_PURCHASE_UPDATE"],
  },
  whatsapp: { mode: ["text", "template"] },
  telegram: { action: ["send", "updates"], parseMode: ["none", "MarkdownV2", "HTML"] },
  tiktok: { privacy: ["SELF_ONLY", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR", "PUBLIC_TO_EVERYONE"] },
  azure: { action: ["blob-get", "blob-put", "blob-list", "function-call", "servicebus-send"], method: ["POST", "GET"] },
  classify: { effort: ["low", "medium", "high", "xhigh", "max"] },
};

const NODE_ID = /^[\w-]{1,80}$/;
export const MAX_NODES = 500;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function readString(v: unknown, field: string, fallback?: string): string {
  if (v === undefined && fallback !== undefined) return fallback;
  if (typeof v !== "string") throw new SchemaError(`${field} must be text.`);
  return v;
}

function readNumber(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new SchemaError(`${field} must be a number.`);
  return v;
}

/**
 * Checks a node's settings against its kind's defaults: every setting must have the same type as its
 * default, missing settings get the default, and unknown settings are dropped.
 */
function parseConfig(kind: NodeKind, raw: unknown, field: string): WorkflowNodeData["config"] {
  if (!isObject(raw)) throw new SchemaError(`${field} must be an object.`);

  const defaults = NODE_DEFAULTS[kind].config as unknown as Record<string, unknown>;
  const config: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = raw[key] ?? fallback;
    if (Array.isArray(fallback)) {
      // List settings (a Switch's cases) hold text.
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string")) {
        throw new SchemaError(`${field}.${key} must be a list of text.`);
      }
    } else if (typeof value !== typeof fallback) {
      throw new SchemaError(`${field}.${key} must be a ${typeof fallback}.`);
    }

    const allowed = ALLOWED[kind]?.[key];
    if (allowed && !allowed.includes(value as string)) {
      throw new SchemaError(`${field}.${key} must be one of: ${allowed.join(", ")}.`);
    }

    config[key] = value;
  }

  return config as unknown as WorkflowNodeData["config"];
}

function errorBranch(v: unknown, field: string): boolean {
  if (v !== undefined && typeof v !== "boolean") throw new SchemaError(`${field} must be true or false.`);
  return v === true;
}

function parseNode(raw: unknown, i: number): WorkflowNode {
  const field = `nodes[${i}]`;
  if (!isObject(raw)) throw new SchemaError(`${field} must be an object.`);

  const id = readString(raw.id, `${field}.id`);
  if (!NODE_ID.test(id)) throw new SchemaError(`${field}.id may only contain letters, digits, _ and -.`);

  const position = isObject(raw.position) ? raw.position : {};
  const data = raw.data;
  if (!isObject(data)) throw new SchemaError(`${field}.data must be an object.`);

  const kind = data.kind;
  if (typeof kind !== "string" || !(kind in NODE_DEFAULTS)) {
    throw new SchemaError(`${field}.data.kind must be one of: ${Object.keys(NODE_DEFAULTS).join(", ")}.`);
  }

  return {
    id,
    type: "workflow",
    position: {
      x: readNumber(position.x ?? 0, `${field}.position.x`),
      y: readNumber(position.y ?? 0, `${field}.position.y`),
    },
    // parseConfig checked the settings against this kind's defaults.
    data: {
      kind: kind as NodeKind,
      label: readString(data.label, `${field}.data.label`, NODE_DEFAULTS[kind as NodeKind].label),
      config: parseConfig(kind as NodeKind, data.config ?? {}, `${field}.data.config`),
      ...(errorBranch(data.errorBranch, `${field}.data.errorBranch`) ? { errorBranch: true } : {}),
    } as WorkflowNodeData,
  };
}

function parseEdge(raw: unknown, i: number): WorkflowEdge {
  const field = `edges[${i}]`;
  if (!isObject(raw)) throw new SchemaError(`${field} must be an object.`);

  const handle = (v: unknown, name: string) =>
    v === undefined || v === null ? null : readString(v, `${field}.${name}`);
  return {
    id: readString(raw.id, `${field}.id`),
    source: readString(raw.source, `${field}.source`),
    target: readString(raw.target, `${field}.target`),
    sourceHandle: handle(raw.sourceHandle, "sourceHandle"),
    targetHandle: handle(raw.targetHandle, "targetHandle"),
  };
}

function parseMcp(raw: unknown): NonNullable<Workflow["mcp"]> {
  if (!isObject(raw) || typeof raw.enabled !== "boolean") throw new SchemaError("mcp.enabled must be true or false.");
  return { enabled: raw.enabled };
}

function parseSchedule(raw: unknown): NonNullable<Workflow["schedule"]> {
  if (!isObject(raw)) throw new SchemaError("schedule must be an object.");
  if (typeof raw.enabled !== "boolean") throw new SchemaError("schedule.enabled must be true or false.");

  const cron = readString(raw.cron, "schedule.cron", "");
  if (raw.enabled) {
    const check = describeSchedule(cron);
    if ("error" in check) throw new SchemaError(check.error);
  }

  return { enabled: raw.enabled, cron, input: readString(raw.input, "schedule.input", "") };
}

/** Parses an untrusted request body into a Workflow, or throws SchemaError. */
export function parseWorkflow(raw: unknown): Workflow {
  if (!isObject(raw)) throw new SchemaError("The workflow must be an object.");
  if (!Array.isArray(raw.nodes)) throw new SchemaError("nodes must be a list.");
  if (!Array.isArray(raw.edges)) throw new SchemaError("edges must be a list.");
  if (raw.nodes.length > MAX_NODES) throw new SchemaError(`A workflow can have at most ${MAX_NODES} nodes.`);

  const name = readString(raw.name, "name", "Untitled workflow").trim();
  if (!name) throw new SchemaError("name must not be empty.");

  return {
    id: readString(raw.id, "id", ""),
    name,
    description: readString(raw.description, "description", ""),
    nodes: raw.nodes.map(parseNode),
    edges: raw.edges.map(parseEdge),
    ...(raw.schedule === undefined || raw.schedule === null ? {} : { schedule: parseSchedule(raw.schedule) }),
    ...(raw.mcp === undefined || raw.mcp === null ? {} : { mcp: parseMcp(raw.mcp) }),
    ...(raw.defaultModel === undefined || raw.defaultModel === null || raw.defaultModel === ""
      ? {}
      : { defaultModel: readString(raw.defaultModel, "defaultModel").trim() }),
  };
}
