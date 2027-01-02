import { untrack } from "svelte";
import type { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import {
  fetchedModelList,
  loadModels,
  modelDefaults,
  modelList,
  providers,
  selectedInputs,
  setNodeIssues,
} from "#lib/client/state";
import { connectionsOf, inputNodes } from "#lib/common/nodes";
import type {
  Issue,
  WorkflowEdge,
  WorkflowNode,
} from "#lib/common/types";
import { validateWorkflow } from "#lib/common/validation/validate-workflow.ts";

/**
 * Checks the open workflow as it changes, and keeps what the node settings show about it up to date: the
 * default models, the names of a node's inputs, and the markers on nodes with problems.
 * Create it while a component initializes, since it uses effects.
 */
export class WorkflowChecks {
  #workflow: OpenWorkflow;
  #serverDefault: () => string;

  readonly issues: Issue[] = $derived.by(() => this.#check());
  readonly #connections = $derived.by(() =>
    connectionsOf({
      nodes: this.#workflow.contentNodes,
      edges: this.#workflow.contentEdges,
    }),
  );
  readonly #selectedId = $derived.by(() => this.#workflow.selected?.id);

  /** @param serverDefault The model the server uses when neither a node nor the workflow chooses one. */
  constructor(
    workflow: OpenWorkflow,
    serverDefault: () => string,
  ) {
    this.#workflow = workflow;
    this.#serverDefault = serverDefault;

    // Model pickers show which model an empty choice falls back to.
    $effect(() => {
      modelDefaults.workflow = workflow.meta.defaultModel ?? "";
      modelDefaults.server = serverDefault();
    });

    // The placeholder help lists the selected node's inputs by name.
    $effect(() => {
      const id = this.#selectedId;
      selectedInputs.names = id ? inputNodes(this.#connections, id).map((node) => node.data.label) : [];
    });

    $effect(() => this.#loadModels());

    $effect(() => {
      const current = this.issues;
      // setNodeIssues reads the store it writes; untrack keeps that from re-running this effect.
      untrack(() => setNodeIssues(current));
    });
  }

  #check(): Issue[] {
    const { contentNodes, contentEdges, meta } = this.#workflow;
    return validateWorkflow(
      {
        nodes: contentNodes as WorkflowNode[],
        edges: contentEdges as WorkflowEdge[],
        defaultModel: meta.defaultModel,
      },
      {
        models: modelList,
        serverDefault: this.#serverDefault(),
        ...(providers.loaded
          ? {
              providers: { list: providers.list, resolvedDefault: providers.resolvedDefault },
              modelsFor: fetchedModelList,
            }
          : {}),
      },
    );
  }

  /** The checks need the models of each provider a node uses. */
  #loadModels() {
    for (const node of this.#workflow.contentNodes) {
      const provider = (node.data.config as { provider?: unknown }).provider;
      if (typeof provider === "string" && provider.trim()) {
        void loadModels(provider);
      }
    }
  }
}
