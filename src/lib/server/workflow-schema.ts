import { MESSAGE_SERVICES, NODE_DEFAULTS } from "#lib/common/constants";
import {
  isMessageService,
  messageTriggerProblem,
  newMessageTrigger,
} from "#lib/common/messaging/message-trigger.ts";
import { choicesOf } from "#lib/common/nodes/specs";
import { describeSchedule } from "#lib/common/runs/schedule.ts";
import type {
  NodeKind,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
  WorkflowNodeData,
} from "#lib/common/types";

/** A request body that isn't a valid workflow. The message says which field is wrong. */
export class SchemaError extends Error {}

const NODE_ID = /^[\w-]{1,80}$/;
export const MAX_NODES = 500;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readString(
  value: unknown,
  field: string,
  fallback?: string,
): string {
  if (value === undefined && fallback !== undefined) {
    return fallback;
  }

  if (typeof value !== "string") {
    throw new SchemaError(`${field} must be text.`);
  }

  return value;
}

function readNumber(
  value: unknown,
  field: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SchemaError(`${field} must be a number.`);
  }

  return value;
}

/**
 * Checks a node's settings against its kind's defaults: every setting must have the same type as its
 * default, missing settings get the default, and unknown settings are dropped.
 */
export function parseConfig(
  kind: NodeKind,
  raw: unknown,
  field: string,
): WorkflowNodeData["config"] {
  if (!isObject(raw)) {
    throw new SchemaError(`${field} must be an object.`);
  }

  const defaults = NODE_DEFAULTS[kind].config as unknown as Record<string, unknown>;
  const config: Record<string, unknown> = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = raw[key] ?? fallback;
    if (Array.isArray(fallback)) {
      // List settings (a Switch's cases) hold text.
      if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
        throw new SchemaError(`${field}.${key} must be a list of text.`);
      }
    } else if (typeof value !== typeof fallback) {
      throw new SchemaError(`${field}.${key} must be a ${typeof fallback}.`);
    }

    const allowed = choicesOf(kind)[key];
    if (allowed && !allowed.includes(value as string)) {
      throw new SchemaError(`${field}.${key} must be one of: ${allowed.join(", ")}.`);
    }

    config[key] = value;
  }

  return config as unknown as WorkflowNodeData["config"];
}

function readFlag(
  value: unknown,
  field: string,
): boolean {
  if (value !== undefined && typeof value !== "boolean") {
    throw new SchemaError(`${field} must be true or false.`);
  }

  return value === true;
}

function parseNode(
  raw: unknown,
  i: number,
): WorkflowNode {
  const field = `nodes[${i}]`;
  if (!isObject(raw)) {
    throw new SchemaError(`${field} must be an object.`);
  }

  const id = readString(raw.id, `${field}.id`);
  if (!NODE_ID.test(id)) {
    throw new SchemaError(`${field}.id may only contain letters, digits, _ and -.`);
  }

  const position = isObject(raw.position) ? raw.position : {};
  const data = raw.data;
  if (!isObject(data)) {
    throw new SchemaError(`${field}.data must be an object.`);
  }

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
      ...(readFlag(data.errorBranch, `${field}.data.errorBranch`) ? { errorBranch: true } : {}),
      ...(readFlag(data.goOnAfterFailure, `${field}.data.goOnAfterFailure`) ? { goOnAfterFailure: true } : {}),
    } as WorkflowNodeData,
  };
}

function parseEdge(
  raw: unknown,
  i: number,
): WorkflowEdge {
  const field = `edges[${i}]`;
  if (!isObject(raw)) {
    throw new SchemaError(`${field} must be an object.`);
  }

  const handle = (
    value: unknown,
    name: string,
  ) => (value === undefined || value === null ? null : readString(value, `${field}.${name}`));

  return {
    id: readString(raw.id, `${field}.id`),
    source: readString(raw.source, `${field}.source`),
    target: readString(raw.target, `${field}.target`),
    sourceHandle: handle(raw.sourceHandle, "sourceHandle"),
    targetHandle: handle(raw.targetHandle, "targetHandle"),
  };
}

function parseMcp(raw: unknown): NonNullable<Workflow["mcp"]> {
  if (!isObject(raw) || typeof raw.enabled !== "boolean") {
    throw new SchemaError("mcp.enabled must be true or false.");
  }

  return { enabled: raw.enabled };
}

function parseSchedule(raw: unknown): NonNullable<Workflow["schedule"]> {
  if (!isObject(raw)) {
    throw new SchemaError("schedule must be an object.");
  }

  if (typeof raw.enabled !== "boolean") {
    throw new SchemaError("schedule.enabled must be true or false.");
  }

  const cron = readString(raw.cron, "schedule.cron", "");
  if (raw.enabled) {
    const check = describeSchedule(cron);
    if ("error" in check) {
      throw new SchemaError(check.error);
    }
  }

  return { enabled: raw.enabled, cron, input: readString(raw.input, "schedule.input", "") };
}

function parseMessages(raw: unknown): NonNullable<Workflow["messages"]> {
  if (!isObject(raw)) {
    throw new SchemaError("messages must be an object.");
  }

  const { enabled, service = "telegram", from = "listed", reply = true } = raw;
  if (typeof enabled !== "boolean" || typeof reply !== "boolean") {
    throw new SchemaError("messages.enabled and messages.reply must be true or false.");
  }

  if (!isMessageService(service)) {
    throw new SchemaError(`messages.service must be one of ${MESSAGE_SERVICES.join(", ")}.`);
  }

  if (from !== "listed" && from !== "anyone") {
    throw new SchemaError("messages.from must be listed or anyone.");
  }

  const defaults = newMessageTrigger(service);
  const trigger: NonNullable<Workflow["messages"]> = {
    enabled,
    service,
    tokenSecret: readString(raw.tokenSecret, "messages.tokenSecret", defaults.tokenSecret),
    phoneNumberId: readString(raw.phoneNumberId, "messages.phoneNumberId", defaults.phoneNumberId),
    appSecret: readString(raw.appSecret, "messages.appSecret", defaults.appSecret),
    account: readString(raw.account, "messages.account", defaults.account),
    page: readString(raw.page, "messages.page", defaults.page),
    from,
    chats: readString(raw.chats, "messages.chats", defaults.chats),
    reply,
  };
  const problem = enabled ? messageTriggerProblem(trigger) : undefined;
  if (problem) {
    throw new SchemaError(`Messages: ${problem}`);
  }

  return trigger;
}

/** Parses an untrusted request body into a Workflow, or throws SchemaError. */
export function parseWorkflow(raw: unknown): Workflow {
  if (!isObject(raw)) {
    throw new SchemaError("The workflow must be an object.");
  }

  if (!Array.isArray(raw.nodes)) {
    throw new SchemaError("nodes must be a list.");
  }

  if (!Array.isArray(raw.edges)) {
    throw new SchemaError("edges must be a list.");
  }

  if (raw.nodes.length > MAX_NODES) {
    throw new SchemaError(`A workflow can have at most ${MAX_NODES} nodes.`);
  }

  const name = readString(raw.name, "name", "Untitled workflow").trim();
  if (!name) {
    throw new SchemaError("name must not be empty.");
  }

  return {
    id: readString(raw.id, "id", ""),
    name,
    description: readString(raw.description, "description", ""),
    nodes: raw.nodes.map(parseNode),
    edges: raw.edges.map(parseEdge),
    ...(raw.schedule === undefined || raw.schedule === null ? {} : { schedule: parseSchedule(raw.schedule) }),
    ...(raw.messages === undefined || raw.messages === null ? {} : { messages: parseMessages(raw.messages) }),
    ...(raw.mcp === undefined || raw.mcp === null ? {} : { mcp: parseMcp(raw.mcp) }),
    ...(raw.defaultModel === undefined || raw.defaultModel === null || raw.defaultModel === ""
      ? {}
      : { defaultModel: readString(raw.defaultModel, "defaultModel").trim() }),
  };
}
