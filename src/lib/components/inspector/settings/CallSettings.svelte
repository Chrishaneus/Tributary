<script lang="ts">
  import { api } from "#lib/client/api/endpoints.ts";
  import type { CallConfig } from "#lib/common/types";
  import Choice from "#lib/components/controls/Choice.svelte";
  import TextareaField from "#lib/components/controls/TextareaField.svelte";
  import { fieldId } from "#lib/components/inspector/fields/fields.ts";
  import PlaceholderHelp from "#lib/components/inspector/PlaceholderHelp.svelte";
  import { Label } from "#lib/components/ui/label/index.js";

  /** Settings fields of Call workflow nodes. */
  let {
    nodeId,
    config: call,
    set,
  }: {
    nodeId: string;
    config: CallConfig;
    set: (patch: Partial<CallConfig>) => void;
  } = $props();

  const inputId = (field: string) => fieldId(nodeId, field);

  let saved = $state<
    {
      id: string;
      name: string;
    }[]
  >([]);
  let loadError = $state("");

  api.listWorkflows().then(
    (list) => (saved = list.map((workflow) => ({ id: workflow.id, name: workflow.name }))),
    (error: Error) => (loadError = error.message),
  );

  const options = $derived([
    { value: "", label: "Choose a workflow…" },
    ...saved.map((workflow) => ({ value: workflow.id, label: workflow.name })),
    // A workflow that was deleted, or isn't listed yet, stays selectable so the setting isn't lost.
    ...(call.workflowId && !saved.some((workflow) => workflow.id === call.workflowId)
      ? [{ value: call.workflowId, label: `${call.workflowId} (not found)` }]
      : []),
  ]);
</script>

<div class="field">
  <Label for={inputId("workflow")}>Workflow</Label>
  <Choice id={inputId("workflow")} value={call.workflowId} {options} onchange={(value) => set({ workflowId: value })} />
</div>
{#if loadError}
  <p class="hint">Couldn't list the saved workflows: {loadError}</p>
{/if}
<TextareaField
  id={inputId("input")}
  label="Input"
  class="mono"
  rows={3}
  value={call.input}
  onchange={(value) => set({ input: value })}
>
  <PlaceholderHelp />
</TextareaField>
<p class="hint">
  Runs the saved version of that workflow with this input. Its Output results become this node's output: the text itself
  when there is one Output, otherwise a JSON object keyed by result label. If it fails, this node fails.
</p>
