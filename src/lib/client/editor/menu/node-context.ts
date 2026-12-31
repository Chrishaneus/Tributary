import type { FlowNode } from "#lib/client/flow.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { NodeConfigMap, NodeKind } from "#lib/common/types.ts";

/**
 * What a node kind's menu items can see and do. Items change the workflow only through these calls, so
 * each change is one undo step that marks unsaved changes, and items can be tested with a fake context.
 */
export interface NodeMenuContext<K extends NodeKind = NodeKind> {
  node: FlowNode;
  /** The node's settings, typed for its kind. */
  config: NodeConfigMap[K];
  updateConfig: (patch: Partial<NodeConfigMap[K]>) => void;
  /** Swaps the connections leaving two of the node's outputs (handle ids). */
  swapOutputs: (a: string, b: string) => void;
  /**
   * Shows the node's settings. With a field (its id suffix, such as "code"), that field gets the focus,
   * with the cursor at the end of its text.
   */
  openSettings: (field?: string) => void;
  /** Copies text; `what` names it in the message ("Copied the curl command"). */
  copyText: (text: string, what: string) => Promise<void>;
  /** Opens a web address in the browser (a new tab, or the default browser in the desktop app). */
  openUrl: (url: string) => void;
  flash: (text: string) => void;
  /** Asks the user a yes-or-no question before something that can't be taken back. */
  confirm: (question: string) => boolean;
  /** Sends a fixed test message with the node's settings (messaging nodes); resolves to what was done. */
  sendTestMessage: () => Promise<string>;
  /** Runs the workflow, as the Run button does. */
  run: () => void;
  /** Opens a saved workflow (asking first if there are unsaved changes). */
  openWorkflow: (id: string) => void;
  /** The node's output from the last run shown on the canvas. */
  lastOutput?: string;
  models: {
    id: string;
    label: string;
  }[];
  /** The label of the empty model choice, such as "Workflow default (Claude Opus 5.5)". */
  defaultModelLabel: string;
  savedWorkflows: {
    id: string;
    name: string;
  }[];
}

/** The parts of the context that don't depend on the node's kind, for helpers any kind can use. */
export type MenuTools = Omit<NodeMenuContext, "config" | "updateConfig">;

/** One node kind's own menu items. */
export type NodeMenuItems<K extends NodeKind> = (context: NodeMenuContext<K>) => MenuEntry[];

/** Web addresses that can be opened as they are: http(s), and no {{placeholders}} left to fill in. */
export const isOpenableUrl = (url: string) => /^https?:\/\/\S+$/i.test(url.trim()) && !url.includes("{{");
