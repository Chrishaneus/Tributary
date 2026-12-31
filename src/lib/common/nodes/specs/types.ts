import type { NodeConfigMap, NodeDataOf, NodeKind, Workflow, WorkflowNode } from "#lib/common/types.ts";
import type { Report } from "#lib/common/validation/setting-checks.ts";

/** The settings of a kind that runs on a model, with another to fall back to. */
interface ModelSettings {
  provider: string;
  model: string;
  fallbackModel: string;
}

/** The settings of a kind that can try again and give up. */
interface RetrySettings {
  retries: number;
  timeoutSeconds: number;
}

/** The settings of a kind that can run once per item of a list. */
interface PerItemSettings {
  forEach: boolean;
}

/** The kinds whose settings include all of `Settings`. */
type KindsWith<Settings> = { [K in NodeKind]: NodeConfigMap[K] extends Settings ? K : never }[NodeKind];

export type ModelKind = KindsWith<ModelSettings>;
export type RetryKind = KindsWith<RetrySettings>;
export type PerItemKind = KindsWith<PerItemSettings>;

/** The data of any of these kinds. */
export type DataOf<Kinds extends NodeKind> = { [K in Kinds]: NodeDataOf<K> }[Kinds];

/** A flag that a kind must set when it's one of `Kinds`, and may not set otherwise. */
type Flag<Name extends string, K extends NodeKind, Kinds extends NodeKind> = K extends Kinds
  ? { [N in Name]: true }
  : { [N in Name]?: never };

/** The node a check looks at, in its workflow. */
export interface CheckedNode {
  node: WorkflowNode;
  workflow: Pick<Workflow, "nodes" | "edges">;
}

/**
 * What the editor and the server both need to know about a node kind. How it runs is in NODE_RUNNERS, on the
 * server. `hasModel`, `canRetry` and `canRunPerItem` follow from the kind's settings: the types ask for them.
 */
export type NodeSpec<K extends NodeKind> = {
  /** The settings that may contain placeholders, or how to tell which do. */
  templated?: (keyof NodeConfigMap[K] & string)[] | ((config: NodeConfigMap[K]) => string[]);
  /** The values of the settings that take one of a few. */
  choices?: { [Field in keyof NodeConfigMap[K]]?: readonly NodeConfigMap[K][Field][] };
  /** Whether running with nothing connected to its input is a mistake, not only unusual. */
  needsInput?: true;
  /** Reports what's wrong with the settings. */
  check?: (config: NodeConfigMap[K], at: Report, place: CheckedNode) => void;
} & Flag<"hasModel", K, ModelKind> &
  Flag<"canRetry", K, RetryKind> &
  Flag<"canRunPerItem", K, PerItemKind>;

export type SpecsOf<Kinds extends NodeKind> = { [K in Kinds]: NodeSpec<K> };
