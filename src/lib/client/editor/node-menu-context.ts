import { tick } from "svelte";
import { api } from "#lib/client/api/endpoints.ts";
import type { NodeMenuContext } from "#lib/client/editor/menu";
import type { EditorMenusOptions } from "#lib/client/editor/types.ts";
import type { FlowNode } from "#lib/client/nodes";
import {
  defaultModelLabel,
  modelList,
  runState,
} from "#lib/client/state";
import { fieldId } from "#lib/components/inspector/fields/fields.ts";
import type { WorkflowNodeData } from "#lib/common/types";

/** Puts the cursor at the end of a node setting's text. */
function focusField(
  nodeId: string,
  field: string,
) {
  const input = document.getElementById(fieldId(nodeId, field)) as HTMLInputElement | HTMLTextAreaElement | null;
  if (!input) {
    return;
  }

  input.focus();
  input.setSelectionRange?.(input.value.length, input.value.length);
  input.scrollIntoView({ block: "center" });
}

/** What a node's own menu items can see and do; see NodeMenuContext. */
export function nodeMenuContext(
  node: FlowNode,
  {
    workflow,
    documents,
    commands,
    runs,
    message,
  }: EditorMenusOptions,
): NodeMenuContext {
  const latest = () => workflow.find(node.id) ?? node;

  return {
    node,
    config: node.data.config,
    updateConfig: (patch) => {
      const data = latest().data;
      workflow.updateNodeData(node.id, { ...data, config: { ...data.config, ...patch } } as WorkflowNodeData);
    },
    swapOutputs: (
      first,
      second,
    ) => workflow.swapOutputs(node.id, first, second),
    openSettings: async (field) => {
      commands.openSettings(node.id);
      if (field) {
        await tick();
        focusField(node.id, field);
      }
    },
    copyText: message.copyText,
    openUrl: (url) => window.open(url, "_blank", "noopener,noreferrer"),
    flash: message.show,
    confirm: (question) => confirm(question),
    sendTestMessage: async () => (await api.sendTestMessage(node.data.kind, latest().data.config)).message,
    run: () => runs.start(),
    openWorkflow: (id) => {
      const target = documents.find(id);
      if (!target) {
        return message.show("That workflow isn't saved any more.");
      }

      void documents.open(target);
    },
    lastOutput: runState[node.id]?.output || undefined,
    models: modelList.models,
    defaultModelLabel: defaultModelLabel(),
    savedWorkflows: documents.saved.map(({ id, name }) => ({ id, name })),
  };
}
